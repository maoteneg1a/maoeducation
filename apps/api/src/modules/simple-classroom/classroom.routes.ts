import type { FastifyInstance, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { prisma } from '../../shared/infrastructure/database/prisma'
import { authMiddleware } from '../../shared/infrastructure/middleware/auth.middleware'
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/domain/errors/app.errors'
import { checkEntry, checkExtension, configSchema, entrySchema, isSimple, updateSchema } from './classroom'

const owner = (req: FastifyRequest) => ({ institutionId: req.user.institutionId, ownerId: req.user.sub })
const fields = { id: true, config: true, revision: true } as const
function parse<T extends z.ZodTypeAny>(schema: T, body: unknown): z.output<T> {
  const result = schema.safeParse(body)
  if (!result.success)
    throw new BadRequestError(
      result.error.issues[0].code === 'custom'
        ? result.error.issues[0].message
        : 'Revisa los datos del curso. Usa nombres de hasta 120 caracteres.',
    )
  return result.data
}

export default async function classroomRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authMiddleware)
  app.addHook('preHandler', async (req, reply) => {
    reply.header('Cache-Control', 'private, no-store')
    const institution = await prisma.institution.findUnique({
      where: { id: req.user.institutionId },
      select: { isActive: true, settings: true },
    })
    if (
      !institution?.isActive ||
      !isSimple(institution.settings) ||
      !req.user.roles.some((role) => ['admin', 'teacher'].includes(role))
    )
      throw new ForbiddenError()
  })

  app.get('/courses', async (req) =>
    prisma.simpleCourse.findMany({
      where: owner(req),
      select: fields,
      orderBy: { createdAt: 'desc' },
    }),
  )
  app.post('/courses', async (req) =>
    prisma.simpleCourse.create({
      data: { ...owner(req), config: parse(configSchema, req.body) },
      select: fields,
    }),
  )
  app.get<{ Params: { id: string } }>('/courses/:id', async (req) => {
    const course = await prisma.simpleCourse.findFirst({
      where: { ...owner(req), id: req.params.id },
      select: { ...fields, entries: { orderBy: [{ day: 'desc' }, { activity: 'asc' }] } },
    })
    if (!course) throw new NotFoundError('Curso no encontrado')
    return course
  })
  app.put<{ Params: { id: string } }>('/courses/:id', async (req) => {
    const input = parse(z.union([updateSchema, entrySchema]), req.body)
    const courseId = req.params.id
    return prisma.$transaction(async (tx) => {
      const changed = await tx.simpleCourse.updateMany({
        where: { ...owner(req), id: courseId, revision: input.revision },
        data: { revision: { increment: 1 } },
      })
      if (!changed.count) throw new ConflictError('El curso cambió. Actualiza la página antes de continuar.')
      const course = await tx.simpleCourse.findUniqueOrThrow({ where: { id: courseId }, select: fields })
      const config = configSchema.parse(course.config)
      if ('config' in input) {
        if (await tx.simpleEntry.count({ where: { courseId } })) checkExtension(config, input.config)
        await tx.simpleCourse.update({ where: { id: courseId }, data: { config: input.config } })
      } else {
        checkEntry(config, input)
        const { period, subject, day, activity, marks } = input
        const key = { courseId, period, subject, day, activity }
        await tx.simpleEntry.upsert({
          where: { courseId_period_subject_day_activity: key },
          create: { ...key, marks },
          update: { marks },
        })
      }
      return { revision: course.revision }
    })
  })
}
