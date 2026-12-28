import { randomUUID } from 'node:crypto'
import Fastify from 'fastify'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

const actor = vi.hoisted(() => ({ institutionId: '', sub: '', roles: ['teacher'] }))
vi.mock('../../shared/infrastructure/middleware/auth.middleware', () => ({
  authMiddleware: async (req: { user: unknown }) => {
    req.user = actor
  },
}))
vi.mock('../../shared/infrastructure/database/prisma', async () => {
  const { PrismaClient } = await import('@prisma/client')
  const url = process.env.COMMUNITY_TEST_URL || 'postgresql://localhost:55440/community_test'
  if (
    process.env.COMMUNITY_TEST_URL &&
    url !== 'postgresql://community:local-test@127.0.0.1:55440/community_test'
  )
    throw Error('Only local community_test is allowed')
  return { prisma: new PrismaClient({ datasources: { db: { url } } }) }
})
import { prisma } from '../../shared/infrastructure/database/prisma'
import routes from './community.routes'

describe.skipIf(!process.env.COMMUNITY_TEST_URL)('Auleka Community', () => {
  const app = Fastify()
  const content = {
    title: 'Ciencias',
    items: [{ text: 'Ejemplo', options: ['1', '2', '3', '4'], answer: 0, note: 'Explicación' }],
  }
  const profile = { displayName: 'Profe Sol', subject: 'Ciencias', bio: 'Hola', visible: true }
  const put = (url: string, payload: object) => app.inject({ method: 'PUT', url, payload })
  const create = () => app.inject({ method: 'POST', url: '/banks', payload: content })
  let first: string, other: string
  beforeAll(async () => {
    app.register(routes)
    const school = await prisma.institution.create({
      data: { name: 'Comunidad de prueba', code: randomUUID() },
    })
    actor.institutionId = school.id
    const role = await prisma.role.create({
      data: { institutionId: school.id, name: 'teacher', label: 'Docente' },
    })
    async function teacher() {
      return (
        await prisma.user.create({
          data: {
            institutionId: school.id,
            email: randomUUID() + '@example.test',
            passwordHash: 'unused',
            userRoles: { create: { roleId: role.id } },
          },
        })
      ).id
    }
    first = await teacher()
    other = await teacher()
    actor.sub = first
  })
  afterAll(async () => {
    await app.close()
    await prisma.$disconnect()
  })
  it('keeps drafts private, publishes snapshots and revokes public access', async () => {
    const saved = await create()
    expect(saved.statusCode, saved.body).toBe(200)
    const resource = saved.json()
    const url = '/banks/' + resource.id
    expect((await put(url, { revision: 1, share: true })).statusCode).toBe(400)
    const mine = (await app.inject('/me')).json()
    const page = '/profiles/' + mine.publicId
    expect((await app.inject(page)).statusCode).toBe(404)
    expect((await put('/profile', profile)).statusCode).toBe(200)
    expect((await app.inject(page)).json().banks).toEqual([])
    expect((await put(url, { revision: 1, share: true })).statusCode).toBe(200)
    expect(
      (await put(url, { revision: 2, content: { ...content, title: 'Borrador privado' } })).statusCode,
    ).toBe(200)
    const post = await app.inject(page)
    expect(post.json()).toEqual({
      publicId: mine.publicId,
      displayName: profile.displayName,
      subject: profile.subject,
      bio: profile.bio,
      banks: [{ id: resource.id, published: content }],
    })
    expect(
      (await app.inject('/profiles?q=Sol'))
        .json()
        .some((p: { publicId: string }) => p.publicId === mine.publicId),
    ).toBe(true)
    expect((await put(url, { revision: 1, share: true })).statusCode).toBe(409)
    actor.sub = other
    expect((await app.inject('/me')).json().banks).toEqual([])
    expect((await put(url, { revision: 3, share: false })).statusCode).toBe(409)
    const copy = await app.inject({ method: 'POST', url: '/banks', payload: post.json().banks[0].published })
    expect(copy.json().id).not.toBe(resource.id)
    expect(copy.json().publishedAt).toBeNull()
    actor.sub = first
    await put('/profile', { ...profile, visible: false })
    expect((await app.inject(page)).statusCode).toBe(404)
    await put('/profile', profile)
    expect((await app.inject(page)).json().banks).toEqual([])
    expect((await app.inject('/me')).json().banks[0].content.title).toBe('Borrador privado')
  })
  it('isolates sound settings and rejects non-teachers and malformed resources', async () => {
    actor.sub = first
    await put('/sound', { sound: false })
    expect((await app.inject('/me')).json().sound).toBe(false)
    actor.sub = other
    expect((await app.inject('/me')).json().sound).toBe(true)
    expect(
      (await app.inject({ method: 'POST', url: '/banks', payload: { ...content, students: ['x'] } }))
        .statusCode,
    ).toBe(400)
    actor.roles = ['student']
    expect((await app.inject('/me')).statusCode).toBe(403)
    expect((await create()).statusCode).toBe(403)
    actor.roles = ['teacher']
  })
})
