import { FastifyInstance } from 'fastify'
import { authMiddleware } from '../../../shared/infrastructure/middleware/auth.middleware'
import { requirePermission } from '../../../shared/infrastructure/middleware/rbac.middleware'
import { draftWeek } from '../application/services/planning-ai.service'
import { draftProject } from '../application/services/project-ai.service'
import { draftCompetencyWeek } from '../application/services/competency-pedagogical-generator.service'
import { draftSituationBlock, type DraftSituationBlockDto } from '../application/services/draft-situation-block.service'
import {
  draftMultigradeWeek,
  suggestMultigradeWeek,
  type DraftMultigradeWeekDto,
  type SuggestMultigradeWeekDto,
} from '../application/services/multigrade-week-generator.service'
import type { DraftCompetencyWeekDto, DraftProjectDto, DraftWeekDto } from '../application/dtos/ai-assistant.dto'
import { PrismaInstitutionRepository } from '../../institution/infrastructure/repositories/prisma-institution.repository'
import { BadRequestError, ForbiddenError } from '../../../shared/domain/errors/app.errors'
import { interpretCurriculumContext } from '../application/services/interpret-curriculum-context.service'
import { env } from '../../../config/env'
import { prisma } from '../../../shared/infrastructure/database/prisma'

export default async function aiAssistantRoutes(app: FastifyInstance) {
  const institutionRepo = new PrismaInstitutionRepository()
  app.addHook('preHandler', authMiddleware)
  app.addHook('preHandler', async (req) => {
    const config = await institutionRepo.getAiConfig(req.user.institutionId)
    if (!config.enabled) {
      throw new ForbiddenError('Esta funcionalidad no está habilitada para tu institución')
    }
  })

  app.post<{ Body: { content: string } }>(
    '/ai-assistant/interpret-curriculum-context',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => reply.send(await interpretCurriculumContext(req.user.institutionId, req.user.sub, req.body?.content ?? '')),
  )

  app.post(
    '/ai-assistant/planning-reference',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => {
      if (!env.OPENAI_API_KEY) throw new ForbiddenError('La lectura de documentos necesita OPENAI_API_KEY')
      const file = await req.file()
      if (!file) throw new BadRequestError('Selecciona una planificación de referencia')
      const allowed = new Set(['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/msword', 'text/plain'])
      if (!allowed.has(file.mimetype)) throw new BadRequestError('Usa un archivo PDF, Word o TXT')
      const buffer = await file.toBuffer()
      if (buffer.length > 10 * 1024 * 1024) throw new BadRequestError('El archivo no puede superar 10 MB')
      const response = await fetch('https://api.openai.com/v1/responses', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: env.OPENAI_PEDAGOGY_MODEL,
          max_output_tokens: 2200,
          input: [{ role: 'user', content: [
            { type: 'input_file', filename: file.filename, file_data: `data:${file.mimetype};base64,${buffer.toString('base64')}`, detail: file.mimetype === 'application/pdf' ? 'low' : undefined },
            { type: 'input_text', text: 'Analiza esta planificación ecuatoriana como REFERENCIA DE ESTILO, no como currículo para copiar. Resume con fidelidad: estructura y encabezados; cantidad y forma de actividades por momento; modo de escribir códigos DUA; metodología; recursos; actividad evaluativa; técnicas; instrumentos; criterios; nivel de detalle y reglas de redacción. No copies competencias, saberes, indicadores, temas ni actividades específicas. Devuelve texto compacto en español, máximo 6000 caracteres, listo para orientar la generación de otra planificación.' },
          ] }],
        }),
        signal: AbortSignal.timeout(120_000),
      })
      const body = await response.json() as { output?: Array<{ content?: Array<{ type?: string; text?: string }> }>; usage?: { input_tokens?: number; output_tokens?: number }; error?: { message?: string } }
      if (!response.ok) throw new BadRequestError(body.error?.message ?? 'No pudimos leer la planificación de referencia')
      const referenceText = body.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text?.trim()
      if (!referenceText) throw new BadRequestError('No pudimos reconocer contenido útil en el documento')
      const inputTokens = body.usage?.input_tokens ?? 0
      const outputTokens = body.usage?.output_tokens ?? 0
      await prisma.auditLog.create({ data: {
        institutionId: req.user.institutionId,
        userId: req.user.sub,
        action: 'ai.planning_reference',
        resourceType: 'planning',
        newValue: {
          provider: 'openai', model: env.OPENAI_PEDAGOGY_MODEL, inputTokens, outputTokens,
          estimatedCostUsd: inputTokens / 1_000_000 * env.OPENAI_PEDAGOGY_INPUT_PER_MILLION + outputTokens / 1_000_000 * env.OPENAI_PEDAGOGY_OUTPUT_PER_MILLION,
          filename: file.filename,
        },
      } })
      return reply.send({ filename: file.filename, referenceText: referenceText.slice(0, 6000) })
    },
  )

  // Genera un borrador de semana (competencias/indicadores/saberes/momentos DUA) — no guarda nada.
  app.post<{ Body: DraftWeekDto }>(
    '/ai-assistant/draft-week',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => {
      const result = await draftWeek(req.user.institutionId, req.user.sub, req.body)
      return reply.send(result)
    },
  )

  // Igual que draft-week pero para el modelo por competencias — motor en dos capas
  // (IA validada agresivamente + fallback determinista por catálogos DUA/evaluación).
  app.post<{ Body: DraftCompetencyWeekDto }>(
    '/ai-assistant/draft-competency-week',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => {
      const result = await draftCompetencyWeek(req.user.institutionId, req.user.sub, req.body)
      return reply.send(result)
    },
  )

  // Estilo TIGA: genera y GUARDA de una sola vez las N semanas de un bloque completo
  // (el docente elige destreza/competencia UNA vez, no semana por semana).
  app.post<{ Body: DraftSituationBlockDto }>(
    '/ai-assistant/draft-situation-block',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => {
      const result = await draftSituationBlock(req.user.institutionId, req.user.sub, req.body)
      return reply.status(201).send(result)
    },
  )

  // Genera y GUARDA todo el proyecto interdisciplinario (reto/contexto/propósito/producto
  // final + aporte, destrezas/saberes y todas las semanas de cada asignatura ya unida).
  app.post<{ Body: DraftProjectDto }>(
    '/ai-assistant/draft-project',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => {
      const result = await draftProject(req.user.institutionId, req.user.sub, req.body)
      return reply.send(result)
    },
  )

  // Multigrado (unidocente/pluridocente): paso de revisión — resuelve, SIN
  // escribir nada, qué competencia+saberes se usarían por grado de un bloque
  // de materia, para que el docente los ajuste antes de confirmar (mismo
  // patrón que /planning/course-assignments/:id/periods/:id/suggest-distribution).
  app.post<{ Body: SuggestMultigradeWeekDto }>(
    '/ai-assistant/suggest-multigrade-week',
    { preHandler: [requirePermission('planning', 'read', 'own')] },
    async (req, reply) => {
      const result = await suggestMultigradeWeek(req.user.institutionId, req.body)
      return reply.send(result)
    },
  )

  // Multigrado: genera y GUARDA de una sola vez la experiencia común de la
  // semana MÁS la semana completa (Inicio/Desarrollo/Cierre) de cada grado
  // participante de ESA MATERIA — ver multigrade-week-generator.service.ts.
  app.post<{ Body: DraftMultigradeWeekDto }>(
    '/ai-assistant/draft-multigrade-week',
    { preHandler: [requirePermission('planning', 'write', 'own')] },
    async (req, reply) => {
      const result = await draftMultigradeWeek(req.user.institutionId, req.user.sub, req.body)
      return reply.status(201).send(result)
    },
  )
}
