import { consumePlan, planUsage } from '../subscription/application/plan-usage'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { Prisma } from '@prisma/client'
import { z } from 'zod'
import { prisma } from '../../shared/infrastructure/database/prisma'
import { authMiddleware } from '../../shared/infrastructure/middleware/auth.middleware'
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/domain/errors/app.errors'

const roles = ['teacher', 'admin', 'rector']
const active = { isActive: true, userRoles: { some: { role: { name: { in: roles } } } } }
const publicFields = { publicId: true, displayName: true, subject: true, bio: true } as const
const privateFields = { ...publicFields, visible: true, sound: true } as const
const bankFields = { id: true, revision: true, content: true, publishedAt: true } as const
const published = { publishedAt: { not: null } }
const visible = { visible: true, user: active, institution: { isActive: true } }
const profile = z
  .object({
    displayName: z.string().trim().min(1).max(80),
    subject: z.string().trim().max(90),
    bio: z.string().trim().max(400),
    visible: z.boolean(),
  })
  .strict()
const line = (max: number) => z.string().trim().min(1).max(max)
const bank = z
  .object({
    title: line(90),
    items: z
      .array(
        z
          .object({
            text: line(300),
            options: z
              .array(line(150))
              .length(4)
              .refine((a) => new Set(a.map((s) => s.toLowerCase())).size === 4),
            answer: z.number().int().min(0).max(3),
            note: z.string().trim().max(300).default(''),
          })
          .strict(),
      )
      .min(1)
      .max(30),
  })
  .strict()
const revision = z.number().int().positive()
function parse<T extends z.ZodTypeAny>(schema: T, value: unknown): z.output<T> {
  const result = schema.safeParse(value)
  if (!result.success) throw new BadRequestError('Revisa los campos y sus límites.')
  return result.data
}
const owner = (req: FastifyRequest) => ({ institutionId: req.user.institutionId, userId: req.user.sub })

export default async function communityRoutes(app: FastifyInstance) {
  app.addHook('onRequest', async (_, reply) => {
    reply.header('Cache-Control', 'private, no-store')
  })

  app.get('/profiles', async (req) => {
    const { q } = parse(z.object({ q: z.string().trim().max(80).default('') }), req.query)
    const search = { contains: q, mode: 'insensitive' as const }
    return prisma.communityProfile.findMany({
      where: { ...visible, OR: [{ displayName: search }, { subject: search }] },
      select: { ...publicFields, _count: { select: { banks: { where: published } } } },
      orderBy: [{ displayName: 'asc' }, { publicId: 'asc' }],
      take: 60,
    })
  })
  app.get('/profiles/:id', async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
    const result = await prisma.communityProfile.findFirst({
      where: { ...visible, publicId: id },
      select: {
        ...publicFields,
        banks: { where: published, select: { id: true, published: true }, orderBy: { publishedAt: 'desc' } },
      },
    })
    if (!result) throw new NotFoundError('Perfil no disponible')
    return result
  })

  app.register(async (privateApi) => {
    privateApi.addHook('preHandler', authMiddleware)
    privateApi.addHook('preHandler', async (req) => {
      const { institutionId, userId } = owner(req)
      if (
        !req.user.roles.some((role) => roles.includes(role)) ||
        !(await prisma.user.findFirst({
          where: { ...active, id: userId, institutionId, institution: { isActive: true } },
          select: { id: true },
        }))
      )
        throw new ForbiddenError()
    })
    privateApi.get('/me', async (req) => {
      const account = await prisma.communityProfile.findUnique({
        where: { institutionId_userId: owner(req) },
        select: { ...privateFields, banks: { select: bankFields, orderBy: { id: 'asc' } } },
      })
      const usage = await planUsage(prisma, req.user.institutionId)
      return {
        ...(account ?? { publicId: null, displayName: '', subject: '', bio: '', visible: false, sound: true, banks: [] }),
        quota: usage && { ...usage.play, limit: usage.playBanksPerMonth },
      }
    })
    privateApi.put('/profile', async (req) => {
      const data = parse(profile, req.body)
      const who = owner(req)
      return prisma.$transaction(async (tx) => {
        const result = await tx.communityProfile.upsert({
          where: { institutionId_userId: who },
          create: { ...who, ...data },
          update: data,
          select: privateFields,
        })
        if (!data.visible)
          await tx.playBank.updateMany({
            where: { ...who, ...published },
            data: { published: Prisma.DbNull, publishedAt: null, revision: { increment: 1 } },
          })
        return result
      })
    })
    privateApi.put('/sound', async (req) => {
      const data = parse(z.object({ sound: z.boolean() }).strict(), req.body)
      const who = owner(req)
      return prisma.communityProfile.upsert({
        where: { institutionId_userId: who },
        create: { ...who, ...data },
        update: data,
        select: { sound: true },
      })
    })
    privateApi.post('/banks', async (req) => {
      const content = parse(bank, req.body)
      const who = owner(req)
      return prisma.$transaction(async tx => {
        const usage = await consumePlan(tx, who.institutionId, { kind: 'bank' })
        const created = await tx.playBank.create({
          data: { content, author: { connectOrCreate: { where: { institutionId_userId: who }, create: who } } },
          select: bankFields,
        })
        return { ...created, quota: usage && { ...usage.play, limit: usage.playBanksPerMonth } }
      })
    })
    privateApi.put('/banks/:id', async (req) => {
      const { id } = parse(z.object({ id: z.string().uuid() }), req.params)
      const change = parse(
        z.union([
          z.object({ revision, content: bank }).strict(),
          z.object({ revision, share: z.boolean() }).strict(),
        ]),
        req.body,
      )
      const who = owner(req)
      return prisma.$transaction(async (tx) => {
        if ('share' in change && change.share) {
          // Serializa la publicación con el cambio a perfil privado.
          const locked = await tx.communityProfile.updateMany({
            where: { ...who, visible: true },
            data: { visible: true },
          })
          if (!locked.count) throw new BadRequestError('Activa tu perfil público antes de compartir.')
        }
        const where = { id, ...who, revision: change.revision }
        const previous = await tx.playBank.findFirst({ where, select: { content: true } })
        if (!previous) throw new ConflictError('Actualiza tu biblioteca antes de continuar.')
        const data =
          'content' in change
            ? { content: change.content }
            : change.share
              ? { published: parse(bank, previous.content), publishedAt: new Date() }
              : { published: Prisma.DbNull, publishedAt: null }
        const result = await tx.playBank.updateMany({ where, data: { ...data, revision: { increment: 1 } } })
        if (!result.count) throw new ConflictError('El banco cambió. Actualiza tu biblioteca.')
        return tx.playBank.findUniqueOrThrow({ where: { id }, select: bankFields })
      })
    })
  })
}
