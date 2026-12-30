import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { env } from '../../../config/env'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { platformAuthMiddleware, requirePlatformRole } from '../../../shared/infrastructure/middleware/platform-auth.middleware'
import { sendPushToUser, type PushPayload } from '../../../shared/infrastructure/services/push.service'
import { BadRequestError, NotFoundError } from '../../../shared/domain/errors/app.errors'

const AUDIENCE_ROLES = {
  all: null,
  staff: ['admin', 'rector', 'teacher', 'inspector', 'dece'],
  teachers: ['teacher'],
  families: ['student', 'guardian'],
} as const

type PushAudience = keyof typeof AUDIENCE_ROLES

interface PushTarget {
  /** Ausente = todas las instituciones activas. */
  institutionId?: string
  audience: PushAudience
}

const targetProperties = {
  institutionId: { type: 'string', minLength: 1 },
  audience: { type: 'string', enum: Object.keys(AUDIENCE_ROLES) },
}

// Por lotes para no agotar el pool de conexiones en envíos a todas las instituciones.
const BATCH_SIZE = 20

function recipientsWhere({ institutionId, audience }: PushTarget): Prisma.UserWhereInput {
  const roles = AUDIENCE_ROLES[audience]
  return {
    isActive: true,
    institution: { isActive: true },
    ...(institutionId ? { institutionId } : {}),
    ...(roles ? { userRoles: { some: { role: { name: { in: [...roles] } } } } } : {}),
  }
}

async function assertInstitution(id?: string) {
  if (!id) return
  const found = await prisma.institution.findUnique({ where: { id }, select: { isActive: true } })
  if (!found) throw new NotFoundError('Institución no encontrada')
  if (!found.isActive) throw new BadRequestError('La institución está inactiva')
}

async function deliver(userIds: string[], payload: PushPayload) {
  let failed = 0
  for (let i = 0; i < userIds.length; i += BATCH_SIZE) {
    const results = await Promise.allSettled(
      userIds.slice(i, i + BATCH_SIZE).map((id) => sendPushToUser(id, payload)),
    )
    failed += results.filter((result) => result.status === 'rejected').length
  }
  return failed
}

/** Notificaciones directas (push + campana) desde la consola, sin crear avisos. Solo owner. */
export default async function platformPushRoutes(app: FastifyInstance) {
  const preHandler = [platformAuthMiddleware, requirePlatformRole()]

  app.get<{ Querystring: PushTarget }>(
    '/platform/push/recipients',
    {
      preHandler,
      schema: { querystring: { type: 'object', required: ['audience'], properties: targetProperties } },
    },
    async (req) => {
      await assertInstitution(req.query.institutionId)
      const where = recipientsWhere(req.query)
      const [recipients, withWebPush] = await Promise.all([
        prisma.user.count({ where }),
        prisma.user.count({ where: { ...where, pushSubscriptions: { some: {} } } }),
      ])
      return { recipients, withWebPush, webPushEnabled: !!env.VAPID_PUBLIC_KEY && !!env.VAPID_PRIVATE_KEY }
    },
  )

  app.post<{ Body: PushTarget & { title: string; body: string } }>(
    '/platform/push',
    {
      preHandler,
      schema: {
        body: {
          type: 'object',
          required: ['title', 'body', 'audience'],
          additionalProperties: false,
          properties: {
            ...targetProperties,
            title: { type: 'string', minLength: 1, maxLength: 100 },
            body: { type: 'string', minLength: 1, maxLength: 300 },
          },
        },
      },
    },
    async (req, reply) => {
      const title = req.body.title.trim()
      const body = req.body.body.trim()
      if (!title || !body) throw new BadRequestError('Título y mensaje son obligatorios')
      await assertInstitution(req.body.institutionId)
      const users = await prisma.user.findMany({ where: recipientsWhere(req.body), select: { id: true } })
      if (users.length === 0) throw new BadRequestError('No hay destinatarios para esta selección')

      // El envío sigue en segundo plano: con miles de usuarios superaría el timeout del cliente.
      void deliver(users.map((user) => user.id), { title, body, url: '/' }).then((failed) => {
        req.log.info({ recipients: users.length, failed }, 'platform push finished')
      })
      return reply.status(202).send({ recipients: users.length })
    },
  )
}
