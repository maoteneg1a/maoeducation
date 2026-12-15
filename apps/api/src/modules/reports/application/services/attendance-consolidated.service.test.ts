import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getAttendanceConsolidated } from './attendance-consolidated.service'

const db = vi.hoisted(() => ({
  academicPeriod: { findFirst: vi.fn() },
  parallel: { findMany: vi.fn() },
  studentEnrollment: { findMany: vi.fn() },
  attendanceRecord: { findMany: vi.fn() },
  classAttendanceRecord: { findMany: vi.fn() },
  user: { findMany: vi.fn() },
}))
vi.mock('../../../../shared/infrastructure/database/prisma', () => ({ prisma: db }))

const admin = { institutionId: 'school', sub: 'admin', roles: ['admin'] }
const date = (day: number) => new Date(Date.UTC(2026, 8, day))
const grade = { id: 'grade', name: 'Sexto', attendanceMode: 'daily' }

beforeEach(() => {
  vi.resetAllMocks()
  db.academicPeriod.findFirst.mockResolvedValue({
    id: 'period', name: 'Primer trimestre', startDate: date(1), endDate: date(30),
    academicYear: { id: 'year', name: '2026-2027', institution: { name: 'Escuela' } },
  })
  db.parallel.findMany.mockResolvedValue([
    { id: 'daily', name: 'A', attendanceMode: null, level: grade },
    { id: 'subject', name: 'B', attendanceMode: 'per_subject', level: grade },
  ])
  db.studentEnrollment.findMany.mockResolvedValue([
    { studentId: 'current', parallelId: 'daily', status: 'active' },
    { studentId: 'withdrawn', parallelId: 'daily', status: 'withdrawn' },
    { studentId: 'another', parallelId: 'subject', status: 'active' },
    { studentId: 'unrecorded', parallelId: 'subject', status: 'active' },
  ])
  db.user.findMany.mockResolvedValue([
    { id: 'current', profile: { firstName: 'Ana', lastName: 'Carrera' } },
    { id: 'withdrawn', profile: { firstName: 'Luis', lastName: 'Alvarado' } },
    { id: 'another', profile: { firstName: 'Rosa', lastName: 'López' } },
    { id: 'unrecorded', profile: { firstName: 'Luz', lastName: 'Vera' } },
  ])
})

describe('consolidado trimestral', () => {
  it('cuenta una vez por día, incluye asistencias históricas y suma los paralelos del grado', async () => {
    const daily = (studentId: string, day: number, status: string) =>
      ({ studentId, date: date(day), status, parallelId: 'daily' })
    const subject = (courseAssignmentId: string, day: number, status: string) =>
      ({ studentId: 'another', courseAssignmentId, date: date(day), status, courseAssignment: { parallelId: 'subject' } })
    db.attendanceRecord.findMany
      .mockResolvedValueOnce([
        daily('current', 1, 'present'), daily('current', 2, 'late'), daily('current', 3, 'excused'),
        daily('current', 30, 'absent'), daily('withdrawn', 1, 'present'),
      ])
      .mockResolvedValueOnce([subject('legacy', 3, 'present'), subject('math', 2, 'absent')])
    db.classAttendanceRecord.findMany.mockResolvedValue([
      subject('math', 2, 'present'), subject('science', 2, 'present'), subject('science', 3, 'absent'),
      subject('language', 3, 'late'), subject('arts', 3, 'late'),
    ])

    const report = await getAttendanceConsolidated(admin, 'period', grade.id)

    expect(db.attendanceRecord.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      where: {
        institutionId: 'school', date: { gte: date(1), lte: date(30) },
        parallelId: { in: ['daily'] }, courseAssignmentId: null,
      },
    }))
    expect(report.grades[0]).toMatchObject({
      totals: { attended: 4, excused: 1, absent: 2, late: 2 },
      parallels: [
        { name: 'A', students: [
          { name: 'Alvarado Luis', attended: 1, excused: 0, absent: 0, late: 0 },
          { name: 'Carrera Ana', attended: 2, excused: 1, absent: 1, late: 1 },
        ] },
        { name: 'B', students: [
          { name: 'López Rosa', attended: 1, excused: 0, absent: 1, late: 1 },
          { name: 'Vera Luz', attended: 0, excused: 0, absent: 0, late: 0 },
        ] },
      ],
    })
  })

  it('rechaza a representantes y períodos ajenos a la institución', async () => {
    await expect(getAttendanceConsolidated({ ...admin, roles: ['guardian'] }, 'period')).rejects.toThrow()
    expect(db.academicPeriod.findFirst).not.toHaveBeenCalled()
    db.academicPeriod.findFirst.mockResolvedValue(null)
    await expect(getAttendanceConsolidated(admin, 'another-school-period')).rejects.toThrow('Período no encontrado')
    expect(db.academicPeriod.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: { id: 'another-school-period', academicYear: { institutionId: 'school' } },
    }))
  })
})
