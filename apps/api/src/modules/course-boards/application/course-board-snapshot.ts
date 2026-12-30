import type { Prisma } from '@prisma/client'
import { computePeriodGrades } from '../../../shared/infrastructure/services/period-grades.service'
import { applyRecovery, type QualitativeBand } from '../../../shared/domain/grade-math'
import { formatScore, resolveAgreement } from '../../../shared/domain/agreement-rules'
import { DEFAULT_QUALITATIVE_VALUE_SCALE } from '../../reports/infrastructure/prisma-report.repository'
import { DEFAULT_QUALITATIVE_REPORTING_POLICY, subjectReportCode, usesQualitativeReporting, type QualitativeReportingPolicy } from '../../../shared/domain/qualitative-reporting'
import { boardConfig } from '../domain/course-board-config'
import type { BoardSnapshot } from '../domain/course-board.types'
import { isPreparatoryLevel } from '../../preparatoria/domain/preparatoria-policy'
import { preparatoryBoardSummary } from '../../preparatoria/application/preparatoria.service'

export async function buildBoardSnapshot(db: Prisma.TransactionClient, institutionId: string, parallelId: string, periodId: string): Promise<BoardSnapshot> {
  const parallel = await db.parallel.findFirstOrThrow({
    where: { id: parallelId, institutionId },
    include: { level: true, academicYear: true, tutor: { select: { profile: true } } },
  })
  const [institution, period, assignments, enrollments] = await Promise.all([
    db.institution.findUniqueOrThrow({ where: { id: institutionId }, select: { name: true, code: true, settings: true } }),
    db.academicPeriod.findFirstOrThrow({ where: { id: periodId, academicYearId: parallel.academicYearId } }),
    db.courseAssignment.findMany({
      where: { institutionId, parallelId, academicYearId: parallel.academicYearId, isActive: true },
      include: { subject: true, teacher: { select: { profile: true } } }, orderBy: [{ subject: { name: 'asc' } }, { id: 'asc' }],
    }),
    db.studentEnrollment.findMany({
      where: { institutionId, parallelId, academicYearId: parallel.academicYearId, status: 'active' },
      select: { student: { select: { id: true, profile: true } } },
    }),
  ])
  const cfg = boardConfig(institution.settings)
  const settings = institution.settings as { gradingConfig?: { gradingScaleMax?: number; qualitativeValueScale?: QualitativeBand[]; pedagogicRecovery?: { mode?: 'replace_if_higher' | 'average' }; qualitativeReporting?: QualitativeReportingPolicy } }
  const grading = settings.gradingConfig ?? {}
  const reportPolicy = grading.qualitativeReporting ?? DEFAULT_QUALITATIVE_REPORTING_POLICY
  const subjectScale = grading.qualitativeValueScale ?? DEFAULT_QUALITATIVE_VALUE_SCALE
  const qualitativeByLevel = usesQualitativeReporting(reportPolicy, parallel.level)
  const studentIds = enrollments.map((e) => e.student.id)
  const assignmentIds = assignments.map((a) => a.id)
  const [summaries, recoveries, attendance, incidents, reinforcement, behavior] = await Promise.all([
    computePeriodGrades(institutionId, { assignmentIds, studentIds, periodIds: [periodId], gradingScaleMax: grading.gradingScaleMax ?? 10 }, db),
    db.pedagogicRecovery.findMany({ where: { institutionId, academicPeriodId: periodId, studentId: { in: studentIds }, courseAssignmentId: { in: assignmentIds } }, select: { studentId: true, courseAssignmentId: true, score: true } }),
    cfg.showAttendance ? db.attendanceRecord.findMany({
      where: { institutionId, studentId: { in: studentIds }, date: { gte: period.startDate, lte: period.endDate }, ...(parallel.level.attendanceMode === 'daily' ? { parallelId } : { courseAssignmentId: { in: assignmentIds } }) },
      select: { studentId: true, status: true },
    }) : [],
    cfg.showIncidents ? db.disciplinaryIncident.groupBy({ by: ['studentId'], where: { institutionId, studentId: { in: studentIds }, incidentDate: { gte: period.startDate, lte: period.endDate } }, _count: { _all: true } }) : [],
    cfg.showReinforcement ? db.reinforcementPlan.findMany({
      where: { institutionId, planType: 'academico', academicPeriodId: periodId, courseAssignmentId: { in: assignmentIds } },
      select: { id: true, studentId: true, participants: { select: { studentId: true } } },
    }) : [],
    db.behaviorGrade.findMany({ where: { institutionId, academicPeriodId: periodId, studentId: { in: studentIds } }, select: { studentId: true, code: true, notes: true } }),
  ])
  const recoveryByStudent = new Map(recoveries.map((r) => [`${r.studentId}:${r.courseAssignmentId}`, r.score == null ? null : Number(r.score)]))
  const rules = resolveAgreement(institution.settings, parallel.academicYearId)
  const name = (p: { firstName: string; lastName: string } | null) => p ? `${p.lastName} ${p.firstName}`.trim() : 'Sin nombre'
  const preparatory = isPreparatoryLevel(parallel.level)
    ? await preparatoryBoardSummary(db, institutionId, institution.code, parallel.id, parallel.academicYearId, parallel.academicYear.name, periodId, studentIds)
    : null
  return {
    institutionName: institution.name, logoUrl: (institution.settings as { branding?: { logoUrl?: string } })?.branding?.logoUrl ?? null, parallelName: `${parallel.level.name} ${parallel.name}`,
    yearName: parallel.academicYear.name, periodName: period.name, tutorName: parallel.tutor ? name(parallel.tutor.profile) : 'Sin tutor asignado',
    generatedAt: new Date().toISOString(), config: cfg, evaluationMode: preparatory ? 'preparatory' : 'numeric',
    preparatoryScale: preparatory?.scale ?? undefined,
    preparatoryIndicators: preparatory?.indicators ?? undefined,
    qualitativeReporting: {
      enabled: qualitativeByLevel,
      ...(qualitativeByLevel && reportPolicy.applyToAllSubjects !== true && assignments.some(a => a.subject.isQualitative) ? {subjectScale} : {}),
      scale: reportPolicy?.scale ?? [],
      notEvaluatedCode: reportPolicy?.notEvaluatedCode ?? 'NE',
      notEvaluatedLabel: reportPolicy?.notEvaluatedLabel ?? 'No evaluado',
    },
    subjects: preparatory
      ? preparatory.ambits.map((ambit) => ({ id: ambit.id, name: ambit.name, teacherId: '', teacherName: 'Valoraciones de Preparatoria', isQualitative: true }))
      : assignments.map((a) => ({ id: a.id, name: a.subject.name, teacherId: a.teacherId, teacherName: name(a.teacher.profile), isQualitative: a.subject.isQualitative })),
    rows: enrollments.map(({ student }) => {
      const b = behavior.find((item) => item.studentId === student.id)
      return {
        id: student.id, name: name(student.profile), dni: student.profile?.dni ?? null,
        grades: preparatory ? preparatory.ambits.map((ambit) => {
          const cell = preparatory.cells.get(`${student.id}:${ambit.id}`)
          return { assignmentId: ambit.id, value: null, display: cell?.display ?? '—', qualitativeCode: cell?.averageCode ?? null, qualitativeCounts: cell?.counts ?? {}, qualitativeDetails: cell?.details ?? [], missingCount: cell?.missingCount ?? ambit.itemKeys.length, partial: (cell?.missingCount ?? ambit.itemKeys.length) > 0 }
        }) : assignments.map((a) => {
          const s = summaries.get(`${student.id}:${a.id}:${periodId}`)
          const value = applyRecovery(s?.total ?? null, recoveryByStudent.get(`${student.id}:${a.id}`) ?? null, grading.pedagogicRecovery?.mode ?? 'replace_if_higher')
          const partial = value != null && (!s || ((a.examWeight < 100 && s.insumosBase == null)
            || (a.examWeight - (a.projectWeight ?? a.examWeight / 2) > 0 && s.examenAvg == null)
            || ((a.projectWeight ?? a.examWeight / 2) > 0 && s.proyectoAvg == null)))
          const numericDisplay = formatScore(value, rules?.decimals)
          const qualitativeCode = subjectReportCode(value, a.subject.isQualitative, subjectScale, qualitativeByLevel ? reportPolicy : undefined, rules?.decimals)
          const display = qualitativeByLevel ? `${numericDisplay} · ${qualitativeCode}` : qualitativeCode ?? numericDisplay
          return { assignmentId: a.id, value, display, numericDisplay, qualitativeCode, partial }
        }),
        // Registros de asistencia: por materia o jornada según lo que use el curso.
        absences: attendance.filter((a) => a.studentId === student.id && (a.status === 'absent' || a.status === 'excused')).length,
        late: attendance.filter((a) => a.studentId === student.id && a.status === 'late').length,
        incidents: incidents.find((i) => i.studentId === student.id)?._count._all ?? 0,
        reinforcement: reinforcement.filter((p) => p.studentId === student.id || p.participants.some((item) => item.studentId === student.id)).length,
        behavior: b?.code ?? null, observation: b?.notes ?? null,
      }
    }).sort((a, b) => a.name.localeCompare(b.name, 'es', { sensitivity: 'base' }) || a.id.localeCompare(b.id)),
  }
}

