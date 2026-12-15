import { env } from '../../../../config/env'
import { ForbiddenError, ValidationError } from '../../../../shared/domain/errors/app.errors'
import { prisma } from '../../../../shared/infrastructure/database/prisma'
import { createHash } from 'node:crypto'
import type { Prisma } from '@prisma/client'

export interface CurriculumInterpretation {
  competencies: Array<{ code: string; description: string }>
  indicators: Array<{ code: string; description: string; competencyCode: string }>
  sabers: Array<{ code: string; description: string; type: 'declarativo' | 'procedimental' | 'actitudinal' | 'no_especificado'; competencyCode: string }>
  teacherInstructions: string[]
}

const item = {
  type: 'object',
  additionalProperties: false,
  required: ['code', 'description'],
  properties: { code: { type: 'string' }, description: { type: 'string' } },
}

const schema = {
  type: 'object',
  additionalProperties: false,
  required: ['competencies', 'indicators', 'sabers', 'teacherInstructions'],
  properties: {
    competencies: { type: 'array', items: item },
    indicators: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['code', 'description', 'competencyCode'],
        properties: { code: { type: 'string' }, description: { type: 'string' }, competencyCode: { type: 'string' } },
      },
    },
    sabers: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false,
        required: ['code', 'description', 'type', 'competencyCode'],
        properties: {
          code: { type: 'string' }, description: { type: 'string' },
          type: { type: 'string', enum: ['declarativo', 'procedimental', 'actitudinal', 'no_especificado'] },
          competencyCode: { type: 'string' },
        },
      },
    },
    teacherInstructions: { type: 'array', items: { type: 'string' } },
  },
}

/** Reconoce una sola vez tablas o texto curricular libre; el resultado compacto se reutiliza en todas las semanas. */
export async function interpretCurriculumContext(institutionId: string, userId: string, raw: string): Promise<CurriculumInterpretation> {
  const input = raw.trim()
  if (!input) return { competencies: [], indicators: [], sabers: [], teacherInstructions: [] }
  if (input.length > 20_000) throw new ValidationError('La información curricular no puede superar 20.000 caracteres')
  if (!env.OPENAI_API_KEY) throw new ForbiddenError('No se pudo interpretar la información curricular porque el motor de IA no está configurado')

  const contentHash = createHash('sha256').update(input).digest('hex')
  const cached = await prisma.auditLog.findFirst({
    where: {
      institutionId, userId, action: 'ai.interpret_curriculum_context',
      newValue: { path: ['contentHash'], equals: contentHash },
    },
    orderBy: { createdAt: 'desc' },
    select: { newValue: true },
  })
  const cachedResult = (cached?.newValue as { result?: CurriculumInterpretation } | null)?.result
  if (cachedResult) return cachedResult

  let response: Response
  try {
    response = await fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.OPENAI_PEDAGOGY_MODEL,
        max_output_tokens: 4_000,
        instructions: 'Eres un analizador curricular ecuatoriano. El docente puede pegar una tabla de Excel/Word, listas o texto libre mezclado. Extrae únicamente lo presente: competencias, indicadores, saberes y sus instrucciones. Conserva literalmente códigos y significado. Relaciona cada indicador y saber con su competencia cuando sea posible; usa cadena vacía si no puede determinarse. No inventes códigos ni contenido. Devuelve estructura JSON.',
        input,
        text: { format: { type: 'json_schema', name: 'curriculum_context', strict: true, schema } },
      }),
      signal: AbortSignal.timeout(60_000),
    })
  } catch (error) {
    const detail = error instanceof Error && error.name === 'TimeoutError' ? 'la solicitud tardó demasiado' : 'no hubo conexión con el motor de IA'
    throw new ValidationError(`No pudimos reconocer la información curricular porque ${detail}. Tu texto se conserva; inténtalo nuevamente`)
  }
  let body: {
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>
    usage?: { input_tokens?: number; output_tokens?: number }
    error?: { message?: string }
  }
  try {
    body = await response.json() as typeof body
  } catch {
    throw new ValidationError('El motor de IA devolvió una respuesta ilegible. Tu texto se conserva; inténtalo nuevamente')
  }
  if (!response.ok) throw new ValidationError(`No se pudo reconocer la información curricular: ${body.error?.message ?? 'error temporal del motor de IA'}`)
  const text = body.output?.flatMap((value) => value.content ?? []).find((value) => value.type === 'output_text')?.text
  if (!text) throw new ValidationError('La IA no devolvió una interpretación curricular. Revisa el texto e inténtalo nuevamente')
  let parsed: CurriculumInterpretation
  try {
    parsed = JSON.parse(text) as CurriculumInterpretation
  } catch {
    throw new ValidationError('No pudimos ordenar la respuesta de la IA. Tu texto se conserva; inténtalo nuevamente')
  }
  const inputTokens = body.usage?.input_tokens ?? 0
  const outputTokens = body.usage?.output_tokens ?? 0
  const estimatedCostUsd = inputTokens / 1_000_000 * env.OPENAI_PEDAGOGY_INPUT_PER_MILLION
    + outputTokens / 1_000_000 * env.OPENAI_PEDAGOGY_OUTPUT_PER_MILLION
  await prisma.auditLog.create({ data: {
    institutionId, userId, action: 'ai.interpret_curriculum_context', resourceType: 'planning_context',
    newValue: { provider: 'openai', model: env.OPENAI_PEDAGOGY_MODEL, inputTokens, outputTokens, estimatedCostUsd, characters: input.length, contentHash, result: parsed } as unknown as Prisma.InputJsonValue,
  } }).catch((error) => console.warn('[interpretCurriculumContext] no se pudo registrar el consumo:', error))

  return parsed
}
