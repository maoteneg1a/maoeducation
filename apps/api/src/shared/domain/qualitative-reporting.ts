import { toQualitativeCode, type QualitativeBand } from './grade-math'
import { applyDecimals, type AgreementRules } from './agreement-rules'
import { findGradeByCode } from './grade-catalog'

export type ReportingSublevel = 'inicial' | 'preparatoria' | 'elemental' | 'media' | 'superior' | 'bgu'
export interface QualitativeReportingPolicy {
  applyToAllSubjects?: boolean
  enabled: boolean
  sublevels: ReportingSublevel[]
  levelCodes: string[]
  scale: Array<QualitativeBand & { label: string }>
  notEvaluatedCode: string
  notEvaluatedLabel: string
}

export const DEFAULT_QUALITATIVE_REPORTING_POLICY: QualitativeReportingPolicy = {
  enabled: true,
  sublevels: ['elemental'],
  levelCodes: [],
  scale: [
    { min: 7, max: 10, code: 'A', label: 'Destreza o aprendizaje alcanzado' },
    { min: 5, max: 6.99, code: 'EP', label: 'Destreza o aprendizaje en proceso de desarrollo' },
    { min: 0, max: 4.99, code: 'I', label: 'Destreza o aprendizaje iniciado' },
  ],
  notEvaluatedCode: 'NE',
  notEvaluatedLabel: 'No evaluado',
}

export function usesQualitativeReporting(policy: QualitativeReportingPolicy | undefined, level: { code: string; subnivel: string | null }): boolean {
  if (!policy?.enabled) return false
  const sublevel = level.subnivel ?? findGradeByCode(level.code)?.subnivel ?? null
  return policy.levelCodes.includes(level.code.trim().toUpperCase()) || (!!sublevel && policy.sublevels.includes(sublevel as ReportingSublevel))
}

export function qualitativeReportCode(value: number | null, policy: QualitativeReportingPolicy): string {
  return value == null ? policy.notEvaluatedCode : toQualitativeCode(value, policy.scale) ?? policy.notEvaluatedCode
}

// La escala propia se conserva salvo que el nivel tenga una escala única para todas las materias.
export function subjectReportCode(
  score: number | null,
  qualitativeSubject: boolean,
  valueScale: QualitativeBand[],
  levelPolicy?: QualitativeReportingPolicy,
  decimals?: AgreementRules['decimals'],
) {
  if (levelPolicy?.applyToAllSubjects === true) {
    // Evita huecos entre rangos cuando el promedio contiene más de dos decimales.
    const value = applyDecimals(score, { places: 2, method: decimals?.method ?? 'round' })
    return qualitativeReportCode(value, levelPolicy)
  }
  if (!qualitativeSubject) return levelPolicy ? qualitativeReportCode(score, levelPolicy) : null
  return toQualitativeCode(score, valueScale) ?? levelPolicy?.notEvaluatedCode ?? null
}
