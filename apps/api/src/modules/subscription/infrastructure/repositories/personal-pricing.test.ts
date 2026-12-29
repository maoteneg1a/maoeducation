import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalOffers, pricingSchema, readPricing } from '../../domain/personal-pricing'

const db = vi.hoisted(() => ({
  platformSetting: { findUnique: vi.fn() },
  subscription: { findUnique: vi.fn(), update: vi.fn() },
  subscriptionPayment: { groupBy: vi.fn(), findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  $transaction: vi.fn(), $queryRaw: vi.fn(),
}))
vi.mock('../../../../shared/infrastructure/database/prisma', () => ({ prisma: db }))
import { PrismaSubscriptionRepository } from './prisma-subscription.repository'

const repo = new PrismaSubscriptionRepository()
const file = { fileName: 'p.pdf', storedName: 's.pdf', fileSize: 5, mimeType: 'application/pdf' }
const pricing = readPricing({ founderLimit: 100 })
const dto = { offerCode: 'starter', currency: 'USD', amount: 9.99, providerTransactionId: ' tx1 ', paymentMethod: 'payphone' as const }

beforeEach(() => {
  vi.resetAllMocks()
  db.$transaction.mockImplementation(fn => fn(db))
  db.platformSetting.findUnique.mockResolvedValue({ value: pricing })
  db.subscriptionPayment.groupBy.mockResolvedValue([])
  db.subscription.findUnique.mockResolvedValue({ id: 's', institution: { settings: { accountType: 'personal' } } })
  db.subscriptionPayment.create.mockImplementation(async ({data}) => ({ ...data, createdAt: new Date() }))
})

describe('planes de aulas personales', () => {
  it('ofrece la tarifa regular desde el aula 101 y conserva la fundadora', () => {
    expect(personalOffers(pricing, 99).pro.price).toBe(19.99)
    expect(personalOffers(pricing, 100).pro.price).toBe(29.99)
    expect(personalOffers(pricing, 100, true).pro.price).toBe(19.99)
  })
  it('impide enlaces ajenos, repetidos o importes con fracciones de centavo', () => {
    for (const bad of [{ starterUrl: 'https://ppls.me.evil/1' }, { starterUrl: pricing.regularUrl }, { starterPrice: 1.001 }]) {
      expect(pricingSchema.safeParse({ ...pricing, ...bad }).success).toBe(false)
    }
  })
  it('no exige campos nuevos ni consulta precios para instituciones', async () => {
    db.subscription.findUnique.mockResolvedValue({ id: 's', institution: { settings: {} } })
    const p = await repo.submitPayment('school', 'a', {}, file)
    expect(p).toMatchObject({ amount: null, personalOfferCode: null, providerTransactionId: null, paymentMethod: 'bank_transfer' })
    expect(db.platformSetting.findUnique).not.toHaveBeenCalled()
  })
  it('valida precios en el servidor y normaliza el número', async () => {
    await expect(repo.submitPayment('i', 'a', { ...dto, offerCode: 'founder' }, file)).rejects.toThrow('oferta')
    await expect(repo.submitPayment('i', 'a', { ...dto, providerTransactionId: '' }, file)).rejects.toThrow('transacción')
    expect(await repo.submitPayment('i', 'a', dto, file)).toMatchObject({ personalOfferCode: 'starter', providerTransactionId: 'TX1' })
  })
  it('cuenta aulas personales únicas y respeta el precio y enlace originales', async () => {
    db.subscriptionPayment.groupBy.mockResolvedValue([{ institutionId: 'i' }])
    db.subscriptionPayment.findFirst.mockResolvedValue({ amount: 14.99, personalOfferUrl: 'https://ppls.me/old' })
    expect((await repo.getOffers('i')).pro).toMatchObject({ price: 14.99, paymentUrl: 'https://ppls.me/old', remaining: 99 })
    expect(db.subscriptionPayment.groupBy).toHaveBeenCalledWith({
      by: ['institutionId'], where: { status: 'approved', personalOfferCode: 'founder',
        institution: { settings: { path: ['accountType'], equals: 'personal' } } },
    })
  })
  it('verifica el último cupo dentro de la transacción de aprobación', async () => {
    db.subscriptionPayment.findUnique.mockResolvedValue({ institutionId: 'i', status: 'pending', personalOfferCode: 'founder', amount: 19.99 })
    db.platformSetting.findUnique.mockResolvedValue({ value: { ...pricing, founderLimit: 0 } })
    await expect(repo.approvePayment('id','owner',{ expiresAt: '2029-01-01' })).rejects.toThrow('Cupos')
    expect(db.$queryRaw).toHaveBeenCalled()
    expect(db.subscription.update).not.toHaveBeenCalled()
  })
})
