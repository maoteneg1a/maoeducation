import type { Prisma } from '@prisma/client'
import { prisma } from '../../../../shared/infrastructure/database/prisma'
import { ForbiddenError, NotFoundError } from '../../../../shared/domain/errors/app.errors'
import { getTeacherParallelIds, isPrivilegedStaff } from '../../../../shared/infrastructure/services/teacher-scope.service'

type Caller = { institutionId: string; sub: string; roles: string[] }
type AttendanceTotals = { attended: number; excused: number; absent: number; late: number }
type AttendanceDay = { status: string; late: boolean }
type Student = AttendanceTotals & { id: string; name: string }

const zero = (): AttendanceTotals => ({ attended: 0, excused: 0, absent: 0, late: 0 })
const priority = new Map([['present', 0], ['excused', 1], ['late', 2], ['absent', 3]])

function addTotals(total: AttendanceTotals, source: AttendanceTotals) {
  total.attended += source.attended
  total.excused += source.excused
  total.absent += source.absent
  total.late += source.late
}

async function parallelScope(caller: Caller): Promise<Prisma.ParallelWhereInput> {
  const { institutionId, sub, roles } = caller
  if (isPrivilegedStaff(roles)) return { institutionId }
  if (!roles.includes('teacher')) throw new ForbiddenError()
  return { institutionId, id: { in: await getTeacherParallelIds(institutionId, sub) } }
}

const periodFields = { id: true, name: true, startDate: true, endDate: true, isActive: true, isClosed: true } as const
const gradeFields = { id: true, name: true } as const

export async function getAttendanceConsolidatedOptions(caller: Caller) {
  const scope = await parallelScope(caller)
  const years = await prisma.academicYear.findMany({
    where: { institutionId: caller.institutionId, parallels: { some: scope } },
    select: {
      id: true,
      name: true,
      isActive: true,
      academicPeriods: { select: periodFields, orderBy: { periodNumber: 'asc' } },
      parallels: {
        where: scope,
        select: { level: { select: gradeFields } },
        orderBy: [{ level: { sortOrder: 'asc' } }, { name: 'asc' }],
      },
    },
    orderBy: [{ isActive: 'desc' }, { startDate: 'desc' }],
  })
  return years.map(({ parallels, ...year }) => ({
    ...year,
    grades: [...new Map(parallels.map(({ level }) => [level.id, level])).values()],
  }))
}

