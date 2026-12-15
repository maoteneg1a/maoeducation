import { env } from '../../../config/env'
import { prisma } from '../../../shared/infrastructure/database/prisma'
import { ForbiddenError } from '../../../shared/domain/errors/app.errors'
import { mapSpreadsheetByRules, type SpreadsheetMapping, type SpreadsheetProfile } from '../domain/spreadsheet-profile'

const MONTHLY_AI_ANALYSES = 20

export async function analyzeSpreadsheet(
  institutionId: string,
  userId: string,
  profile: SpreadsheetProfile,
): Promise<SpreadsheetMapping> {
  const rules = mapSpreadsheetByRules(profile)
  if (rules.confidence >= 0.85 || !env.OPENAI_API_KEY) return rules

  const start = new Date(); start.setDate(1); start.setHours(0, 0, 0, 0)
  const used = await prisma.auditLog.count({
    where: { institutionId, action: 'ai.spreadsheet_structure', createdAt: { gte: start } },
  })
  if (used >= MONTHLY_AI_ANALYSES) throw new ForbiddenError('Alcanzaste el límite mensual de análisis inteligentes de Excel')

  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.OPENAI_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: env.OPENAI_IMPORT_MODEL,
      instructions: 'Analiza una estructura de hoja de cálculo escolar ecuatoriana. Los valores de estudiantes están anonimizados. Identifica encabezado, columnas de identidad, calificaciones y escala. No inventes columnas. Los índices empiezan en cero.',
      input: JSON.stringify(profile),
      text: { format: { type: 'json_schema', name: 'spreadsheet_mapping', strict: true, schema: mappingSchema } },
    }),
    signal: AbortSignal.timeout(20_000),
  })
  const body = await response.json() as {
    output?: Array<{ content?: Array<{ type?: string; text?: string }> }>
    usage?: { input_tokens?: number; output_tokens?: number }
    error?: { message?: string }
  }
  if (!response.ok) return { ...rules, warnings: [...rules.warnings, `La ayuda de IA no estuvo disponible: ${body.error?.message ?? 'error temporal'}`] }
  const text = body.output?.flatMap((item) => item.content ?? []).find((item) => item.type === 'output_text')?.text
  if (!text) return rules
  const value = JSON.parse(text) as Omit<SpreadsheetMapping, 'source'>
  const result: SpreadsheetMapping = { ...value, source: 'ai' }
  const inputTokens = body.usage?.input_tokens ?? 0
  const outputTokens = body.usage?.output_tokens ?? 0
  // Precio de referencia del modelo económico configurado por defecto. Se
  // registra el valor ya calculado para no confundirlo con tarifas Anthropic.
  const estimatedCostUsd = env.OPENAI_IMPORT_MODEL === 'gpt-5.6-luna'
    ? inputTokens / 1_000_000 * 0.20 + outputTokens / 1_000_000 * 1.20
    : 0
  await prisma.auditLog.create({ data: {
    institutionId, userId, action: 'ai.spreadsheet_structure', resourceType: 'spreadsheet_import',
    newValue: { provider: 'openai', model: env.OPENAI_IMPORT_MODEL, inputTokens, outputTokens, estimatedCostUsd, feature: 'structure_only', personalDataSent: false },
  } })
  return result
}

const nullableIndex = { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] }
const mappingSchema = {
  type: 'object', additionalProperties: false,
  required: ['sheetName', 'headerRow', 'columns', 'gradeColumns', 'scale', 'confidence', 'warnings'],
  properties: {
    sheetName: { type: 'string' }, headerRow: { type: 'integer', minimum: 0 },
    columns: { type: 'object', additionalProperties: false, required: ['firstName', 'lastName', 'fullName', 'dni', 'birthDate'], properties: { firstName: nullableIndex, lastName: nullableIndex, fullName: nullableIndex, dni: nullableIndex, birthDate: nullableIndex } },
    gradeColumns: { type: 'array', items: { type: 'object', additionalProperties: false, required: ['index', 'label', 'kind'], properties: { index: { type: 'integer', minimum: 0 }, label: { type: 'string' }, kind: { type: 'string', enum: ['activity', 'project', 'exam', 'average', 'unknown'] } } } },
    scale: { anyOf: [{ type: 'number' }, { type: 'null' }] }, confidence: { type: 'number', minimum: 0, maximum: 1 },
    warnings: { type: 'array', items: { type: 'string' } },
  },
}
