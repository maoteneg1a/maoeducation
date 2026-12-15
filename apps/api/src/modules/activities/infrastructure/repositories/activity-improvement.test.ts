import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PrismaActivityRepository } from './prisma-activity.repository'

const db = vi.hoisted(() => ({
  activity: { findMany: vi.fn(), findFirst: vi.fn() },
  grade: { findMany: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn(), upsert: vi.fn() },
  institution: { findUnique: vi.fn() },
  studentEnrollment: { findMany: vi.fn() },
  reinforcementPlan: { findMany: vi.fn() },
  $executeRaw: vi.fn(),
  $transaction: vi.fn(),
}))
vi.mock('../../../../shared/infrastructure/database/prisma', () => ({ prisma: db }))

const repo = new PrismaActivityRepository()
const updatedAt = new Date('2026-12-09T08:00:00Z')
const original = {
  id: 'grade', activityId: 'activity', studentId: 'student', status: 'atrasado',
  score: 7, baseScore: 6, reinforcementScore: 8, isExcused: false, updatedAt,
}
const activity = {
  id: 'activity', metadata: {}, activityTypeId: 'task', activityType: { code: 'homework' },
  courseAssignmentId: 'course', academicPeriodId: 'period', maxScore: 10,
  courseAssignment: { parallelId: 'parallel', academicYearId: 'year' },
}
const improvement = { activityId: activity.id, studentId: 'student', reinforcementScore: 10 }

beforeEach(() => {
  vi.resetAllMocks()
  db.activity.findMany.mockResolvedValue([activity])
  db.activity.findFirst.mockResolvedValue(null)
  db.grade.findMany.mockResolvedValue([original])
  db.grade.updateMany.mockResolvedValue({ count: 1 })
  db.grade.findUniqueOrThrow.mockResolvedValue({ id: 'grade' })
  db.institution.findUnique.mockResolvedValue({
    settings: { gradingConfig: { activityGradeReinforcement: { mode: 'average', eligibleActivityTypeIds: ['task'] } } },
  })
  db.studentEnrollment.findMany.mockResolvedValue([{ studentId: 'student' }])
  db.reinforcementPlan.findMany.mockResolvedValue([])
  db.$transaction.mockImplementation(operation => operation(db))
})

describe('Mejora individual por actividad', () => {
  it('conserva la nota original y el estado para calcular una nueva mejora', async () => {
    await repo.bulkUpsert('school', { grades: [improvement] }, 'teacher')
    expect(db.grade.updateMany).toHaveBeenCalledWith({
      where: { id: 'grade', institutionId: 'school', updatedAt },
      data: expect.objectContaining({ baseScore: 6, score: 8, reinforcementScore: 10, status: 'atrasado' }),
    })
    expect(db.grade.upsert).not.toHaveBeenCalled()
  })

  it('permite borrar la mejora y recupera la nota original', async () => {
    await repo.bulkUpsert('school', { grades: [{ ...improvement, reinforcementScore: null }] }, 'teacher')
    expect(db.grade.updateMany).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ baseScore: null, score: 6, reinforcementScore: null, status: 'atrasado' }),
    }))
  })

  it('rechaza una mejora sin nota original y otra con un tipo deshabilitado', async () => {
    db.grade.findMany.mockResolvedValue([])
    await expect(repo.bulkUpsert('school', { grades: [improvement] }, 'teacher')).rejects.toThrow('nota original')
    db.grade.findMany.mockResolvedValue([original])
    db.institution.findUnique.mockResolvedValue({ settings: {} })
    await expect(repo.bulkUpsert('school', { grades: [improvement] }, 'teacher')).rejects.toThrow('El tipo de esta actividad')
    expect(db.grade.updateMany).not.toHaveBeenCalled()
  })

  it('rechaza si la nota cambia mientras guarda', async () => {
    db.grade.updateMany.mockResolvedValue({ count: 0 })
    await expect(repo.bulkUpsert('school', { grades: [improvement] }, 'teacher')).rejects.toThrow('La nota de la actividad cambió')
    expect(db.grade.findUniqueOrThrow).not.toHaveBeenCalled()
  })
})