export async function getAttendanceConsolidated(caller: Caller, periodId: string, levelId?: string) {
  const scope = await parallelScope(caller)
  const { institutionId } = caller
  const period = await prisma.academicPeriod.findFirst({
    where: { id: periodId, academicYear: { institutionId } },
    select: {
      ...periodFields,
      academicYear: { select: { id: true, name: true, institution: { select: { name: true } } } },
    },
  })
  if (!period) throw new NotFoundError('Período no encontrado')
  const academicYearId = period.academicYear.id
  const parallels = await prisma.parallel.findMany({
    where: { ...scope, academicYearId, ...(levelId && { levelId }) },
    select: {
      id: true, name: true, attendanceMode: true, level: { select: { ...gradeFields, attendanceMode: true } },
    },
    orderBy: [{ level: { sortOrder: 'asc' } }, { name: 'asc' }],
  })
  if (levelId && !parallels.length) throw new NotFoundError('Grado no encontrado')
  const dailyIds = parallels.filter(p => (p.attendanceMode ?? p.level.attendanceMode) === 'daily').map(p => p.id)
  const subjectIds = parallels.filter(p => (p.attendanceMode ?? p.level.attendanceMode) !== 'daily').map(p => p.id)
  const assignmentScope = {
    institutionId,
    academicYearId,
    parallelId: { in: subjectIds },
    ...(!isPrivilegedStaff(caller.roles) && { OR: [{ teacherId: caller.sub }, { parallel: { tutorId: caller.sub } }] }),
  } satisfies Prisma.CourseAssignmentWhereInput

  const range = { institutionId, date: { gte: period.startDate, lte: period.endDate } }
  const recordFields = { studentId: true, date: true, status: true } as const
  const [enrollments, daily, bySubject, byHour] = await Promise.all([
    prisma.studentEnrollment.findMany({
      where: { institutionId, academicYearId, parallelId: { in: parallels.map(p => p.id) } },
      select: { studentId: true, parallelId: true, status: true },
    }),
    prisma.attendanceRecord.findMany({
      where: { ...range, parallelId: { in: dailyIds }, courseAssignmentId: null },
      select: { ...recordFields, parallelId: true },
    }),
    prisma.attendanceRecord.findMany({
      where: { ...range, parallelId: null, courseAssignment: assignmentScope },
      select: { ...recordFields, courseAssignmentId: true, courseAssignment: { select: { parallelId: true } } },
    }),
    prisma.classAttendanceRecord.findMany({
      where: { ...range, courseAssignment: assignmentScope },
      select: { ...recordFields, courseAssignmentId: true, courseAssignment: { select: { parallelId: true } } },
    }),
  ])

  const roster = new Map(parallels.map(p => [p.id, new Map<string, Map<number, AttendanceDay>>()]))
  for (const student of enrollments) {
    if (student.status === 'active') roster.get(student.parallelId)?.set(student.studentId, new Map())
  }

  function recordDay(parallelId: string, record: { studentId: string; date: Date; status: string }) {
    const students = roster.get(parallelId)!
    const rank = priority.get(record.status)
    if (rank === undefined) return
    const days = students.get(record.studentId) ?? new Map<number, AttendanceDay>()
    students.set(record.studentId, days)
    const date = record.date.getTime()
    const previous = days.get(date)
    days.set(date, {
      status: previous && priority.get(previous.status)! >= rank ? previous.status : record.status,
      late: record.status === 'late' || previous?.late === true,
    })
  }

  for (const record of daily) {
    if (record.parallelId) recordDay(record.parallelId, record)
  }
  // El registro por hora reemplaza al registro antiguo de la misma materia y fecha.
  const hourKey = (record: (typeof bySubject)[number] | (typeof byHour)[number]) =>
    `${record.courseAssignmentId}:${record.studentId}:${record.date.getTime()}`
  const hourlyKeys = new Set(byHour.map(hourKey))
  for (const record of bySubject) {
    if (record.courseAssignment && !hourlyKeys.has(hourKey(record))) {
      recordDay(record.courseAssignment.parallelId, record)
    }
  }
  for (const record of byHour) recordDay(record.courseAssignment.parallelId, record)

  const studentIds = [...new Set([...roster.values()].flatMap(students => [...students.keys()]))]
  const users = await prisma.user.findMany({
    where: { institutionId, id: { in: studentIds } },
    select: { id: true, profile: { select: { firstName: true, lastName: true } } },
  })
  const names = new Map(users.map(({ id, profile }) => [id, profile ? `${profile.lastName} ${profile.firstName}` : 'Estudiante sin perfil']))
  const collator = new Intl.Collator('es', { sensitivity: 'base', numeric: true })
  const grades = new Map<string, {
    id: string; name: string; totals: AttendanceTotals
    parallels: Array<{ id: string; name: string; students: Student[] }>
  }>()
  for (const parallel of parallels) {
    const { id, name } = parallel.level
    const grade = grades.get(id) ?? { id, name, totals: zero(), parallels: [] }
    const students = []
    for (const [studentId, days] of roster.get(parallel.id)!) {
      const name = names.get(studentId)
      if (!name) continue
      const student = { id: studentId, name, ...zero() }
      for (const { status, late } of days.values()) {
        if (late) student.late++
        if (status === 'absent') student.absent++
        else if (status === 'excused') student.excused++
        else student.attended++
      }
      addTotals(grade.totals, student)
      students.push(student)
    }
    students.sort((a, b) => collator.compare(a.name, b.name))
    grade.parallels.push({ id: parallel.id, name: parallel.name, students })
    grades.set(id, grade)
  }
  const { institution, ...year } = period.academicYear
  return { institutionName: institution.name, period: { ...period, academicYear: year }, grades: [...grades.values()] }
}
