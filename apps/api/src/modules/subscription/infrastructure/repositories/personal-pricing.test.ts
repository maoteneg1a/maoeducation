import { beforeEach, describe, expect, it, vi } from 'vitest'
import { personalOffer, pricingSchema, readPricing } from '../../domain/personal-pricing'

const db = vi.hoisted(() => ({
  platformSetting: { findUnique: vi.fn() },
  subscription: { findUnique: vi.fn(), update: vi.fn() },
  subscriptionPayment: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  $transaction: vi.fn(), $queryRaw: vi.fn(),
}))
vi.mock('../../../../shared/infrastructure/database/prisma', () => ({ prisma: db }))
import { PrismaSubscriptionRepository } from './prisma-subscription.repository'

const repo = new PrismaSubscriptionRepository()
const file = { fileName: 'p.pdf', storedName: 's.pdf', fileSize: 5, mimeType: 'application/pdf' }
const pricing = readPricing(null)
const dto = { offerCode: 'first_year', currency: 'USD', amount: 9.99, providerTransactionId: ' tx1 ', paymentMethod: 'payphone' as const }

beforeEach(() => {
  vi.resetAllMocks()
  db.$transaction.mockImplementation(fn => fn(db))
  db.platformSetting.findUnique.mockResolvedValue({ value: pricing })
  db.subscriptionPayment.findFirst.mockResolvedValue(null)
  db.subscription.findUnique.mockResolvedValue({ id: 's', institution: { settings: { accountType: 'personal' } } })
  db.subscriptionPayment.create.mockImplementation(async ({data}) => ({ ...data, createdAt: new Date() }))
})

describe('planes de aulas personales', () => {
  it('muestra el primer año sin contar pruebas, pagos pendientes ni rechazados', async () => {
    expect(await repo.getOffer('i')).toEqual(personalOffer(pricing, false))
    expect(db.subscriptionPayment.findFirst).toHaveBeenCalledWith({
      where: { institutionId: 'i', status: 'approved' }, select: { id: true },
    })
    expect(personalOffer(pricing, false)).toMatchObject({ price: 9.99, renewalPrice: 19.99, paymentUrl: pricing.firstUrl })
  })
  it('impide enlaces ajenos, repetidos o importes con fracciones de centavo', () => {
    for (const bad of [{ firstUrl: 'https://ppls.me.evil/1' }, { firstUrl: pricing.renewalUrl }, { firstPrice: 1.001 }]) {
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
    await expect(repo.submitPayment('i', 'a', { ...dto, offerCode: 'renewal' }, file)).rejects.toThrow('oferta')
    await expect(repo.submitPayment('i', 'a', { ...dto, providerTransactionId: '' }, file)).rejects.toThrow('transacción')
    expect(await repo.submitPayment('i', 'a', dto, file)).toMatchObject({ personalOfferCode: 'first_year', providerTransactionId: 'TX1' })
  })
  it('exige renovación tras el primer pago aunque haya vencido el año', async () => {
    db.subscriptionPayment.findFirst.mockResolvedValue({ id: 'old' })
    expect(await repo.getOffer('i')).toMatchObject({ code: 'renewal', price: 19.99, paymentUrl: pricing.renewalUrl })
    await expect(repo.submitPayment('i', 'a', dto, file)).rejects.toThrow('oferta')
    await expect(repo.submitPayment('i', 'a', { ...dto, offerCode: 'renewal' }, file)).rejects.toThrow('oferta')
    expect(db.subscriptionPayment.create).not.toHaveBeenCalled()
    const receipt = await repo.submitPayment('i', 'a', { ...dto, offerCode: 'renewal', amount: 19.99 }, file)
    expect(receipt.personalOfferCode).toBe('renewal')
  })
  it('respeta los dos precios y enlaces configurados por el propietario', async () => {
    const value = { firstPrice: 7, renewalPrice: 15, firstUrl: 'https://ppls.me/first', renewalUrl: 'https://ppls.me/renew' }
    db.platformSetting.findUnique.mockResolvedValue({ value })
    expect(await repo.getOffer('i')).toMatchObject({ price: 7, paymentUrl: value.firstUrl })
    db.subscriptionPayment.findFirst.mockResolvedValue({ id: 'prior' })
    expect(await repo.getOffer('i')).toMatchObject({ price: 15, paymentUrl: value.renewalUrl })
  })
  it('activa Docente al aprobar y rechaza cambios en el importe', async () => {
    db.subscriptionPayment.findUnique.mockResolvedValue({ institutionId: 'i', status: 'pending', personalOfferCode: 'first_year', amount: 9.99 })
    db.subscriptionPayment.updateMany.mockResolvedValue({ count: 1 })
    const expiresAt = '2029-01-01'
    await expect(repo.approvePayment('id','owner',{ expiresAt, amount: 19.99 })).rejects.toThrow('monto')
    expect(db.subscription.update).not.toHaveBeenCalled()
    await repo.approvePayment('id','owner',{ expiresAt })
    expect(db.subscription.update).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ plan: 'paid', personalTier: 'docente' }),
    }))
  })
})
