import { resolveAgreement } from '../../../shared/domain/agreement-rules'
import { preparatoryTeacherScope } from '../../preparatoria/domain/preparatoria-scope'
import { closedReinforcementPlans } from '../../../shared/infrastructure/services/reinforcement-grade-lock.service'
import { computePeriodGrades } from '../../../shared/infrastructure/services/period-grades.service'
import { bulletinGradeColumns } from '../application/services/bulletin-grade-columns'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { ForbiddenError, NotFoundError } from '../../../shared/domain/errors/app.errors'
import { resolveGuardianStudentId } from '../../../shared/infrastructure/services/guardian-scope.service'
import {
  average,
  computePeriodSummary,
  applyRecovery,
  activityKind,
  periodTotal,
  periodWeightedContributions,
  effectiveActivityScore,
  type InsumoGroupInput,
  type QualitativeBand,
} from '../../../shared/domain/grade-math'
import type {
  GradesReportQuery,
  AttendanceReportQuery,
  EnrollmentReportQuery,
  BulletinOptionsQuery,
  BulletinReportQuery,
} from '../application/dtos/report.dto'
import { DEFAULT_QUALITATIVE_REPORTING_POLICY, subjectReportCode, usesQualitativeReporting, type QualitativeReportingPolicy } from '../../../shared/domain/qualitative-reporting'

// Fallback si la institución no tiene configurada la escala de valor cualitativo.
export const DEFAULT_QUALITATIVE_VALUE_SCALE: QualitativeBand[] = [
  { min: 9.5, max: 10.0, code: 'A+' },
  { min: 9.0, max: 9.49, code: 'A-' },
  { min: 8.0, max: 8.99, code: 'B+' },
  { min: 7.0, max: 7.99, code: 'B-' },
  { min: 6.0, max: 6.99, code: 'C+' },
  { min: 5.0, max: 5.99, code: 'C-' },
  { min: 4.51, max: 4.99, code: 'D+' },
  { min: 4.01, max: 4.5, code: 'D-' },
  { min: 2.67, max: 4.0, code: 'E+' },
  { min: 1.34, max: 2.66, code: 'E-' },
  { min: 0, max: 1.33, code: 'F-' },
]

export class PrismaReportRepository {
  private avg(scores: (number | null)[]) {
    return average(scores)
  }

  private applyManualInsumoAverages(
    summary: ReturnType<typeof computePeriodSummary>,
    manualByInsumo: Map<string, number>,
    examWeight: number,
  ) {
    const insumoAvgs = summary.insumoAvgs.map((item) => ({
      ...item,
      avg: manualByInsumo.get(item.id) ?? item.avg,
    }))
    const insumosBase = average(insumoAvgs.map((item) => item.avg))
    return {
      ...summary,
      insumoAvgs,
      insumosBase,
      total: periodTotal(insumosBase, summary.summativeAvg, examWeight, summary.hasSummative),
    }
  }