// Solo para consulta. El cierre y sus firmas se validan contra la matriz archivada.
export function closedBoardView(
  archived: BoardSnapshot,
  settings: unknown,
  parallel: { academicYearId: string; level: { code: string; subnivel: string | null } },
): BoardSnapshot {
  const policy = (settings as { gradingConfig?: { qualitativeReporting?: QualitativeReportingPolicy } } | null)
    ?.gradingConfig?.qualitativeReporting
  if (archived.evaluationMode === 'preparatory' || policy?.applyToAllSubjects !== true ||
      !usesQualitativeReporting(policy, parallel.level)) return archived

  const decimals = resolveAgreement(settings, parallel.academicYearId)?.decimals
  return {
    ...archived,
    qualitativeReporting: {
      enabled: true,
      scale: policy.scale,
      notEvaluatedCode: policy.notEvaluatedCode,
      notEvaluatedLabel: policy.notEvaluatedLabel,
    },
    rows: archived.rows.map(row => ({
      ...row,
      grades: row.grades.map(grade => {
        const numericDisplay = grade.numericDisplay ?? formatScore(grade.value, decimals)
        const qualitativeCode = subjectReportCode(grade.value, false, [], policy, decimals)
        return { ...grade, numericDisplay, qualitativeCode, display: `${numericDisplay} · ${qualitativeCode}` }
      }),
    })),
  }
}
