/**
 * Helpers puros del motor de notas, fuente ÚNICA de cálculo compartida por
 * boletín, resumen del profesor, "mis notas" del alumno y promoción.
 *
 * Regla (confirmada por el usuario):
 *  - La base FORMATIVA es el PROMEDIO DE LOS PROMEDIOS POR INSUMO (por categoría):
 *    cada insumo promedia sus actividades regulares, y la base promedia esos promedios.
 *    Cada insumo pesa igual (los pesos por-insumo NO se usan). Pondera 100 - summativeWeight (70%).
 *  - El restante (summativeWeight, 30%) se reparte entre Examen y Proyecto:
 *    examen = actividades tipo `exam`, proyecto = actividades tipo `project`.
 *    Por defecto se reparte por igual; projectWeight permite configurar el peso del proyecto.
 *  - Las actividades sin nota se IGNORAN (para un cero, se registra 0 explícito).
 */

/** Promedio simple ignorando valores nulos. Devuelve null si no hay ninguno. */
export function average(scores: Array<number | null | undefined>): number | null {
  const valid = scores.filter((s): s is number => s != null)
  return valid.length > 0 ? valid.reduce((a, b) => a + b, 0) / valid.length : null
}

/** Banda de la escala de valor cualitativo (rango numérico → código A+…F−). */
export interface QualitativeBand {
  min: number
  max: number
  code: string
}

/** Traduce una nota numérica (/10) a su código cualitativo (A+…F−), o null. */
export function toQualitativeCode(value: number | null, scale: QualitativeBand[]): string | null {
  if (value == null) return null
  const band = scale.find((b) => value >= b.min && value <= b.max)
  return band ? band.code : null
}

/** Normaliza una nota a la escala institucional según el puntaje máximo de la actividad. */
export function normalizeScore(
  score: number | null | undefined,
  maxScore: number,
  gradingScaleMax = 10,
): number | null {
  if (score == null) return null
  if (!maxScore || maxScore <= 0 || !gradingScaleMax || gradingScaleMax <= 0) return null
  return (score / maxScore) * gradingScaleMax
}

/** Compatibilidad para consumidores que necesiten explícitamente la escala /10. */
export function normalize10(score: number | null | undefined, maxScore: number): number | null {
  return normalizeScore(score, maxScore, 10)
}

/** Tipo de actividad para el cálculo: formativa (regular), examen o proyecto. */
export type ActivityKind = 'regular' | 'exam' | 'project'

/** Deriva el `kind` a partir del código del tipo de actividad. */
export function activityKind(activityTypeCode: string): ActivityKind {
  if (activityTypeCode === 'exam') return 'exam'
  if (activityTypeCode === 'project') return 'project'
  return 'regular'
}

/** Actividad para el cálculo: su nota (cruda), su puntaje máximo y su tipo. */
export interface ScoredActivity {
  id?: string
  score: number | null
  maxScore: number
  kind: ActivityKind
}

/** Grupo de actividades de un insumo (o "Sin insumo"). */
export interface InsumoGroupInput {
  id: string
  name: string
  activities: ScoredActivity[]
}

/** Promedio formativo de un insumo, expresado en la escala institucional. */
export function insumoGroupAverage(activities: ScoredActivity[], gradingScaleMax = 10): number | null {
  return average(
    activities
      .filter((a) => a.kind === 'regular')
      .map((a) => normalizeScore(a.score, a.maxScore, gradingScaleMax)),
  )
}

export interface PeriodSummary {
  formativeReinforcement?: {
    mode: 'activity_set' | 'period_formative'
    initial: number
    result: number
    adjusted: number
    weight: number
    cap: number
  }
  insumoAvgs: Array<{ id: string; name: string; avg: number | null }>
  insumosBase: number | null
  examenAvg: number | null
  proyectoAvg: number | null
  summativeAvg: number | null
  hasSummative: boolean
  total: number | null
}

/** Pesos expresados como porcentaje de la nota final del período. */
export function validPeriodWeights(summativeWeight: number, projectWeight: number): boolean {
  return Number.isInteger(summativeWeight) && summativeWeight >= 0 && summativeWeight <= 100 &&
    Number.isFinite(projectWeight) && projectWeight >= 0 && projectWeight <= summativeWeight
}

export function weightedSummativeAverage(exam: number | null, project: number | null, summativeWeight: number, projectWeight = summativeWeight / 2): number | null {
  const examWeight = summativeWeight - projectWeight
  const weight = (exam != null ? examWeight : 0) + (project != null ? projectWeight : 0)
  return weight > 0 ? ((exam ?? 0) * examWeight + (project ?? 0) * projectWeight) / weight : null
}

/**
 * Total ponderado de un periodo: base formativa + sumativa (examen/proyecto) según su peso.
 * Si no hay sumativa, el total es la base formativa.
 */
