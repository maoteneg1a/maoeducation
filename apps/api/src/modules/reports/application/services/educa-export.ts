import { applyDecimals, type AgreementRules } from '../../../../shared/domain/agreement-rules'
import { findGradeByCode } from '../../../../shared/domain/grade-catalog'
import { applyRecovery } from '../../../../shared/domain/grade-math'
import { usesQualitativeReporting, type QualitativeReportingPolicy } from '../../../../shared/domain/qualitative-reporting'
import { isPreparatoryLevel } from '../../../preparatoria/domain/preparatoria-policy'

type Level = { code: string; subnivel: string | null }

/**
 * - `ambits`: el portal pide una letra por destreza y ámbito; no hay nota de materia que enviar.
 * - `qualitative`: el portal puede pedir letras; el conector solo escribe si comprueba que usa números.
 */
export function educaEvaluation(level: Level, isQualitative: boolean, policy: QualitativeReportingPolicy) {
  const sublevel = level.subnivel ?? findGradeByCode(level.code)?.subnivel ?? null
  if (isPreparatoryLevel(level) || sublevel === 'inicial') return 'ambits' as const
  return isQualitative || usesQualitativeReporting(policy, level) ? 'qualitative' as const : 'numeric' as const
}

/** La misma nota del consolidado: recuperación pedagógica y decimales del año lectivo. */
export function educaGrade(
  total: number | null | undefined,
  recovery: number | null,
  mode: 'replace_if_higher' | 'average',
  decimals?: AgreementRules['decimals'],
) {
  return applyDecimals(applyRecovery(total ?? null, recovery, mode), decimals ?? { places: 2, method: 'round' })
}
