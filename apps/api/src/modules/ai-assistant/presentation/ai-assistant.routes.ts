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
import { ForbiddenError } from '../../../shared/domain/errors/app.errors'
import { interpretCurriculumContext } from '../application/services/interpret-curriculum-context.service'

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
