import Anthropic from '@anthropic-ai/sdk'
import { prisma } from '../../../../shared/infrastructure/database/prisma'
import { getAnthropicClient, isAnthropicConfigured } from '../../infrastructure/services/anthropic-client'
import { PrismaInstitutionRepository } from '../../../institution/infrastructure/repositories/prisma-institution.repository'
import { buildSituationTitle } from '../../../planning/domain/situation-title'
import { assertBudgetAvailable } from './ai-budget.service'
import { env } from '../../../../config/env'

/**
 * Título+descripción de una situación de aprendizaje redactados por IA, en
 * vez de la concatenación mecánica "CÓDIGO — texto de competencia truncado"
 * (situation-title.ts::buildSituationTitle, que sigue siendo el fallback si
 * la IA no está disponible o falla — ver generateSituationNarrativeSafe).
 *
 * Se confirmó contra TIGA (multigrade_context_generator equivalente) que no
 * existe un prompt de referencia que copiar — TIGA resuelve esto con un
 * motor de reglas/plantillas fijas por perfil de verbo (cero IA, cero
 * costo). Esta función es una mejora deliberada de producto sobre TIGA, no
 * una migración. Mismo patrón (schema minimalista, reintentos, validación
 * por palabras/no-repetición) ya usado y probado en
 * multigrade-week-generator.service.ts::ensureSharedExperience.
 */

const institutionRepo = new PrismaInstitutionRepository()

const MAX_ATTEMPTS = 2
const MIN_WORDS = 6

const NARRATIVE_SCHEMA = {
  type: 'object' as const,
  properties: {
    title: { type: 'string' },
    description: { type: 'string' },
  },
  required: ['title', 'description'],
  additionalProperties: false,
}

export interface SituationNarrativeContext {
  subjectName: string
  gradeName: string
  periodName: string
  competencyTexts: string[]
  saberDescriptions: string[]
}

async function generateOpenAiNarrative(context: SituationNarrativeContext): Promise<{ title: string; description: string }> {
  if (!env.OPENAI_API_KEY) throw new Error('OPENAI_API_KEY no configurada')
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.OPENAI_PEDAGOGY_MODEL,
      instructions: 'Eres especialista en planificación microcurricular ecuatoriana. Genera un título breve y una descripción de 3 a 5 oraciones que expliquen qué explorarán, harán, resolverán y demostrarán los estudiantes. Usa únicamente las competencias y saberes entregados. No repitas el título ni enumeres códigos.',
      input: JSON.stringify(context),
      text: { format: { type: 'json_schema', name: 'planning_narrative', strict: true, schema: NARRATIVE_SCHEMA } },
    }),
    signal: AbortSignal.timeout(60_000),
  })
  const body = await response.json() as { output?: Array<{ content?: Array<{ type?: string; text?: string }> }>; error?: { message?: string } }
  if (!response.ok) throw new Error(body.error?.message ?? 'No se pudo generar la descripción')
  const text = body.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text
  if (!text) throw new Error('OpenAI no devolvió título y descripción')
  const result = JSON.parse(text) as { title: string; description: string }
  if (wordCount(result.title) < 2 || wordCount(result.description) < 18) throw new Error('La descripción generada es insuficiente')
  return result
}

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

