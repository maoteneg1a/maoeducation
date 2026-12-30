import { SubscriptionInactiveError } from '../../shared/domain/errors/app.errors'
import { personalSubscriptionMiddleware } from '../../shared/infrastructure/middleware/personal-subscription.middleware'
import Fastify from 'fastify'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { buildAuthInstitution } from '../auth/application/services/auth-institution.mapper'
import { checkEntry, checkExtension, configSchema, entrySchema, useSimpleClassroom } from './classroom'
import routes from './classroom.routes'

const db = vi.hoisted(() => ({
  institution: { findUnique: vi.fn() },
  simpleCourse: { findMany: vi.fn(), updateMany: vi.fn(), findUniqueOrThrow: vi.fn() },
  simpleEntry: { upsert: vi.fn() },
}))
vi.mock('../../shared/infrastructure/database/prisma', () => ({
  prisma: { ...db, $transaction: (fn: (tx: typeof db) => unknown) => fn(db) },
}))
vi.mock('../../shared/infrastructure/middleware/auth.middleware', () => ({
  authMiddleware: async (req: { user: unknown }) => {
    req.user = { institutionId: 'i', sub: 'teacher1', roles: ['teacher'] }
  },
}))

const config = configSchema.parse({
  name: 'B1',
  subjects: ['Inglés'],
  periods: ['Verano'],
  students: ['Ana', 'Sol'],
  scale: 5,
})
const entry = entrySchema.parse({
  day: '2026-12-28',
  subject: 0,
  period: 0,
  activity: 'Taller',
  revision: 1,
  marks: [0, null],
})
const simple = { accountType: 'personal', classroomMode: 'simple', country: 'CO' }
describe('Aula simple', () => {
  const app = Fastify()
  app.register(routes)
  afterAll(async () => {
    await app.close()
  })
  it('preserves registration defaults and gives all international classrooms the same mode', () => {
    expect(useSimpleClassroom({})).toBe(false)
    expect(useSimpleClassroom({ country: 'EC', classroomMode: 'standard' })).toBe(false)
    expect(useSimpleClassroom({ country: 'EC', classroomMode: 'simple' })).toBe(true)
    for (const country of ['CO', 'OTHER']) {
      expect(useSimpleClassroom({ country })).toBe(true)
      expect(useSimpleClassroom({ country, classroomMode: 'standard' })).toBe(true)
    }
  })
  it('keeps the school experience unless a personal account opts in', async () => {
    for (const settings of [{ accountType: 'personal' }, { classroomMode: 'simple' }, null]) {
      expect(buildAuthInstitution({ id: 'i', name: 'Test', settings })).not.toHaveProperty('simpleCountry')
      db.institution.findUnique.mockResolvedValue({ settings, isActive: true })
      expect((await app.inject('/courses')).statusCode).toBe(403)
    }
    expect(buildAuthInstitution({ id: 'i', name: 'Test', settings: simple }).simpleCountry).toBe('CO')
  })
  it('restricts reads and versioned updates to the owner in this workspace', async () => {
    db.institution.findUnique.mockResolvedValue({ settings: simple, isActive: true })
    db.simpleCourse.findMany.mockResolvedValue([])
    expect((await app.inject('/courses')).statusCode).toBe(200)
    const where = { institutionId: 'i', ownerId: 'teacher1' }
    expect(db.simpleCourse.findMany).toHaveBeenCalledWith(expect.objectContaining({ where }))
    const put = () => app.inject({ method: 'PUT', url: '/courses/c1', payload: entry })
    db.simpleCourse.updateMany.mockResolvedValue({ count: 0 })
    expect((await put()).statusCode).toBe(409)
    expect(db.simpleCourse.updateMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { ...where, id: 'c1', revision: 1 } }),
    )
    expect(db.simpleEntry.upsert).not.toHaveBeenCalled()
    db.simpleCourse.updateMany.mockResolvedValue({ count: 1 })
    db.simpleCourse.findUniqueOrThrow.mockResolvedValue({ config, revision: 2 })
    expect((await put()).json()).toEqual({ revision: 2 })
    expect(db.simpleEntry.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { marks: [0, null] } }),
    )
  })
  it('distinguishes missing grades, zero, attendance and invalid input', () => {
    checkEntry(config, entry)
    checkEntry(config, { ...entry, activity: '', marks: ['P', 'T'] })
    for (const changes of [
      { marks: [5.01, 0] },
      { marks: [-1, 0] },
      { marks: ['P', null] },
      { marks: [5] },
      { subject: 1 },
      { period: 1 },
      { activity: '' },
    ]) {
      expect(() => checkEntry(config, entrySchema.parse({ ...entry, ...changes }))).toThrow()
    }
    expect(entrySchema.safeParse({ ...entry, day: '2026-02-30' }).success).toBe(false)
  })
  it('protects records when the class grows', () => {
    checkExtension(config, { ...config, students: ['Ana', 'Sol', 'Leo'] })
    expect(() => checkExtension(config, { ...config, students: ['Sol', 'Ana'] })).toThrow()
    expect(() => checkExtension(config, { ...config, scale: 10 })).toThrow()
    expect(configSchema.safeParse({ ...config, students: ['Ana', ' ana '] }).success).toBe(false)
  })
})

vi.mock('../../shared/infrastructure/services/token.service', () => ({
  tokenService: { verifyAccess: () => ({ institutionId: 'i' }) },
}))

it('isolates school modules and keeps expired classrooms readable', async () => {
  const server = Fastify()
  server.addHook('preHandler', personalSubscriptionMiddleware)
  const url = '/api/v1/simple/courses'
  const headers = { authorization: 'Bearer test' }
  server.get('/api/v1/academic/years', async () => [])
  server.get(url, async () => [])
  server.post(url, async () => ({}))
  try {
    db.institution.findUnique.mockResolvedValue({ settings: { accountType: 'personal' } })
    expect((await server.inject({ url: '/api/v1/academic/years', headers })).statusCode).toBe(200)
    db.institution.findUnique.mockResolvedValue({
      settings: simple,
      subscription: {
        plan: 'trial',
        startsAt: new Date(0),
        expiresAt: new Date(1000),
        graceDays: 0,
        suspendedAt: null,
      },
    })
    expect((await server.inject({ url: '/api/v1/academic/years', headers })).statusCode).toBe(403)
    expect((await server.inject({ url, headers })).statusCode).toBe(200)
    expect((await server.inject({ method: 'POST', url, headers })).statusCode).toBe(
      new SubscriptionInactiveError().statusCode,
    )
  } finally {
    await server.close()
  }
})
