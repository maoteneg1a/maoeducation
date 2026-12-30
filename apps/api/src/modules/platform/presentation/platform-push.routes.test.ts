import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  role: 'owner',
  db: { user: { findMany: vi.fn(), count: vi.fn() }, institution: { findUnique: vi.fn() } },
  send: vi.fn(),
}))
vi.mock('../../../config/env', () => ({ env: { VAPID_PUBLIC_KEY: 'pub', VAPID_PRIVATE_KEY: 'priv' } }))
vi.mock('../../../shared/infrastructure/database/prisma', () => ({ prisma: mocks.db }))
vi.mock('../../../shared/infrastructure/services/push.service', () => ({ sendPushToUser: mocks.send }))
vi.mock('../../../shared/infrastructure/services/token.service', () => ({
  tokenService: { verifyPlatformAccess: () => ({ sub: 'root', role: mocks.role }) },
}))

import routes from './platform-push.routes'

const headers = { authorization: 'Bearer token' }
const payload = { title: ' ¡Feliz Año Nuevo! ', body: 'Saludos', audience: 'all' }

describe('notificaciones directas de plataforma', () => {
  let app: ReturnType<typeof Fastify>

  beforeEach(async () => {
    vi.resetAllMocks()
    mocks.role = 'owner'
    mocks.db.user.findMany.mockResolvedValue([{ id: 'a' }, { id: 'b' }])
    mocks.db.institution.findUnique.mockResolvedValue({ isActive: true })
    app = Fastify()
    await app.register(routes)
  })
  afterEach(async () => { await app.close() })

  const post = (body: object) => app.inject({ method: 'POST', url: '/platform/push', headers, payload: body })

  it('envía a todos los usuarios activos y continúa si un envío falla', async () => {
    mocks.db.user.findMany.mockResolvedValue(Array.from({ length: 45 }, (_, i) => ({ id: `u${i}` })))
    mocks.send.mockRejectedValueOnce(new Error('fallo'))
    const response = await post(payload)
    expect(response.statusCode).toBe(202)
    expect(response.json()).toEqual({ recipients: 45 })
    await vi.waitFor(() => expect(mocks.send).toHaveBeenCalledTimes(45))
    expect(mocks.send).toHaveBeenLastCalledWith('u44', { title: '¡Feliz Año Nuevo!', body: 'Saludos', url: '/' })
    expect(mocks.db.user.findMany.mock.calls[0][0].where).toEqual({ isActive: true, institution: { isActive: true } })
  })

  it('limita el envío a la institución y audiencia elegidas', async () => {
    await post({ ...payload, institutionId: 'school', audience: 'families' })
    expect(mocks.db.user.findMany.mock.calls[0][0].where).toMatchObject({
      institutionId: 'school',
      userRoles: { some: { role: { name: { in: ['student', 'guardian'] } } } },
    })
  })

  it.each(['support', 'billing'])('rechaza al rol %s', async (role) => {
    mocks.role = role
    expect((await post(payload)).statusCode).toBe(403)
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('rechaza mensajes vacíos, audiencias desconocidas e instituciones inexistentes', async () => {
    expect((await post({ ...payload, title: '   ' })).statusCode).toBe(400)
    expect((await post({ ...payload, audience: 'otros' })).statusCode).toBe(400)
    expect((await post({ ...payload, institutionId: '' })).statusCode).toBe(400)
    mocks.db.institution.findUnique.mockResolvedValue(null)
    expect((await post({ ...payload, institutionId: 'x' })).statusCode).toBe(404)
    expect(mocks.send).not.toHaveBeenCalled()
  })

  it('informa el alcance antes de enviar', async () => {
    mocks.db.user.count.mockResolvedValueOnce(120).mockResolvedValueOnce(35)
    const response = await app.inject({ method: 'GET', url: '/platform/push/recipients?audience=teachers', headers })
    expect(response.json()).toEqual({ recipients: 120, withWebPush: 35, webPushEnabled: true })
    expect(mocks.send).not.toHaveBeenCalled()
  })
})
