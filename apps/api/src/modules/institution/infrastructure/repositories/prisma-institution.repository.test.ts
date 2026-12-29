import { beforeEach, describe, expect, it, vi } from 'vitest'

const db = vi.hoisted(() => ({
  institution: { findUnique: vi.fn(), update: vi.fn() },
  courseAssignment: { updateMany: vi.fn() },
  $transaction: vi.fn(),
}))
vi.mock('../../../../shared/infrastructure/database/prisma', () => ({ prisma: db }))
import { PrismaInstitutionRepository } from './prisma-institution.repository'

beforeEach(() => {
  vi.resetAllMocks()
  db.institution.findUnique.mockResolvedValue({ settings: { accountType: 'personal', gradingConfig: { defaultExamWeight: 30 } } })
  db.institution.update.mockImplementation(async ({ data }) => ({ settings: data.settings }))
  db.$transaction.mockImplementation(async (operation) => operation(db))
})

const repo = new PrismaInstitutionRepository()

describe('administrator period grading percentages', () => {
  it('returns the previous 50/50 split for settings saved before project weights existed', async () => {
    const config = await repo.getGradingConfig('school')
    expect(config.defaultExamWeight).toBe(30)
    expect(config.defaultProjectWeight).toBe(15)
  })

  it('applies changed percentages to existing courses in this account and preserves unrelated settings', async () => {
    const config = await repo.updateGradingConfig('school', { defaultExamWeight: 30, defaultProjectWeight: 10 })
    expect(config.defaultProjectWeight).toBe(10)
    expect(db.courseAssignment.updateMany).toHaveBeenCalledWith({
      where: { institutionId: 'school' }, data: { examWeight: 30, projectWeight: 10 },
    })
    expect(db.institution.update).toHaveBeenCalledWith(expect.objectContaining({
      data: { settings: expect.objectContaining({ accountType: 'personal' }) },
    }))
  })

  it('keeps per-course overrides when saving unrelated configuration', async () => {
    await repo.updateGradingConfig('school', { educarEcuadorExportEnabled: false })
    expect(db.courseAssignment.updateMany).not.toHaveBeenCalled()
  })

  it('preserves the project percentage when an older client resends the same combined weight', async () => {
    db.institution.findUnique.mockResolvedValue({ settings: { gradingConfig: { defaultExamWeight: 30, defaultProjectWeight: 10 } } })
    const config = await repo.updateGradingConfig('school', { defaultExamWeight: 30 })
    expect(config.defaultProjectWeight).toBe(10)
    expect(db.courseAssignment.updateMany).not.toHaveBeenCalled()
  })

  it('rejects invalid project percentages before writing configuration or recalculating courses', async () => {
    await expect(repo.updateGradingConfig('school', { defaultExamWeight: 30, defaultProjectWeight: 40 })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.$transaction).not.toHaveBeenCalled()
    expect(db.courseAssignment.updateMany).not.toHaveBeenCalled()
    expect(db.institution.update).not.toHaveBeenCalled()
  })

  it('persists both institutional formative modalities without changing subject weights', async () => {
    for (const mode of ['activity_set', 'period_formative'] as const) {
      const config = await repo.updateGradingConfig('school', { formativeReinforcement: { mode, reinforcementWeight: 40, cap: 7 } })
      expect(config.formativeReinforcement).toEqual({ mode, reinforcementWeight: 40, cap: 7 })
    }
    expect(db.courseAssignment.updateMany).not.toHaveBeenCalled()
  })

  it('keeps existing institutions unconfigured and derives the default cap from their scale', async () => {
    db.institution.findUnique.mockResolvedValue({ settings: { gradingConfig: { gradingScaleMax: 5 } } })
    expect((await repo.getGradingConfig('school')).formativeReinforcement).toEqual({ mode: null, reinforcementWeight: 50, cap: 3.5 })
  })

  it('rejects an invalid formative policy before persisting settings', async () => {
    await expect(repo.updateGradingConfig('school', { formativeReinforcement: { reinforcementWeight: 100 } })).rejects.toMatchObject({ statusCode: 400 })
    expect(db.$transaction).not.toHaveBeenCalled()
  })
})

describe('acceso personal a Educa Ecuador', () => {
  it.each([
    ['personal','paid','starter',true],
    ['personal','paid','pro',true],
    ['personal','trial',null,true],
    ['institution','paid',null,true],
  ] as const)('respeta el tipo de cuenta %s y plan %s/%s', async (accountType, plan, personalTier, enabled) => {
    db.institution.findUnique.mockResolvedValue({
      settings: { accountType, gradingConfig: { educarEcuadorExportEnabled: true } },
      subscription: { plan, personalTier, startsAt: new Date(), expiresAt: new Date(Date.now()+86400000), graceDays: 0, suspendedAt: null },
    })
    expect((await repo.getGradingConfig('school')).educarEcuadorExportEnabled).toBe(enabled)
  })
})
