import { env } from '../../../config/env'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { ForbiddenError } from '../../../shared/domain/errors/app.errors'

const MONTHLY_GENERATIONS_PER_TEACHER = 40

interface GenerateArgs<T> {
  institutionId: string
  userId: string
  feature: 'class' | 'material'
  input: unknown
  instructions: string
  schema: Record<string, unknown>
}

export async function generatePedagogicalArtifact<T>(args: GenerateArgs<T>): Promise<T> {
  if (!env.OPENAI_API_KEY) throw new ForbiddenError('El creador de clases necesita OPENAI_API_KEY')
  const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0)
  const used = await prisma.auditLog.count({ where: {
    institutionId: args.institutionId, userId: args.userId,
    action: { in: ['ai.teacher_class', 'ai.teacher_material'] }, createdAt: { gte: month },
  } })
  if (used >= MONTHLY_GENERATIONS_PER_TEACHER) throw new ForbiddenError('Alcanzaste el límite mensual de creaciones con IA')

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.OPENAI_PEDAGOGY_MODEL,
      instructions: args.instructions,
      input: JSON.stringify(args.input),
      text: { format: { type: 'json_schema', name: `teacher_${args.feature}`, strict: true, schema: args.schema } },
    }),
    signal: AbortSignal.timeout(120_000),
  })
  const body = await response.json() as {
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>
    usage?: { input_tokens?: number; output_tokens?: number }
    error?: { message?: string }
  }
  if (!response.ok) throw new Error(body.error?.message ?? 'No se pudo generar el contenido pedagógico')
  const text = body.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text
  if (!text) throw new Error('La IA no devolvió contenido estructurado')
  const inputTokens = body.usage?.input_tokens ?? 0
  const outputTokens = body.usage?.output_tokens ?? 0
  const estimatedCostUsd = inputTokens / 1_000_000 * env.OPENAI_PEDAGOGY_INPUT_PER_MILLION
    + outputTokens / 1_000_000 * env.OPENAI_PEDAGOGY_OUTPUT_PER_MILLION
  await prisma.auditLog.create({ data: {
    institutionId: args.institutionId, userId: args.userId,
    action: `ai.teacher_${args.feature}`, resourceType: 'teacher_library',
    newValue: { provider: 'openai', model: env.OPENAI_PEDAGOGY_MODEL, inputTokens, outputTokens, estimatedCostUsd, feature: args.feature },
  } })
  return JSON.parse(text) as T
}
