import type { FastifyInstance } from 'fastify'
import type { Prisma } from '@prisma/client'
import { authMiddleware } from '../../../shared/infrastructure/middleware/auth.middleware'
import { requirePermission } from '../../../shared/infrastructure/middleware/rbac.middleware'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { BadRequestError, NotFoundError } from '../../../shared/domain/errors/app.errors'
import { buildResourceDocumentPdf } from '../../ai-assistant/application/services/resource-document-pdf.service'
import { generatePedagogicalArtifact } from '../application/openai-pedagogy.service'
import { resolveWorkload } from '../../../shared/domain/workload-resolution'

interface ClassBody { planningWeekId?: string; grade: string; subject: string; topic: string; durationMinutes: number; availableMaterials: string; ownContext?: string; customSaberes?: string; request?: string }
interface SessionsBody extends ClassBody { sessionsCount: number }
interface MaterialBody { request: string; type?: string }

export default async function teacherLibraryRoutes(app: FastifyInstance) {
  app.addHook('preHandler', authMiddleware)

  app.get('/teacher-library/contexts', { preHandler: [requirePermission('planning', 'read', 'own')] }, async (req) => {
    const [weeks, workloadEntries] = await Promise.all([prisma.planningWeek.findMany({
      where: { institutionId: req.user.institutionId, situation: { plan: { courseAssignment: { teacherId: req.user.sub } } } },
      orderBy: [{ updatedAt: 'desc' }], take: 100,
      include: { situation: { include: { plan: { include: { courseAssignment: { include: { subject: true, parallel: { include: { level: true } } } } } } } } },
    }), prisma.curricularWorkload.findMany()])
    return weeks.map((week) => {
      const assignment = week.situation.plan.courseAssignment
      const resolved = resolveWorkload(workloadEntries, assignment.parallel.level.code, assignment.subject.workloadCode, assignment.parallel.educationOffer, assignment.weeklyPeriodsOverride)
      return {
        id: week.id, weekNumber: week.weekNumber, name: week.name,
        situationId: week.situation.id,
        situation: week.situation.title,
        subject: assignment.subject.name,
        grade: `${assignment.parallel.level.name} ${assignment.parallel.name}`,
        weeklyPeriods: Number((week.situation.plan.data as { weeklyPeriods?: number } | null)?.weeklyPeriods) || resolved.weeklyPeriods || 1,
      }
    })
  })

  app.get('/teacher-library', { preHandler: [requirePermission('planning', 'read', 'own')] }, async (req) => {
    return prisma.teacherLibraryItem.findMany({ where: { institutionId: req.user.institutionId, userId: req.user.sub }, orderBy: { updatedAt: 'desc' } })
  })

  app.post<{ Body: ClassBody }>('/teacher-library/classes/generate', { preHandler: [requirePermission('planning', 'write', 'own')] }, async (req, reply) => {
    const b = req.body
    if (!b.grade?.trim() || !b.subject?.trim() || !b.topic?.trim()) throw new BadRequestError('Indica grado, materia y tema')
    const idempotencyKey = headerKey(req.headers['idempotency-key'])
    if (!idempotencyKey) throw new BadRequestError('Falta la clave de idempotencia')
    const previous = await prisma.teacherLibraryItem.findUnique({ where: { idempotencyKey } })
    if (previous) {
      if (previous.institutionId !== req.user.institutionId || previous.userId !== req.user.sub) throw new BadRequestError('Clave de idempotencia inválida')
      return reply.send(previous)
    }
    validateClassBody(b)
    let week: unknown = null
    if (b.planningWeekId) {
      week = await prisma.planningWeek.findFirst({
        where: { id: b.planningWeekId, institutionId: req.user.institutionId, situation: { plan: { courseAssignment: { teacherId: req.user.sub } } } },
        select: { name: true, competenciasEspecificas: true, indicadoresEvaluacion: true, momentos: true, skillIds: true, saberIds: true, competencyIds: true, competencySaberIds: true },
      })
      if (!week) throw new NotFoundError('Planificación no encontrada')
    }
    const generated = await generatePedagogicalArtifact<ClassResult>({
      institutionId: req.user.institutionId, userId: req.user.sub, feature: 'class',
      input: { ...b, planningWeek: week }, schema: classSchema,
      instructions: CLASS_INSTRUCTIONS,
    })
    const content = formatClass(generated)
    const item = await prisma.teacherLibraryItem.create({ data: {
      institutionId: req.user.institutionId, userId: req.user.sub, planningWeekId: b.planningWeekId,
      idempotencyKey,
      kind: 'class', title: generated.title, content,
      metadata: { grade: b.grade, subject: b.subject, topic: b.topic, durationMinutes: b.durationMinutes, structured: generated } as unknown as Prisma.InputJsonValue,
    } })
    return reply.status(201).send(item)
  })

  app.post<{ Body: SessionsBody }>('/teacher-library/classes/generate-sessions', { preHandler: [requirePermission('planning', 'write', 'own')] }, async (req, reply) => {
    const b = req.body
    if (!b.planningWeekId) throw new BadRequestError('Selecciona una semana de la planificación')
    if (!Number.isInteger(b.sessionsCount) || b.sessionsCount < 1 || b.sessionsCount > 20) throw new BadRequestError('El número de sesiones debe estar entre 1 y 20')
    validateClassBody(b)
    const idempotencyKey = headerKey(req.headers['idempotency-key'])
    if (!idempotencyKey) throw new BadRequestError('Falta la clave de idempotencia')
    const previous = await prisma.teacherLibraryItem.findUnique({ where: { idempotencyKey } })
    if (previous) return reply.send([previous])
    const week = await prisma.planningWeek.findFirst({
      where: { id: b.planningWeekId, institutionId: req.user.institutionId, situation: { plan: { courseAssignment: { teacherId: req.user.sub } } } },
      select: { weekNumber: true, name: true, competenciasEspecificas: true, indicadoresEvaluacion: true, momentos: true, competencyIds: true, competencySaberIds: true },
    })
    if (!week) throw new NotFoundError('Planificación no encontrada')
    const generated = await generatePedagogicalArtifact<{ sessions: ClassResult[] }>({
      institutionId: req.user.institutionId, userId: req.user.sub, feature: 'class',
      input: { ...b, planningWeek: week },
      schema: { type: 'object', additionalProperties: false, required: ['sessions'], properties: { sessions: { type: 'array', minItems: b.sessionsCount, maxItems: b.sessionsCount, items: classSchema } } },
      instructions: `${CLASS_INSTRUCTIONS}\nGenera EXACTAMENTE ${b.sessionsCount} sesiones consecutivas y diferentes para cubrir esta semana. Cada sesión debe avanzar respecto de la anterior, ser aplicable por separado y respetar ${b.durationMinutes} minutos. No repitas actividades entre sesiones.`,
    })
    if (generated.sessions.length !== b.sessionsCount) throw new BadRequestError(`La IA no devolvió las ${b.sessionsCount} sesiones completas; inténtalo nuevamente`)
    const created = await prisma.$transaction(generated.sessions.map((session, index) => prisma.teacherLibraryItem.create({ data: {
      institutionId: req.user.institutionId, userId: req.user.sub, planningWeekId: b.planningWeekId,
      idempotencyKey: index === 0 ? idempotencyKey : `${idempotencyKey}:${index + 1}`,
      kind: 'class', title: `Sesión ${index + 1} · ${session.title}`, content: formatClass(session),
      metadata: { grade: b.grade, subject: b.subject, topic: b.topic, durationMinutes: b.durationMinutes, sessionNumber: index + 1, sessionsCount: b.sessionsCount, structured: session } as unknown as Prisma.InputJsonValue,
    } })))
    return reply.status(201).send(created)
  })

  app.post<{ Params: { id: string }; Body: MaterialBody }>('/teacher-library/:id/materials/generate', { preHandler: [requirePermission('planning', 'write', 'own')] }, async (req, reply) => {
    const parent = await prisma.teacherLibraryItem.findFirst({ where: { id: req.params.id, institutionId: req.user.institutionId, userId: req.user.sub, kind: 'class' } })
    if (!parent) throw new NotFoundError('Clase no encontrada')
    if (!req.body.request?.trim()) throw new BadRequestError('Describe el material que necesitas')
    if (req.body.request.length > 1200) throw new BadRequestError('La solicitud es demasiado extensa')
    const idempotencyKey = headerKey(req.headers['idempotency-key'])
    if (!idempotencyKey) throw new BadRequestError('Falta la clave de idempotencia')
    const previous = await prisma.teacherLibraryItem.findUnique({ where: { idempotencyKey } })
    if (previous) {
      if (previous.institutionId !== req.user.institutionId || previous.userId !== req.user.sub) throw new BadRequestError('Clave de idempotencia inválida')
      return reply.send(previous)
    }
    const generated = await generatePedagogicalArtifact<{ title: string; content: string }>({
      institutionId: req.user.institutionId, userId: req.user.sub, feature: 'material',
      input: { class: parent.content, request: req.body.request, type: req.body.type ?? 'documento' }, schema: materialSchema,
      instructions: MATERIAL_INSTRUCTIONS,
    })
    const item = await prisma.teacherLibraryItem.create({ data: {
      institutionId: req.user.institutionId, userId: req.user.sub, parentId: parent.id,
      idempotencyKey,
      planningWeekId: parent.planningWeekId, kind: 'material', title: generated.title, content: generated.content,
      metadata: { request: req.body.request, type: req.body.type ?? 'documento' },
    } })
    return reply.status(201).send(item)
  })

  app.get<{ Params: { id: string } }>('/teacher-library/:id/pdf', { preHandler: [requirePermission('planning', 'read', 'own')] }, async (req, reply) => {
    const item = await prisma.teacherLibraryItem.findFirst({ where: { id: req.params.id, institutionId: req.user.institutionId, userId: req.user.sub } })
    if (!item) throw new NotFoundError('Documento no encontrado')
    const pdf = await buildResourceDocumentPdf({ title: item.title, instructions: '', blocks: item.content.split(/\n\n+/).filter(Boolean).map((text) => ({ type: 'paragraph' as const, text })) })
    reply.header('Content-Type', 'application/pdf').header('Content-Disposition', `attachment; filename="${safeName(item.title)}.pdf"`)
    return reply.send(pdf)
  })

  app.delete<{ Params: { id: string } }>('/teacher-library/:id', { preHandler: [requirePermission('planning', 'write', 'own')] }, async (req, reply) => {
    const item = await prisma.teacherLibraryItem.findFirst({ where: { id: req.params.id, institutionId: req.user.institutionId, userId: req.user.sub } })
    if (!item) throw new NotFoundError('Documento no encontrado')
    await prisma.$transaction([prisma.teacherLibraryItem.deleteMany({ where: { parentId: item.id, institutionId: req.user.institutionId } }), prisma.teacherLibraryItem.delete({ where: { id: item.id } })])
    return reply.status(204).send()
  })
}

