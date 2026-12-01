import { toQualitativeCode, type QualitativeBand } from './grade-math'

export type ReportingSublevel = 'inicial' | 'preparatoria' | 'elemental' | 'media' | 'superior' | 'bgu'
export interface QualitativeReportingPolicy {
  enabled: boolean
  sublevels: ReportingSublevel[]
  levelCodes: string[]
  scale: Array<QualitativeBand & { label: string }>
  notEvaluatedCode: string
  notEvaluatedLabel: string
}

export function usesQualitativeReporting(policy: QualitativeReportingPolicy | undefined, level: { code: string; subnivel: string | null }): boolean {
  if (!policy?.enabled) return false
  return policy.levelCodes.includes(level.code) || (!!level.subnivel && policy.sublevels.includes(level.subnivel as ReportingSublevel))
}

export function qualitativeReportCode(value: number | null, policy: QualitativeReportingPolicy): string {
  return value == null ? policy.notEvaluatedCode : toQualitativeCode(value, policy.scale) ?? policy.notEvaluatedCode
}
