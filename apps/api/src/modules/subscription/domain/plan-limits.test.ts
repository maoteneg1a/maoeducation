import { describe, expect, it, vi } from 'vitest'
import type { Prisma } from '@prisma/client'
import { consumeStarter } from './plan-limits'
import { consumePlan } from '../application/plan-usage'

const bank = { kind: 'bank' } as const
const subject = (subject: string, year = 'year1') => ({ kind: 'educa' as const, subject, year })

describe('cupos de planes personales', () => {
  it('reinicia los bancos a medianoche de Ecuador y conserva las materias', () => {
    const before = new Date('2027-01-01T04:59:59Z')
    const after = new Date('2027-01-01T05:00:00Z')
    const first = consumeStarter({}, subject('math'), before)
    const full = consumeStarter(consumeStarter(first, bank, before), bank, before)
    expect(() => consumeStarter(full, bank, before)).toThrow('dos bancos')
    expect(consumeStarter(full, bank, after)).toEqual({
      play: { month: '2027-01', count: 1 }, subjects: { year1: ['math'] },
    })
  })
  it('acepta reenvíos y un nuevo año, pero bloquea una tercera materia distinta', () => {
    const full = consumeStarter(consumeStarter({}, subject('math')), subject('art'))
    expect(consumeStarter(full, subject('art')).subjects).toEqual(full.subjects)
    expect(() => consumeStarter(full, subject('history'))).toThrow('dos materias')
    expect(consumeStarter(full, subject('history', 'year2')).subjects.year2).toEqual(['history'])
  })
  it.each([
    ['personal', 'paid', 'starter', 1],
    ['personal', 'paid', 'pro', 0],
    ['personal', 'trial', null, 0],
    ['institution', 'paid', 'starter', 0],
  ] as const)('aplica el cupo solo a Starter personal (%s, %s, %s)', async (accountType, plan, personalTier, writes) => {
    const update = vi.fn()
    const tx = {
      $queryRaw: vi.fn(),
      subscription: { update, findUnique: async () => ({
        institution: { settings: { accountType } }, plan, personalTier, personalUsage: {},
        startsAt: new Date(), expiresAt: new Date(Date.now()+86400000), graceDays: 0, suspendedAt: null,
      }) },
    }
    await consumePlan(tx as unknown as Prisma.TransactionClient, 'i', bank)
    expect(update).toHaveBeenCalledTimes(writes)
  })
})