  private async gradingScaleMax(institutionId: string): Promise<number> {
    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { settings: true },
    })
    return (institution?.settings as { gradingConfig?: { gradingScaleMax?: number } } | null)
      ?.gradingConfig?.gradingScaleMax ?? 10
  }

  async getGradesReport(
    institutionId: string,
    query: GradesReportQuery,
    caller?: { userId: string; roles: string[] },
  ) {
    const gradingScaleMax = await this.gradingScaleMax(institutionId)
    const assignment = await prisma.courseAssignment.findFirst({
      where: { id: query.courseAssignmentId, institutionId },
      select: {
        id: true,
        parallelId: true,
        academicYearId: true,
        examWeight: true, projectWeight: true,
        subject: true,
        parallel: { include: { level: true } },
        teacher: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } },
        academicYear: { select: { id: true, name: true } },
      },
    })
    if (!assignment) throw new NotFoundError('Asignación no encontrada')
    if (caller?.roles.includes('teacher') && !caller.roles.some((role) => ['admin', 'rector', 'inspector', 'dece'].includes(role))) {
      const ownsAssignment = assignment.teacher.id === caller.userId
      const tutorsParallel = assignment.parallel.tutorId === caller.userId
      if (!ownsAssignment && !tutorsParallel) throw new ForbiddenError('Solo puedes consultar tus materias o las de tu paralelo como tutor')
    }

    const insumos = await prisma.insumo.findMany({
      where: { institutionId, courseAssignmentId: query.courseAssignmentId, academicPeriodId: query.periodId },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: {
        activities: {
          where: { isPublished: true },
          orderBy: [{ sortOrder: 'asc' }, { activityDate: 'asc' }],
          include: {
            grades: { where: { institutionId }, select: { studentId: true, score: true, baseScore: true, reinforcementScore: true, reinforcementMode: true } },
            activityType: { select: { code: true, name: true } },
            task: { select: { id: true, title: true } },
          },
        },
      },
    })

    const activitiesWithoutInsumo = await prisma.activity.findMany({
      where: {
        institutionId,
        courseAssignmentId: query.courseAssignmentId,
        academicPeriodId: query.periodId,
        isPublished: true,
        insumoId: null,
      },
      orderBy: [{ sortOrder: 'asc' }, { activityDate: 'asc' }],
      include: {
        grades: { where: { institutionId }, select: { studentId: true, score: true, baseScore: true, reinforcementScore: true, reinforcementMode: true } },
        activityType: { select: { code: true, name: true } },
        task: { select: { id: true, title: true } },
      },
    })

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const allInsumos: any[] = [...insumos]
    if (activitiesWithoutInsumo.length > 0) {
      allInsumos.push({
        id: 'no-insumo',
        name: 'Sin insumo',
        weight: null,
        sortOrder: 9999,
        activities: activitiesWithoutInsumo,
      })
    }

    // Resolve studentId filter for student/guardian roles
    let studentIdFilter: string | undefined
    if (caller) {
      if (caller.roles.includes('student')) {
        studentIdFilter = caller.userId
      } else if (caller.roles.includes('guardian')) {
        studentIdFilter = await resolveGuardianStudentId(caller.userId)
      }
    }

    const enrollments = await prisma.studentEnrollment.findMany({
      where: {
        institutionId,
        parallelId: assignment.parallelId,
        academicYearId: assignment.academicYearId,
        ...(!studentIdFilter && { status: 'active' }),
        ...(studentIdFilter ? { studentId: studentIdFilter } : {}),
      },
      include: {
        student: { select: { id: true, profile: { select: { firstName: true, lastName: true, dni: true } } } },
      },
      orderBy: [
        { student: { profile: { lastName: 'asc' } } },
        { student: { profile: { firstName: 'asc' } } },
      ],
    })

    const manualAverages = await prisma.manualInsumoAverage.findMany({
      where: { institutionId, insumoId: { in: insumos.map((insumo) => insumo.id) }, score: { not: null } },
      select: { studentId: true, insumoId: true, score: true, reason: true, updatedAt: true },
    })
    const manualByStudent = new Map<string, Map<string, number>>()
    for (const item of manualAverages) {
      if (!manualByStudent.has(item.studentId)) manualByStudent.set(item.studentId, new Map())
      manualByStudent.get(item.studentId)!.set(item.insumoId, Number(item.score))
    }

    // Build grade map: studentId -> activityId -> score
    const gradeMap = new Map<string, Map<string, number | null>>()
    for (const insumo of allInsumos) {
      for (const activity of insumo.activities) {
        for (const grade of activity.grades) {
          if (!gradeMap.has(grade.studentId)) gradeMap.set(grade.studentId, new Map())
          gradeMap.get(grade.studentId)!.set(activity.id, effectiveActivityScore(grade))
        }
      }
    }

    const canonical = await computePeriodGrades(institutionId, { assignmentIds: [assignment.id], periodIds: [query.periodId], studentIds: enrollments.map((e) => e.studentId), gradingScaleMax })
    const closedPlans = await closedReinforcementPlans(prisma, institutionId, enrollments.map((enrollment) => ({ studentId: enrollment.studentId, courseAssignmentId: assignment.id, academicPeriodId: query.periodId })))
    const examWeight = assignment.examWeight ?? 30

    return {
      assignment,
      insumos: allInsumos,
      students: enrollments.map((e) => {
        const grades = gradeMap.get(e.studentId) ?? new Map<string, number | null>()
        // Grupos canónicos para el cálculo: cada insumo (incl. "Sin insumo") con
        // sus actividades; el examen se identifica por activityType.code.
        const groups: InsumoGroupInput[] = allInsumos.map((ins) => ({
          id: ins.id,
          name: ins.name,
          activities: ins.activities.map((a: { id: string; maxScore: unknown; activityType: { code: string } }) => ({
            score: grades.get(a.id) ?? null,
            maxScore: Number(a.maxScore),
            kind: activityKind(a.activityType.code),
          })),
        }))
        const studentManual = manualByStudent.get(e.studentId) ?? new Map<string, number>()
        const summary = {
          ...(canonical.get(`${e.studentId}:${assignment.id}:${query.periodId}`) ?? this.applyManualInsumoAverages(
            computePeriodSummary(groups, examWeight, gradingScaleMax, assignment.projectWeight ?? undefined),
            studentManual,
            examWeight,
          )),
          examWeight,
        }
        return {
          closedPlanId: closedPlans.find((plan) => plan.studentId === e.studentId || plan.participants.some((participant) => participant.studentId === e.studentId))?.id ?? null,
          student: e.student,
          grades: grades.size > 0 ? Object.fromEntries(grades) : {},
          summary: { ...summary, weightedContributions: periodWeightedContributions(summary, examWeight) },
          manualInsumoAverages: Object.fromEntries(studentManual),
        }
      }),
    }
  }

  async getMyGrades(institutionId: string, studentId: string, periodId: string) {
    const gradingScaleMax = await this.gradingScaleMax(institutionId)
    const enrollments = await prisma.studentEnrollment.findMany({
      where: { institutionId, studentId },
      select: { parallelId: true, academicYearId: true },
    })
    if (enrollments.length === 0) return []

    const assignments = await prisma.courseAssignment.findMany({
      where: {
        institutionId,
        OR: enrollments.map((e) => ({ parallelId: e.parallelId, academicYearId: e.academicYearId })),
      },
      include: {
        subject: { select: { name: true } },
        teacher: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { subject: { name: 'asc' } },
    })

    const canonical = await computePeriodGrades(institutionId, { assignmentIds: assignments.map((a) => a.id), periodIds: [periodId], studentIds: [studentId], gradingScaleMax })
    const results = []
    for (const assignment of assignments) {
      const insumos = await prisma.insumo.findMany({
        where: { institutionId, courseAssignmentId: assignment.id, academicPeriodId: periodId },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        include: {
          activities: {
            where: { isPublished: true },
            include: {
              grades: { where: { studentId, institutionId }, select: { score: true, baseScore: true, reinforcementScore: true, reinforcementMode: true } },
              activityType: { select: { code: true } },
            },
          },
        },
      })

      const activitiesWithoutInsumo = await prisma.activity.findMany({
        where: {
          institutionId,
          courseAssignmentId: assignment.id,
          academicPeriodId: periodId,
          isPublished: true,
          insumoId: null,
        },
        include: {
          grades: { where: { studentId, institutionId }, select: { score: true, baseScore: true, reinforcementScore: true, reinforcementMode: true } },
          activityType: { select: { code: true } },
        },
      })

      // Grupos canónicos: insumos con nombre + actividades formativas todavía no organizadas.
      const groups: InsumoGroupInput[] = [
        ...insumos.map((ins) => ({
          id: ins.id,
          name: ins.name,
          activities: ins.activities.map((a) => ({
            score: effectiveActivityScore(a.grades[0]),
            maxScore: Number(a.maxScore),
            kind: activityKind(a.activityType.code),
          })),
        })),
        ...(activitiesWithoutInsumo.length > 0
          ? [
              {
                id: 'no-insumo',
                name: 'Otras actividades',
                activities: activitiesWithoutInsumo.map((a) => ({
                  score: effectiveActivityScore(a.grades[0]),
                  maxScore: Number(a.maxScore),
                  kind: activityKind(a.activityType.code),
                })),
              },
            ]
          : []),
      ]

      const examWeight = assignment.examWeight
      const manualRows = await prisma.manualInsumoAverage.findMany({
        where: { institutionId, studentId, insumoId: { in: insumos.map((insumo) => insumo.id) }, score: { not: null } },
        select: { insumoId: true, score: true },
      })
      const summary = canonical.get(`${studentId}:${assignment.id}:${periodId}`) ?? this.applyManualInsumoAverages(
        computePeriodSummary(groups, examWeight, gradingScaleMax, assignment.projectWeight ?? undefined),
        new Map(manualRows.map((row) => [row.insumoId, Number(row.score)])),
        examWeight,
      )
      const avgById = new Map(summary.insumoAvgs.map((i) => [i.id, i.avg]))

      // Columnas: solo insumos con al menos una actividad formativa.
      const insumoColumns = groups
        .filter((g) => g.activities.some((a) => a.kind === 'regular') || manualRows.some((row) => row.insumoId === g.id))
        .map((g) => ({
          name: g.name,
          avg: avgById.get(g.id) ?? null,
          isManual: manualRows.some((row) => row.insumoId === g.id),
        }))

      const activityGrades = [
        ...insumos.flatMap((insumo) => insumo.activities.map((activity) => ({ activity, insumoName: insumo.name }))),
        ...activitiesWithoutInsumo.map((activity) => ({ activity, insumoName: 'Otras actividades' })),
      ].map(({ activity, insumoName }) => {
        const grade = activity.grades[0]
        const kind = activityKind(activity.activityType.code)
        return {
          activityId: activity.id,
          activityName: activity.name,
          insumoName,
          previousScore: grade?.baseScore != null
            ? Number(grade.baseScore)
            : grade?.score != null && grade.reinforcementScore == null
              ? Number(grade.score)
              : null,
          reinforcementScore: grade?.reinforcementScore != null ? Number(grade.reinforcementScore) : null,
          finalScore: effectiveActivityScore(grade),
          maxScore: Number(activity.maxScore),
          category: kind === 'project' ? 'project' : kind === 'exam' ? 'exam' : 'formative',
        }
      })

      results.push({
        assignmentId: assignment.id,
        subjectName: assignment.subject.name,
        teacherName: assignment.teacher?.profile
          ? `${assignment.teacher.profile.lastName} ${assignment.teacher.profile.firstName}`
          : '',
        examWeight,
        projectWeight: assignment.projectWeight ?? examWeight / 2,
        insumoColumns,
        activityGrades,
        regularAvg: summary.insumosBase,
        examenAvg: summary.examenAvg,
        proyectoAvg: summary.proyectoAvg,
        hasSummative: summary.hasSummative,
        total: summary.total,
      })
    }
    return results
  }

  async getAttendanceReport(institutionId: string, query: AttendanceReportQuery) {
    const dateRange = { gte: new Date(query.startDate), lte: new Date(query.endDate) }

    // Modo diario: se pasa parallelId directamente (sin courseAssignment)
    if (query.parallelId && !query.courseAssignmentId) {
      const parallel = await prisma.parallel.findFirst({
        where: { id: query.parallelId, institutionId },
        include: { level: true, academicYear: { select: { id: true, name: true } } },
      })
      if (!parallel) throw new NotFoundError('Paralelo no encontrado')

      const [records, enrollments] = await Promise.all([
        prisma.attendanceRecord.findMany({
          where: { institutionId, parallelId: query.parallelId, courseAssignmentId: null, date: dateRange },
          include: { student: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } } },
          orderBy: [{ date: 'asc' }, { student: { profile: { lastName: 'asc' } } }],
        }),
        prisma.studentEnrollment.findMany({
          where: { institutionId, parallelId: query.parallelId, academicYearId: parallel.academicYearId },
          include: { student: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } } },
          orderBy: [{ student: { profile: { lastName: 'asc' } } }, { student: { profile: { firstName: 'asc' } } }],
        }),
      ])

      const uniqueDates = [...new Set(records.map((r) => r.date.toISOString().split('T')[0]))].sort()
      const recordMap = new Map<string, Map<string, string>>()
      for (const r of records) {
        const d = r.date.toISOString().split('T')[0]
        if (!recordMap.has(r.studentId)) recordMap.set(r.studentId, new Map())
        recordMap.get(r.studentId)!.set(d, r.status)
      }

      return {
        assignment: {
          id: parallel.id,
          subject: { name: 'Asistencia diaria' },
          parallel: { name: parallel.name, level: { name: parallel.level.name } },
          academicYear: { id: parallel.academicYear.id, name: parallel.academicYear.name },
        },
        dates: uniqueDates,
        students: enrollments.map((e) => ({
          student: e.student,
          records: Object.fromEntries(recordMap.get(e.studentId) ?? new Map()),
        })),
      }
    }

    // Modo por materia: courseAssignmentId requerido
    if (!query.courseAssignmentId) throw new NotFoundError('Asignación no encontrada')

    const assignment = await prisma.courseAssignment.findFirst({
      where: { id: query.courseAssignmentId, institutionId },
      include: {
        subject: true,
        parallel: { include: { level: true } },
        academicYear: { select: { id: true, name: true } },
      },
    })
    if (!assignment) throw new NotFoundError('Asignación no encontrada')

    const [records, enrollments] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where: { institutionId, courseAssignmentId: query.courseAssignmentId, date: dateRange },
        include: { student: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } } },
        orderBy: [{ date: 'asc' }, { student: { profile: { lastName: 'asc' } } }],
      }),
      prisma.studentEnrollment.findMany({
        where: { institutionId, parallelId: assignment.parallelId, academicYearId: assignment.academicYearId },
        include: { student: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } } },
        orderBy: [{ student: { profile: { lastName: 'asc' } } }, { student: { profile: { firstName: 'asc' } } }],
      }),
    ])

    const uniqueDates = [...new Set(records.map((r) => r.date.toISOString().split('T')[0]))].sort()
    const recordMap = new Map<string, Map<string, string>>()
    for (const r of records) {
      const d = r.date.toISOString().split('T')[0]
      if (!recordMap.has(r.studentId)) recordMap.set(r.studentId, new Map())
      recordMap.get(r.studentId)!.set(d, r.status)
    }

    return {
      assignment,
      dates: uniqueDates,
      students: enrollments.map((e) => ({
        student: e.student,
        records: Object.fromEntries(recordMap.get(e.studentId) ?? new Map()),
      })),
    }
  }

  async getEnrollmentReport(institutionId: string, query: EnrollmentReportQuery) {
    const year = await prisma.academicYear.findFirst({ where: { id: query.yearId, institutionId } })
    if (!year) throw new NotFoundError('Año académico no encontrado')

    const enrollments = await prisma.studentEnrollment.findMany({
      where: {
        institutionId,
        academicYearId: query.yearId,
        ...(query.parallelId && { parallelId: query.parallelId }),
      },
      include: {
        student: { select: { id: true, profile: { select: { firstName: true, lastName: true, dni: true, birthDate: true } } } },
        parallel: { include: { level: true } },
      },
      orderBy: [
        { parallel: { level: { sortOrder: 'asc' } } },
        { parallel: { name: 'asc' } },
        { student: { profile: { lastName: 'asc' } } },
        { student: { profile: { firstName: 'asc' } } },
        { studentId: 'asc' },
      ],
    })

    // Group by parallel
    const grouped = new Map<string, { parallel: typeof enrollments[0]['parallel']; enrollments: typeof enrollments }>()
    for (const e of enrollments) {
      const key = e.parallelId
      if (!grouped.has(key)) grouped.set(key, { parallel: e.parallel, enrollments: [] })
      grouped.get(key)!.enrollments.push(e)
    }

    return {
      year,
      totalEnrollments: enrollments.length,
      parallels: Array.from(grouped.values()),
    }
  }

  async getBulletinOptions(
    institutionId: string,
    query: BulletinOptionsQuery,
    caller: { userId: string; roles: string[] },
  ) {
    const isAdminLike = caller.roles.includes('admin') || caller.roles.includes('rector') || caller.roles.includes('inspector')
    const isTeacher = caller.roles.includes('teacher') && !isAdminLike

    let assignments: Array<{
      parallelId: string
      academicYearId: string
      parallel: { id: string; name: string; level: { name: string } }
      academicYear: { id: string; name: string; isActive: boolean }
    }> = []

    if (isAdminLike) {
      assignments = await prisma.courseAssignment.findMany({
        where: { institutionId, isActive: true },
        select: {
          parallelId: true,
          academicYearId: true,
          parallel: { select: { id: true, name: true, level: { select: { name: true } } } },
          academicYear: { select: { id: true, name: true, isActive: true } },
        },
      })
    } else if (isTeacher) {
      assignments = await prisma.courseAssignment.findMany({
        where: { institutionId, teacherId: caller.userId, isActive: true },
        select: {
          parallelId: true,
          academicYearId: true,
          parallel: { select: { id: true, name: true, level: { select: { name: true } } } },
          academicYear: { select: { id: true, name: true, isActive: true } },
        },
      })
    } else {
      return { years: [], parallels: [], students: [] }
    }

    // Primero activado no necesita materias para figurar en los boletines.
    const preparatoryParallels = await prisma.parallel.findMany({
      where: { institutionId, isActive: true, ...(isAdminLike
        ? { level: { code: '1B' }, preparatoryProgram: { is: { enabled: true } } }
        : preparatoryTeacherScope(caller.userId)) },
      select: { id: true, name: true, academicYearId: true, level: { select: { name: true } }, academicYear: { select: { id: true, name: true, isActive: true } } },
    })
    assignments.push(...preparatoryParallels.map(parallel => ({ parallelId: parallel.id, academicYearId: parallel.academicYearId, parallel, academicYear: parallel.academicYear })))

    const yearsMap = new Map<string, { id: string; name: string; isActive: boolean }>()
    const parallelsMap = new Map<string, { id: string; name: string; level: { name: string }; academicYearId: string }>()

    for (const assignment of assignments) {
      yearsMap.set(assignment.academicYear.id, assignment.academicYear)
      parallelsMap.set(assignment.parallelId, {
        id: assignment.parallel.id,
        name: assignment.parallel.name,
        level: assignment.parallel.level,
        academicYearId: assignment.academicYearId,
      })
    }

    const allowedParallels = Array.from(parallelsMap.values()).filter((p) =>
      query.yearId ? p.academicYearId === query.yearId : true,
    )

    const students = query.yearId && query.parallelId && allowedParallels.some(p => p.id === query.parallelId)
      ? await prisma.studentEnrollment.findMany({
          where: {
            institutionId,
            academicYearId: query.yearId,
            parallelId: query.parallelId,
          },
          select: {
            student: {
              select: {
                id: true,
                profile: { select: { firstName: true, lastName: true, dni: true } },
              },
            },
          },
          orderBy: [
            { student: { profile: { lastName: 'asc' } } },
            { student: { profile: { firstName: 'asc' } } },
          ],
        })
      : []

    return {
      years: Array.from(yearsMap.values()).sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name)),
      parallels: allowedParallels.sort((a, b) =>
        `${a.level.name} ${a.name}`.localeCompare(`${b.level.name} ${b.name}`),
      ),
      students: students.map((e) => ({
        id: e.student.id,
        profile: e.student.profile,
      })),
    }
  }

  async getStudentBulletin(
    institutionId: string,
    query: BulletinReportQuery,
    caller: { userId: string; roles: string[] },
  ) {
    const gradingScaleMax = await this.gradingScaleMax(institutionId)
    const parallel = await prisma.parallel.findFirst({
      where: { id: query.parallelId, institutionId, academicYearId: query.yearId },
      select: {
        id: true,
        name: true,
        level: { select: { name: true, code: true, subnivel: true } },
        tutor: { select: { id: true, profile: { select: { firstName: true, lastName: true } } } },
      },
    })
    if (!parallel) throw new NotFoundError('Paralelo no encontrado')

    const year = await prisma.academicYear.findFirst({
      where: { id: query.yearId, institutionId },
      select: { id: true, name: true, startDate: true, endDate: true },
    })
    if (!year) throw new NotFoundError('Año académico no encontrado')

    const enrollment = await prisma.studentEnrollment.findFirst({
      where: {
        institutionId,
        academicYearId: query.yearId,
        parallelId: query.parallelId,
        studentId: query.studentId,
      },
      select: {
        student: {
          select: {
            id: true,
            profile: { select: { firstName: true, lastName: true, dni: true } },
          },
        },
      },
    })
    if (!enrollment) throw new NotFoundError('Estudiante no matriculado en el paralelo seleccionado')

    if (caller.roles.includes('teacher') && !caller.roles.includes('admin') && !caller.roles.includes('rector') && !caller.roles.includes('inspector')) {
      const canAccess = await prisma.courseAssignment.findFirst({
        where: {
          institutionId,
          academicYearId: query.yearId,
          parallelId: query.parallelId,
          teacherId: caller.userId,
        },
        select: { id: true },
      })
      if (!canAccess) {
        const preparatoryAccess = await prisma.parallel.findFirst({
          where: { id: query.parallelId, institutionId, academicYearId: query.yearId, ...preparatoryTeacherScope(caller.userId) }, select: { id: true },
        })
        if (!preparatoryAccess) throw new NotFoundError('No tienes acceso a este paralelo')
      }
    }

    const periods = await prisma.academicPeriod.findMany({
      where: { academicYearId: query.yearId },
      select: { id: true, name: true, periodNumber: true, startDate: true, endDate: true },
      orderBy: [{ periodNumber: 'asc' }, { startDate: 'asc' }],
    })

    const assignments = await prisma.courseAssignment.findMany({
      where: {
        institutionId,
        academicYearId: query.yearId,
        parallelId: query.parallelId,
        isActive: true,
      },
      select: {
        id: true,
        examWeight: true, projectWeight: true,
        subject: { select: { name: true, isQualitative: true } },
        teacher: { select: { profile: { select: { firstName: true, lastName: true } } } },
      },
      orderBy: { subject: { name: 'asc' } },
    })

    const assignmentIds = assignments.map((a) => a.id)
    const periodIds = periods.map((p) => p.id)

    const insumos = assignmentIds.length > 0
      ? await prisma.insumo.findMany({
          where: {
            institutionId,
            courseAssignmentId: { in: assignmentIds },
            academicPeriodId: { in: periodIds },
          },
          select: {
            id: true,
            courseAssignmentId: true,
            academicPeriodId: true,
            activities: {
              where: { isPublished: true },
              select: {
                id: true,
                maxScore: true,
                activityType: { select: { code: true } },
                grades: {
                  where: { institutionId, studentId: query.studentId },
                  select: { score: true, baseScore: true, reinforcementScore: true, reinforcementMode: true },
                },
              },
            },
          },
        })
      : []

    const activitiesWithoutInsumo = assignmentIds.length > 0
      ? await prisma.activity.findMany({
          where: {
            institutionId,
            courseAssignmentId: { in: assignmentIds },
            academicPeriodId: { in: periodIds },
            isPublished: true,
            insumoId: null,
          },
          select: {
            id: true,
            courseAssignmentId: true,
            academicPeriodId: true,
            maxScore: true,
            activityType: { select: { code: true } },
            grades: {
              where: { institutionId, studentId: query.studentId },
              select: { score: true, baseScore: true, reinforcementScore: true, reinforcementMode: true },
            },
          },
        })
      : []

    const bulletinManualAverages = assignmentIds.length > 0
      ? await prisma.manualInsumoAverage.findMany({
          where: {
            institutionId,
            studentId: query.studentId,
            score: { not: null },
            insumo: {
              courseAssignmentId: { in: assignmentIds },
              academicPeriodId: { in: periodIds },
            },
          },
          select: {
            insumoId: true,
            score: true,
            insumo: { select: { courseAssignmentId: true, academicPeriodId: true } },
          },
        })
      : []

    // bucket: (asignación:periodo) -> (insumoId -> actividades) para calcular por categoría
    const bucket = new Map<string, Map<string, InsumoGroupInput>>()
    const ensureGroup = (key: string, insumoId: string): InsumoGroupInput => {
      if (!bucket.has(key)) bucket.set(key, new Map())
      const groups = bucket.get(key)!
      if (!groups.has(insumoId)) groups.set(insumoId, { id: insumoId, name: insumoId, activities: [] })
      return groups.get(insumoId)!
    }
    for (const insumo of insumos) {
      const key = `${insumo.courseAssignmentId}:${insumo.academicPeriodId}`
      // El grupo debe existir aunque todavía no haya actividades: un promedio
      // ingresado manualmente también es una fuente válida para el boletín.
      ensureGroup(key, insumo.id)
      for (const activity of insumo.activities) {
        ensureGroup(key, insumo.id).activities.push({
          score: effectiveActivityScore(activity.grades[0]),
          maxScore: Number(activity.maxScore),
          kind: activityKind(activity.activityType.code),
        })
      }
    }
    for (const activity of activitiesWithoutInsumo) {
      const key = `${activity.courseAssignmentId}:${activity.academicPeriodId}`
      ensureGroup(key, 'no-insumo').activities.push({
        score: effectiveActivityScore(activity.grades[0]),
        maxScore: Number(activity.maxScore),
        kind: activityKind(activity.activityType.code),
      })
    }

    // Recuperaciones pedagógicas del estudiante en este año (por asignación × período)
    const [pedRecoveries, gradingCfg] = await Promise.all([
      assignmentIds.length > 0
        ? prisma.pedagogicRecovery.findMany({
            where: { institutionId, studentId: query.studentId, courseAssignmentId: { in: assignmentIds }, academicPeriodId: { in: periodIds } },
            select: { courseAssignmentId: true, academicPeriodId: true, score: true },
          })
        : Promise.resolve([]),
      prisma.institution.findUnique({ where: { id: institutionId }, select: { settings: true } }).then(
        (i) => ((i?.settings as { gradingConfig?: { pedagogicRecovery?: { mode?: string } } } | null)?.gradingConfig?.pedagogicRecovery?.mode ?? 'replace_if_higher') as 'replace_if_higher' | 'average',
      ),
    ])
    const pedRecMap = new Map(
      pedRecoveries
        .filter((r) => r.score != null)
        .map((r) => [`${r.courseAssignmentId}:${r.academicPeriodId}`, Number(r.score)]),
    )

    // Supletorios del estudiante en el año (por asignación)
    const supletorios = await prisma.subjectRecovery.findMany({
      where: { institutionId, academicYearId: query.yearId, studentId: query.studentId, type: 'supletorio' },
      select: { courseAssignmentId: true, score: true },
    })
    const supletorioByAssignment = new Map(
      supletorios.map((r) => [r.courseAssignmentId, r.score != null ? Number(r.score) : null]),
    )

    // Escala de valor cualitativo (rangos) para traducir nota → letra.
    const institution = await prisma.institution.findUnique({
      where: { id: institutionId },
      select: { id: true, name: true, settings: true },
    })
    const qualitativeValueScale: QualitativeBand[] =
      (institution?.settings as { gradingConfig?: { qualitativeValueScale?: QualitativeBand[] } } | null)
        ?.gradingConfig?.qualitativeValueScale ?? DEFAULT_QUALITATIVE_VALUE_SCALE
    const reportingPolicy = (institution?.settings as { gradingConfig?: { qualitativeReporting?: QualitativeReportingPolicy } } | null)?.gradingConfig?.qualitativeReporting ?? DEFAULT_QUALITATIVE_REPORTING_POLICY
    const qualitativeByLevel = usesQualitativeReporting(reportingPolicy, parallel.level)
    const levelPolicy = qualitativeByLevel ? reportingPolicy : undefined
    const decimals = levelPolicy?.applyToAllSubjects ? resolveAgreement(institution?.settings, year.id)?.decimals : undefined

    const canonical = await computePeriodGrades(institutionId, { assignmentIds, periodIds, studentIds: [query.studentId], gradingScaleMax })
    const subjects = assignments.map((assignment) => {
      const isQualitative = assignment.subject.isQualitative || qualitativeByLevel
      const periodGrades = periods.map((period) => {
        const groups = [...(bucket.get(`${assignment.id}:${period.id}`)?.values() ?? [])]
        const manualMap = new Map(
          bulletinManualAverages
            .filter((row) => row.insumo.courseAssignmentId === assignment.id && row.insumo.academicPeriodId === period.id)
            .map((row) => [row.insumoId, Number(row.score)]),
        )
        const s = canonical.get(`${query.studentId}:${assignment.id}:${period.id}`) ?? this.applyManualInsumoAverages(
          computePeriodSummary(groups, assignment.examWeight, gradingScaleMax, assignment.projectWeight ?? undefined),
          manualMap,
          assignment.examWeight,
        )
        const pedRec = pedRecMap.get(`${assignment.id}:${period.id}`) ?? null
        const effectiveTotal = applyRecovery(s.total, pedRec, gradingCfg)

        return {
          periodId: period.id,
          periodName: period.name,
          regularAvg: s.insumosBase,
          examenAvg: s.examenAvg,
          proyectoAvg: s.proyectoAvg,
          total: effectiveTotal,
          code: subjectReportCode(effectiveTotal, assignment.subject.isQualitative, qualitativeValueScale, levelPolicy, decimals),
        }
      })

      const finalAverage = this.avg(periodGrades.map((p) => p.total))
      return {
        assignmentId: assignment.id,
        subjectName: assignment.subject.name,
        examWeight: assignment.examWeight,
        projectWeight: assignment.projectWeight ?? assignment.examWeight / 2,
        isQualitative,
        teacherName: assignment.teacher?.profile
          ? `${assignment.teacher.profile.lastName} ${assignment.teacher.profile.firstName}`
          : '',
        periodGrades,
        finalAverage,
        finalCode: subjectReportCode(finalAverage, assignment.subject.isQualitative, qualitativeValueScale, levelPolicy, decimals),
        supletorio: supletorioByAssignment.get(assignment.id) ?? null,
        promFinal: finalAverage,
      }
    })

    const attendanceRecords = await prisma.attendanceRecord.findMany({
      where: {
        institutionId,
        studentId: query.studentId,
        // Cubrir ambos modos: por-materia (courseAssignment) y diario (parallelId)
        OR: [
          { courseAssignment: { parallelId: query.parallelId, academicYearId: query.yearId } },
          { parallelId: query.parallelId, courseAssignmentId: null },
        ],
        date: {
          gte: year.startDate,
          lte: year.endDate,
        },
      },
      select: {
        date: true,
        status: true,
      },
      orderBy: { date: 'asc' },
    })

    const dailyStatus = new Map<string, string[]>()
    for (const record of attendanceRecords) {
      const dateStr = record.date.toISOString().split('T')[0]
      if (!dailyStatus.has(dateStr)) dailyStatus.set(dateStr, [])
      dailyStatus.get(dateStr)!.push(record.status)
    }

    const attendanceByPeriod = periods.map((period) => {
      const summary = {
        periodId: period.id,
        periodName: period.name,
        justifiedAbsences: 0,
        unjustifiedAbsences: 0,
        attendedDays: 0,
        lateCount: 0,
      }

      for (const [dateStr, statuses] of dailyStatus.entries()) {
        const date = new Date(`${dateStr}T12:00:00`)
        if (date < period.startDate || date > period.endDate) continue

        if (statuses.includes('absent')) {
          summary.unjustifiedAbsences += 1
        } else if (statuses.includes('late')) {
          summary.attendedDays += 1
          summary.lateCount += 1
        } else if (statuses.includes('excused')) {
          summary.justifiedAbsences += 1
          summary.attendedDays += 1
        } else if (statuses.includes('present')) {
          summary.attendedDays += 1
        }
      }

      return summary
    })

    const behaviorGrades = await prisma.behaviorGrade.findMany({
      where: { institutionId, studentId: query.studentId, academicPeriodId: { in: periodIds } },
      select: { academicPeriodId: true, code: true, notes: true },
    })
    const behaviorByPeriodMap = new Map(behaviorGrades.map((b) => [b.academicPeriodId, b]))
    const behaviorByPeriod = periods.map((period) => {
      const b = behaviorByPeriodMap.get(period.id)
      return {
        periodId: period.id,
        periodName: period.name,
        code: b?.code ?? null,
        notes: b?.notes ?? null,
      }
    })

    // Materias académicas (cuantitativas) vs cualitativas (se muestran como letra).
    const academicSubjects = subjects.filter((s) => !s.isQualitative)
    const qualitativeSubjects = subjects.filter((s) => s.isQualitative)

    return {
      institution: institution ? { id: institution.id, name: institution.name } : null,
      academicYear: { id: year.id, name: year.name },
      parallel,
      student: enrollment.student,
      periods: periods.map((p) => ({ id: p.id, name: p.name, periodNumber: p.periodNumber })),
      gradingColumns: bulletinGradeColumns(subjects.filter((subject) => !subject.isQualitative)),
      subjects: academicSubjects,
      qualitativeSubjects,
      qualitativeValueScale: levelPolicy
        ? [...levelPolicy.scale, ...(levelPolicy.applyToAllSubjects !== true && assignments.some(a => a.subject.isQualitative) ? qualitativeValueScale : [])]
        : qualitativeValueScale,
      qualitativeReporting: qualitativeByLevel && reportingPolicy ? reportingPolicy : null,
      attendanceByPeriod,
      behaviorByPeriod,
      // El promedio general usa SOLO las materias cuantitativas.
      overallAverage: this.avg(academicSubjects.map((s) => s.finalAverage)),
    }
  }
}