async function generateSituationNarrative(
  institutionId: string,
  actorId: string,
  aiModel: string,
  resourceId: string,
  context: SituationNarrativeContext,
): Promise<{ title: string; description: string } | null> {
  const competenciesBlock = context.competencyTexts.map((t, i) => `${i + 1}. ${t}`).join('\n')
  const saberesBlock = context.saberDescriptions.slice(0, 20).map((s) => `- ${s}`).join('\n')

  // Bloque fijo, idéntico en TODAS las llamadas (cualquier institución/situación)
  // — es el único que vale la pena cachear. El bloque de abajo (datos de esta
  // situación puntual) cambia siempre, así que va sin cache_control: antes
  // estaba todo junto en un solo bloque marcado ephemeral, lo que pagaba el
  // costo de cache-write (1.25x) en cada llamada sin nunca lograr un hit real
  // entre situaciones distintas.
  const staticInstructions = `Eres un asistente pedagógico que ayuda a docentes ecuatorianos a titular y describir una SITUACIÓN DE APRENDIZAJE del Currículo Nacional por Competencias (CNC) del MINEDUC.

Genera con la herramienta:
1. title: título corto (estilo situación/reto de aprendizaje, no una simple etiqueta) — NUNCA copies literalmente el texto de la competencia, redacta con tus propias palabras manteniendo el sentido pedagógico real.
2. description: 2-4 líneas describiendo la situación de aprendizaje que vivirán los estudiantes — qué explorarán, harán o resolverán, conectado a la competencia y los saberes dados. Texto DISTINTO en palabras de "title" (no repitas frases).

Reglas estrictas: no inventes contenido curricular fuera de lo dado; no repitas frases entre title/description.`

  const situationContext = `Asignatura: ${context.subjectName}
Grado/Curso: ${context.gradeName}
Trimestre: ${context.periodName}

Competencia(s) que cubre esta situación de aprendizaje:
${competenciesBlock}

Saberes reales asociados (muestra):
${saberesBlock || '(sin saberes específicos todavía)'}`

  const client = getAnthropicClient()
  const messages: Anthropic.MessageParam[] = [
    { role: 'user', content: 'Genera el título y la descripción de esta situación de aprendizaje.' },
  ]
  let lastErrors: string[] = []

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
    let response: Anthropic.Message | undefined
    try {
      response = await client.messages.create({
        model: aiModel,
        max_tokens: 1024,
        system: [
          { type: 'text', text: staticInstructions, cache_control: { type: 'ephemeral' } },
          { type: 'text', text: situationContext },
        ],
        messages,
        tools: [{ name: 'submit_situation_narrative', description: 'Envía el título y descripción', input_schema: NARRATIVE_SCHEMA }],
        tool_choice: { type: 'auto' },
        // Ver nota equivalente en competency-pedagogical-generator.service.ts —
        // extracción estructurada, no razonamiento abierto.
        thinking: { type: 'disabled' },
      })
    } catch (error) {
      const status = error instanceof Anthropic.APIError ? error.status : undefined
      lastErrors = [`API_ERROR_${status ?? 'UNKNOWN'}`]
      if (status === 401 || status === 403 || status === 429) break
      continue
    }

    const recordAttempt = (errors: string[]) =>
      prisma.auditLog.create({
        data: {
          institutionId,
          userId: actorId,
          action: 'ai.draft_situation_narrative',
          resourceType: 'learning_situation',
          resourceId,
          newValue: {
            model: aiModel,
            attempt,
            inputTokens: response!.usage.input_tokens,
            outputTokens: response!.usage.output_tokens,
            cacheReadTokens: response!.usage.cache_read_input_tokens ?? 0,
            errors,
          },
        },
      })

    const toolUse = response.content.find((b) => b.type === 'tool_use')
    if (!toolUse || toolUse.type !== 'tool_use') {
      lastErrors = ['NO_TOOL_USE_RETURNED']
      await recordAttempt(lastErrors)
      messages.push({ role: 'assistant', content: response.content })
      messages.push({ role: 'user', content: 'Debes llamar a submit_situation_narrative — no respondas con texto libre.' })
      continue
    }

    const raw = toolUse.input as { title?: string; description?: string }
    const errors: string[] = []
    if (!raw.title || typeof raw.title !== 'string' || wordCount(raw.title) < 2) errors.push('TITLE_TOO_SHORT_OR_MISSING')
    if (!raw.description || typeof raw.description !== 'string' || wordCount(raw.description) < MIN_WORDS) {
      errors.push('DESCRIPTION_TOO_SHORT_OR_MISSING')
    }
    if (raw.title && raw.description && raw.title.trim().toLowerCase() === raw.description.trim().toLowerCase()) {
      errors.push('FIELDS_REPEATED')
    }

    await recordAttempt(errors)
    if (errors.length === 0) {
      return { title: raw.title!.trim(), description: raw.description!.trim() }
    }
    lastErrors = errors
    messages.push({ role: 'assistant', content: response.content })
    messages.push({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: toolUse.id,
          is_error: true,
          content: `Corrige ÚNICAMENTE estos errores y vuelve a llamar la herramienta con el resultado completo corregido: ${errors.join(', ')}.`,
        },
      ],
    })
  }

  console.warn(`[generateSituationNarrative] sin resultado tras ${MAX_ATTEMPTS} intentos — errores: ${lastErrors.join(', ')}`)
  return null
}

/**
 * Igual que generateSituationNarrative pero NUNCA lanza ni bloquea: si la IA
 * no está configurada/habilitada o falla tras los reintentos, cae al título
 * mecánico de siempre (buildSituationTitle) con description null — a
 * diferencia de la experiencia común multigrado (crítica para ese flujo),
 * aquí es una mejora cosmética, nunca debe impedir crear la situación.
 */
export async function generateSituationNarrativeSafe(
  institutionId: string,
  actorId: string,
  resourceId: string,
  anchorCode: string,
  anchorText: string,
  context: SituationNarrativeContext,
): Promise<{ title: string; description: string | null }> {
  const fallback = {
    title: buildSituationTitle(anchorCode, anchorText),
    description: `Los estudiantes de ${context.gradeName} explorarán ${context.saberDescriptions.slice(0, 3).join(', ') || anchorText.toLowerCase()}. Desarrollarán actividades de observación, análisis y aplicación relacionadas con ${context.subjectName}, para demostrar lo aprendido mediante productos y desempeños concretos durante ${context.periodName}.`,
  }

  try {
    const aiConfig = await institutionRepo.getAiConfig(institutionId)
    if (!aiConfig.enabled) return fallback
    await assertBudgetAvailable(institutionId, aiConfig)
    if (env.OPENAI_API_KEY) {
      const generated = await generateOpenAiNarrative(context)
      return { title: generated.title.slice(0, 200), description: generated.description }
    }
    if (!isAnthropicConfigured()) return fallback
    const generated = await generateSituationNarrative(institutionId, actorId, aiConfig.model, resourceId, context)
    if (!generated) return fallback
    return { title: generated.title.slice(0, 200), description: generated.description }
  } catch (error) {
    console.warn('[generateSituationNarrativeSafe] fallback por error inesperado:', error)
    return fallback
  }
}