export function periodTotal(
  regularAvg: number | null,
  summativeAvg: number | null,
  summativeWeight: number,
  hasSummative: boolean,
): number | null {
  if (summativeWeight === 0) return regularAvg
  if (summativeWeight === 100) return summativeAvg
  if (hasSummative) {
    const regularWeight = 100 - summativeWeight
    if (regularAvg != null && summativeAvg != null) {
      return regularAvg * (regularWeight / 100) + summativeAvg * (summativeWeight / 100)
    }
    if (regularAvg != null) return regularAvg
    if (summativeAvg != null) return summativeAvg
    return null
  }
  return regularAvg
}

/** Aportes del período cuando el motor aplica los pesos configurados. */
export function periodWeightedContributions(summary: Pick<PeriodSummary, 'insumosBase' | 'summativeAvg' | 'hasSummative'>, summativeWeight: number) {
  const { insumosBase, summativeAvg, hasSummative } = summary
  if (summativeWeight === 0) return { formative: insumosBase, summative: null }
  if (summativeWeight === 100) return { formative: null, summative: summativeAvg }
  if (!hasSummative || insumosBase == null || summativeAvg == null) return { formative: null, summative: null }

  return {
    formative: periodTotal(insumosBase, 0, summativeWeight, true),
    summative: periodTotal(0, summativeAvg, summativeWeight, true),
  }
}

/**
 * Aplica la nota de recuperación pedagógica al total del período según el modo configurado.
 * - replace_if_higher: la nota de recuperación reemplaza el período solo si es mayor.
 * - average: promedia la nota original con la de recuperación.
 * Si no hay recuperación (recoveryScore null), devuelve el total original.
 */
export function applyRecovery(
  periodTotal: number | null,
  recoveryScore: number | null,
  mode: 'replace_if_higher' | 'average',
  /** Tope opcional del resultado (Acuerdo 2026-00082-A: 7,00). Nunca baja la nota original. */
  cap?: number | null,
): number | null {
  if (periodTotal === null) return null
  if (recoveryScore === null) return periodTotal
  const raw = mode === 'replace_if_higher' ? Math.max(periodTotal, recoveryScore) : (periodTotal + recoveryScore) / 2
  if (cap == null) return raw
  return Math.max(periodTotal, Math.min(raw, cap))
}

/** Recalcula la nota efectiva de una actividad para no depender de valores históricos inconsistentes. */
export function effectiveActivityScore(grade?: {
  score: unknown
  baseScore?: unknown
  reinforcementScore?: unknown
  reinforcementMode?: string | null
} | null): number | null {
  if (!grade) return null
  if (grade.reinforcementScore == null) return grade.score == null ? null : Number(grade.score)
  const reinforcement = Number(grade.reinforcementScore)
  const base = grade.baseScore == null ? null : Number(grade.baseScore)
  if (base == null) return reinforcement
  // Modos del Acuerdo 2026-00082-A (agreement_*): la nota final ya se calculó con los
  // topes configurados al guardar, así que `score` es la fuente de verdad.
  if (grade.reinforcementMode?.startsWith('agreement_') && grade.score != null) return grade.reinforcementMode === 'agreement_formative' ? Math.max(base, Number(grade.score)) : Number(grade.score)
  return Math.max(base, grade.reinforcementMode === 'average' ? (base + reinforcement) / 2 : reinforcement)
}

/**
 * Resumen canónico de un periodo para una asignación/estudiante:
 * base formativa (promedio por insumo), examen, proyecto, sumativa (promedio ponderado de ambos)
 * y total ponderado. `hasSummative` se basa en que existan actividades de examen o proyecto.
 */
export function computePeriodSummary(
  groups: InsumoGroupInput[],
  summativeWeight: number,
  gradingScaleMax = 10,
  projectWeight: number = summativeWeight / 2,
): PeriodSummary {
  const insumoAvgs = groups.map((g) => ({
    id: g.id,
    name: g.name,
    avg: insumoGroupAverage(g.activities, gradingScaleMax),
  }))
  const insumosBase = average(insumoAvgs.map((i) => i.avg))

  const all = groups.flatMap((g) => g.activities)
  const examActivities = all.filter((a) => a.kind === 'exam')
  const projectActivities = all.filter((a) => a.kind === 'project')
  const examenAvg = average(examActivities.map((a) => normalizeScore(a.score, a.maxScore, gradingScaleMax)))
  const proyectoAvg = average(projectActivities.map((a) => normalizeScore(a.score, a.maxScore, gradingScaleMax)))
  const summativeAvg = weightedSummativeAverage(examenAvg, proyectoAvg, summativeWeight, projectWeight)
  const hasSummative = (summativeWeight > projectWeight && examActivities.length > 0) || (projectWeight > 0 && projectActivities.length > 0)

  const total = periodTotal(insumosBase, summativeAvg, summativeWeight, hasSummative)
  return { insumoAvgs, insumosBase, examenAvg, proyectoAvg, summativeAvg, hasSummative, total }
}