interface ClassResult { title: string; objective: string; materials: string[]; opening: string[]; development: string[]; closing: string[]; assessment: string; exercises: string[]; answerKey: string[]; accommodations: string[] }
const stringArray = { type: 'array', items: { type: 'string' } }
const classSchema = { type: 'object', additionalProperties: false, required: ['title','objective','materials','opening','development','closing','assessment','exercises','answerKey','accommodations'], properties: { title:{type:'string'}, objective:{type:'string'}, materials:stringArray, opening:stringArray, development:stringArray, closing:stringArray, assessment:{type:'string'}, exercises:stringArray, answerKey:stringArray, accommodations:stringArray } }
const materialSchema = { type: 'object', additionalProperties: false, required: ['title','content'], properties: { title:{type:'string'}, content:{type:'string'} } }
const CLASS_INSTRUCTIONS = `Eres especialista en clases prácticas para docentes ecuatorianos. Usa primero la planificación, los saberes pegados y el contexto propio del docente. Produce una clase lista para aplicar, no consejos genéricos. Respeta duración y materiales disponibles. Incluye instrucciones textuales, ejercicios suficientes, respuestas inequívocas, evaluación y adaptaciones accesibles. No inventes recursos no disponibles. Español natural de Ecuador.`
const MATERIAL_INSTRUCTIONS = `Genera el producto final solicitado por el docente, listo para imprimir o aplicar: ficha, cuestionario, rúbrica, lectura, organizador, guion o solucionario. Usa exclusivamente el contexto de la clase. No expliques cómo crearlo, entrégalo completo. Español claro y apropiado para el grado.`
function section(title: string, lines: string[]) { return lines.length ? `${title}\n${lines.map((x, i) => `${i + 1}. ${x}`).join('\n')}` : '' }
function formatClass(v: ClassResult) { return [v.title, `OBJETIVO\n${v.objective}`, section('MATERIALES', v.materials), section('INICIO', v.opening), section('DESARROLLO', v.development), section('CIERRE', v.closing), `EVALUACIÓN\n${v.assessment}`, section('EJERCICIOS', v.exercises), section('SOLUCIONARIO', v.answerKey), section('ADAPTACIONES', v.accommodations)].filter(Boolean).join('\n\n') }
function safeName(value: string) { return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-|-$/g, '').slice(0, 80) || 'documento' }
function headerKey(value: string | string[] | undefined) { const key = Array.isArray(value) ? value[0] : value; return key?.trim().slice(0, 100) || null }
function validateClassBody(body: ClassBody) {
  if (body.grade.length > 120 || body.subject.length > 120 || body.topic.length > 300) throw new BadRequestError('Grado, materia o tema demasiado extenso')
  if (!Number.isInteger(body.durationMinutes) || body.durationMinutes < 20 || body.durationMinutes > 180) throw new BadRequestError('La duración debe estar entre 20 y 180 minutos')
  if ((body.availableMaterials?.length ?? 0) > 1000 || (body.ownContext?.length ?? 0) > 6000 || (body.customSaberes?.length ?? 0) > 6000 || (body.request?.length ?? 0) > 1200) throw new BadRequestError('El contexto supera el tamaño permitido')
}
