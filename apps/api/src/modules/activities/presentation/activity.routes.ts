import { createOwnInsumos, type CreateOwnInsumosInput } from '../application/services/create-own-insumos.service'
import { actorOf } from '../../../shared/infrastructure/services/actor'
import { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { audit } from '../../../shared/infrastructure/services/audit.service'
import { PrismaActivityRepository } from '../infrastructure/repositories/prisma-activity.repository'
import { authMiddleware } from '../../../shared/infrastructure/middleware/auth.middleware'
import { requirePermission } from '../../../shared/infrastructure/middleware/rbac.middleware'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { BadRequestError } from '../../../shared/domain/errors/app.errors'
import {
  assertCourseAssignmentAccess,
  assertParallelInScope,
  isPrivilegedStaff,
  resolveViewableStudentId,
} from '../../../shared/infrastructure/services/teacher-scope.service'
import {
  assertActivityAccess,
  assertActivitiesWritable,
  assertInsumoAccess,
  assertParallelInsumoAdmin,
} from './activity-access'
import type {
  CreateActivityTypeDto,
  UpdateActivityTypeDto,
  CreateInsumoDto,
  UpdateInsumoDto,
  CreateActivityDto,
  UpdateActivityDto,
  BulkGradeDto,
  BulkManualInsumoAverageDto,
  ListActivitiesQueryDto,
} from '../application/dtos/activity.dto'

const repo = new PrismaActivityRepository()

export default async function activityRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authMiddleware)

  // ─── Activity Types ────────────────────────────────────────────────────────

  app.get(
    '/activity-types',
    { preHandler: [requirePermission('activities', 'read')] },
    async (req, reply) => {
      const types = await repo.listTypes(req.user.institutionId)
      return reply.send(types)
    },
  )

  app.post<{ Body: CreateActivityTypeDto }>(
    '/activity-types',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      const type = await repo.createType(req.user.institutionId, req.body)
      return reply.status(201).send(type)
    },
  )

  app.put<{ Params: { id: string }; Body: UpdateActivityTypeDto }>(
    '/activity-types/:id',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      const type = await repo.updateType(req.params.id, req.user.institutionId, req.body)
      return reply.send(type)
    },
  )

  app.patch<{ Params: { id: string } }>(
    '/activity-types/:id/toggle',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      const type = await repo.toggleType(req.params.id, req.user.institutionId)
      return reply.send(type)
    },
  )

  // ─── Insumos ───────────────────────────────────────────────────────────────

  app.get<{ Querystring: { courseAssignmentId: string; periodId: string } }>(
    '/insumos',
    { preHandler: [requirePermission('insumos', 'read', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.query.courseAssignmentId, 'read')
      const insumos = await repo.listInsumos(
        req.user.institutionId,
        req.query.courseAssignmentId,
        req.query.periodId,
      )
      return reply.send(insumos)
    },
  )

  app.post<{ Body: CreateOwnInsumosInput }>('/insumos/my-assignments', {
    preHandler: [requirePermission('insumos', 'write', 'own')],
    schema: { body: { type: 'object', additionalProperties: false, required: ['periodId', 'courseAssignmentIds', 'names'], properties: {
      periodId: { type: 'string', minLength: 1, maxLength: 128 },
      courseAssignmentIds: { type: 'array', minItems: 1, maxItems: 200, uniqueItems: true, items: { type: 'string', minLength: 1, maxLength: 128 } },
      names: { type: 'array', minItems: 1, maxItems: 30, items: { type: 'string', minLength: 1, maxLength: 100 } },
    } } },
  }, async (req, reply) => reply.send(await createOwnInsumos(req.user.institutionId, actorOf(req.user), req.body)))

  app.post<{ Body: CreateInsumoDto }>(
    '/insumos',
    { preHandler: [requirePermission('insumos', 'write', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.body.courseAssignmentId, 'write')
      const insumo = await repo.createInsumo(req.user.institutionId, req.body, req.user.sub)
      return reply.status(201).send(insumo)
    },
  )

  app.put<{ Params: { id: string }; Body: UpdateInsumoDto }>(
    '/insumos/:id',
    { preHandler: [requirePermission('insumos', 'write', 'own')] },
    async (req, reply) => {
      await assertInsumoAccess(req, req.params.id, 'write')
      const insumo = await repo.updateInsumo(req.params.id, req.user.institutionId, req.body)
      return reply.send(insumo)
    },
  )

  app.delete<{ Params: { id: string } }>(
    '/insumos/:id',
    { preHandler: [requirePermission('insumos', 'write', 'own')] },
    async (req, reply) => {
      await assertInsumoAccess(req, req.params.id, 'write')
      await repo.deleteInsumo(req.params.id, req.user.institutionId)
      return reply.status(204).send()
    },
  )

  // POST /insumos/parallel-setup — apply same insumo template to all subjects in a parallel
  app.post<{
    Body: {
      parallelId: string
      academicYearId: string
      periodId: string
      insumos: Array<{ name: string; weight?: number; sortOrder: number }>
    }
  }>(
    '/insumos/parallel-setup',
    { preHandler: [requirePermission('insumos', 'write', 'own')] },
    async (req, reply) => {
      const { parallelId, academicYearId, periodId, insumos: template } = req.body
      const { institutionId, sub: userId } = req.user
      await assertParallelInsumoAdmin(req, parallelId)

      const assignments = await prisma.courseAssignment.findMany({
        where: { institutionId, parallelId, academicYearId },
        select: { id: true },
      })
      if (assignments.length === 0) return reply.status(404).send({ message: 'No se encontraron asignaciones para este paralelo' })

      const period = await prisma.academicPeriod.findFirst({ where: { id: periodId, academicYear: { institutionId } } })
      if (!period) return reply.status(404).send({ message: 'Período no encontrado' })

      // Parametrización GENERAL (base): agrega/actualiza los insumos de la plantilla
      // en todas las materias del paralelo, SIN borrar los insumos propios que cada
      // profesor haya configurado en su materia (aditivo, no destructivo).
      const existingAll = await prisma.insumo.findMany({
        where: { institutionId, courseAssignmentId: { in: assignments.map((a) => a.id) }, academicPeriodId: periodId },
        select: { id: true, name: true, courseAssignmentId: true },
      })
      const operations: Prisma.PrismaPromise<unknown>[] = []
      for (const assignment of assignments) {
        const existing = existingAll.filter((e) => e.courseAssignmentId === assignment.id)
        for (const tpl of template) {
          const match = existing.find((e) => e.name === tpl.name)
          operations.push(
            match
              ? prisma.insumo.update({
                  where: { id: match.id },
                  data: { weight: tpl.weight ?? null, sortOrder: tpl.sortOrder },
                })
              : prisma.insumo.create({
                  data: {
                    institutionId,
                    courseAssignmentId: assignment.id,
                    academicPeriodId: periodId,
                    name: tpl.name,
                    weight: tpl.weight ?? null,
                    sortOrder: tpl.sortOrder,
                    createdBy: userId,
                  },
                }),
          )
        }
      }
      // Todo o nada: una sola transacción para todas las materias del paralelo.
      await prisma.$transaction(operations)

      return reply.status(200).send({ message: 'Insumos aplicados correctamente', assignments: assignments.length })
    },
  )

  // GET /insumos/parallel-template?parallelId=X&academicYearId=Y&periodId=Z
  app.get<{ Querystring: { parallelId: string; academicYearId: string; periodId: string } }>(
    '/insumos/parallel-template',
    { preHandler: [requirePermission('insumos', 'read', 'own')] },
    async (req, reply) => {
      const { parallelId, academicYearId, periodId } = req.query
      const { institutionId } = req.user
      await assertParallelInScope(req, parallelId)

      // Todas las materias del paralelo (no solo la primera): así la plantilla
      // refleja los insumos ya creados aunque se hayan agregado materias nuevas.
      const assignments = await prisma.courseAssignment.findMany({
        where: { institutionId, parallelId, academicYearId },
        select: { id: true },
      })
      if (assignments.length === 0) return reply.send([])

      const insumos = await prisma.insumo.findMany({
        where: {
          institutionId,
          courseAssignmentId: { in: assignments.map((a) => a.id) },
          academicPeriodId: periodId,
        },
        orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
        select: { name: true, weight: true, sortOrder: true },
      })

      // Unión por nombre (un insumo puede existir en varias materias del paralelo).
      const byName = new Map<string, { name: string; weight: number | null; sortOrder: number }>()
      for (const ins of insumos) {
        if (!byName.has(ins.name)) {
          byName.set(ins.name, {
            name: ins.name,
            weight: ins.weight != null ? Number(ins.weight) : null,
            sortOrder: ins.sortOrder,
          })
        }
      }
      const template = [...byName.values()].sort(
        (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name),
      )
      return reply.send(template)
    },
  )

  // ─── Activities ────────────────────────────────────────────────────────────

  app.post<{ Body: { courseAssignmentId: string; periodId: string } }>(
    '/activities/period-project',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.body.courseAssignmentId, 'write')
      return reply.send(await repo.ensurePeriodProject(req.user.institutionId, req.body.courseAssignmentId, req.body.periodId, req.user.sub))
    },
  )

  app.post<{ Body: { courseAssignmentId: string; periodId: string; name: string } }>(
    '/activities/period-project/components',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.body.courseAssignmentId, 'write')
      return reply.status(201).send(await repo.addPeriodProjectComponent(req.user.institutionId, req.body.courseAssignmentId, req.body.periodId, req.user.sub, req.body.name))
    },
  )

  app.get<{ Params: { id: string } }>('/activities/:id/project-sharing', { preHandler: [requirePermission('activities', 'read', 'own')] }, async (req, reply) => {
    await assertActivityAccess(req, req.params.id, 'read')
    return reply.send(await repo.getProjectSharing(req.user.institutionId, req.params.id, req.user.sub))
  })

  app.put<{ Params: { id: string }; Body: { courseAssignmentIds: string[] } }>('/activities/:id/project-sharing', { preHandler: [requirePermission('activities', 'write', 'own')] }, async (req, reply) => {
    await assertActivityAccess(req, req.params.id, 'write')
    return reply.send(await repo.updateProjectSharing(req.user.institutionId, req.params.id, req.user.sub, req.body.courseAssignmentIds))
  })

  app.get<{ Querystring: ListActivitiesQueryDto }>(
    '/activities',
    { preHandler: [requirePermission('activities', 'read', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.query.courseAssignmentId, 'read')
      const activities = await repo.list(req.user.institutionId, req.query)
      return reply.send(activities)
    },
  )

  app.post<{ Body: CreateActivityDto }>(
    '/activities',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.body.courseAssignmentId, 'write')
      const activity = await repo.create(req.user.institutionId, req.body, req.user.sub)
      return reply.status(201).send(activity)
    },
  )

  app.get<{ Params: { id: string } }>(
    '/activities/:id',
    { preHandler: [requirePermission('activities', 'read', 'own')] },
    async (req, reply) => {
      await assertActivityAccess(req, req.params.id, 'read')
      const activity = await repo.getById(req.params.id, req.user.institutionId)
      return reply.send(activity)
    },
  )

  app.put<{ Params: { id: string }; Body: UpdateActivityDto }>(
    '/activities/:id',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      await assertActivityAccess(req, req.params.id, 'write')
      const activity = await repo.update(req.params.id, req.user.institutionId, req.body)
      return reply.send(activity)
    },
  )

  app.patch<{ Params: { id: string }; Body: { isPublished?: boolean } | undefined }>(
    '/activities/:id/publish',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      await assertActivityAccess(req, req.params.id, 'write')
      const activity = await repo.publish(req.params.id, req.user.institutionId, req.body?.isPublished ?? true)
      return reply.send(activity)
    },
  )

  app.patch<{ Params: { id: string }; Body: { insumoId: string } }>(
    '/activities/:id/insumo',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      const { courseAssignmentId } = await assertActivityAccess(req, req.params.id, 'write')
      if (req.body.insumoId) {
        const insumo = await assertInsumoAccess(req, req.body.insumoId, 'write')
        if (insumo.courseAssignmentId !== courseAssignmentId) {
          throw new BadRequestError('El insumo pertenece a otra asignatura')
        }
      }
      const activity = await repo.assignInsumo(
        req.params.id,
        req.user.institutionId,
        req.body.insumoId,
      )
      return reply.send(activity)
    },
  )

  app.delete<{ Params: { id: string } }>(
    '/activities/:id',
    { preHandler: [requirePermission('activities', 'write', 'own')] },
    async (req, reply) => {
      await assertActivityAccess(req, req.params.id, 'write')
      await repo.delete(req.params.id, req.user.institutionId)
      return reply.status(204).send()
    },
  )

  // ─── Grades ────────────────────────────────────────────────────────────────

  app.get<{ Querystring: { periodId: string } }>(
    '/grades/completion',
    { preHandler: [requirePermission('grades', 'read', 'own')] },
    async (req) => {
      const { institutionId, sub, roles } = req.user
      const privileged = isPrivilegedStaff(roles)
      const assignments = await prisma.courseAssignment.findMany({
        where: {
          institutionId,
          isActive: true,
          academicYear: { academicPeriods: { some: { id: req.query.periodId } } },
          ...(!privileged && { OR: [{ teacherId: sub }, { parallel: { tutorId: sub } }] }),
        },
        select: {
          id: true,
          parallelId: true,
          academicYearId: true,
          subject: { select: { name: true } },
          teacher: { select: { profile: { select: { firstName: true, lastName: true } } } },
          activities: {
            where: { academicPeriodId: req.query.periodId, activityDate: { lte: new Date() } },
            select: { _count: { select: { grades: { where: { OR: [{ score: { not: null } }, { isExcused: true }, { status: 'no_realizado' }] } } } } },
          },
        },
      })
      const enrollmentCounts = await prisma.studentEnrollment.groupBy({
        by: ['parallelId', 'academicYearId'],
        where: {
          institutionId,
          status: 'active',
          parallelId: { in: [...new Set(assignments.map((assignment) => assignment.parallelId))] },
        },
        _count: { _all: true },
      })
      const enrolled = new Map(enrollmentCounts.map((row) => [`${row.parallelId}:${row.academicYearId}`, row._count._all]))
      return assignments.map((assignment) => {
        const students = enrolled.get(`${assignment.parallelId}:${assignment.academicYearId}`) ?? 0
        const expected = assignment.activities.length * students
        const graded = assignment.activities.reduce((sum, activity) => sum + activity._count.grades, 0)
        const missing = Math.max(0, expected - graded)
        return {
          courseAssignmentId: assignment.id,
          subject: assignment.subject.name,
          teacher: `${assignment.teacher.profile?.firstName ?? ''} ${assignment.teacher.profile?.lastName ?? ''}`.trim(),
          activities: assignment.activities.length,
          graded,
          expected,
          missing,
          status: assignment.activities.length === 0 ? 'no_activities' : graded === 0 ? 'no_grades' : missing > 0 ? 'incomplete' : 'complete',
        }
      })
    },
  )

  app.get<{ Querystring: { activityId: string } }>(
    '/grades',
    { preHandler: [requirePermission('grades', 'read', 'own')] },
    async (req, reply) => {
      await assertActivityAccess(req, req.query.activityId, 'read')
      const grades = await repo.getByActivity(req.query.activityId, req.user.institutionId)
      return reply.send(grades)
    },
  )

  app.put<{ Body: BulkGradeDto }>(
    '/grades/bulk',
    { preHandler: [requirePermission('grades', 'write', 'own')] },
    async (req, reply) => {
      if (!Array.isArray(req.body?.grades)) throw new BadRequestError('grades requerido')
      await assertActivitiesWritable(req, req.body.grades.map((g) => g.activityId))
      const previous = await prisma.grade.findMany({
        where: {
          institutionId: req.user.institutionId,
          activityId: { in: [...new Set(req.body.grades.map((g) => g.activityId))] },
          studentId: { in: [...new Set(req.body.grades.map((g) => g.studentId))] },
        },
        select: { activityId: true, studentId: true, score: true, status: true, reinforcementScore: true },
      })
      const grades = await repo.bulkUpsert(req.user.institutionId, req.body, req.user.sub)
      // Auditoría: solo las notas que realmente cambiaron (valor anterior → nuevo).
      const before = new Map(previous.map((g) => [`${g.activityId}:${g.studentId}`, g]))
      const changes = grades
        .map((g) => {
          const old = before.get(`${g.activityId}:${g.studentId}`)
          const from = old?.score == null ? null : Number(old.score)
          const to = g.score == null ? null : Number(g.score)
          const previousImprovement = old?.reinforcementScore == null ? null : Number(old.reinforcementScore)
          const currentImprovement = g.reinforcementScore == null ? null : Number(g.reinforcementScore)
          const improvementChanged = previousImprovement !== currentImprovement
          return from === to && old?.status === g.status && !improvementChanged
            ? null
            : {
                activityId: g.activityId, studentId: g.studentId, from, to, status: g.status,
                ...(improvementChanged && { improvementFrom: previousImprovement, improvementTo: currentImprovement }),
              }
        })
        .filter((c): c is NonNullable<typeof c> => c !== null)
      if (changes.length > 0) {
        await audit(req, {
          action: 'grades.bulk_update',
          resourceType: 'grade',
          resourceId: changes.length === 1 ? changes[0].activityId : null,
          newValue: { count: changes.length, changes: changes.slice(0, 200) },
        })
      }
      return reply.send(grades)
    },
  )

  app.put<{ Body: BulkManualInsumoAverageDto }>(
    '/grades/manual-insumo-averages/bulk',
    { preHandler: [requirePermission('grades', 'write', 'own')] },
    async (req, reply) => {
      const result = await repo.bulkUpsertManualInsumoAverages(
        req.user.institutionId,
        req.body,
        req.user.sub,
        req.user.roles,
      )
      return reply.send(result)
    },
  )

  app.get<{
    Params: { studentId: string }
    Querystring: { courseAssignmentId?: string; periodId?: string }
  }>(
    '/grades/student/:studentId',
    { preHandler: [requirePermission('grades', 'read', 'own')] },
    async (req, reply) => {
      const studentId = await resolveViewableStudentId(req, req.params.studentId)
      const grades = await repo.getStudentGrades(
        studentId,
        req.user.institutionId,
        req.query.courseAssignmentId,
        req.query.periodId,
      )
      return reply.send(grades)
    },
  )

  app.get<{ Querystring: { courseAssignmentId: string; periodId: string } }>(
    '/grades/summary',
    { preHandler: [requirePermission('grades', 'read', 'own')] },
    async (req, reply) => {
      await assertCourseAssignmentAccess(req, req.query.courseAssignmentId, 'read')
      const summary = await repo.getGradesSummary(
        req.user.institutionId,
        req.query.courseAssignmentId,
        req.query.periodId,
      )
      return reply.send(summary)
    },
  )
}
