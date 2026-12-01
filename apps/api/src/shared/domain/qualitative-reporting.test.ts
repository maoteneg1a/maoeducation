import { describe, expect, it } from 'vitest'
import { qualitativeReportCode, usesQualitativeReporting, type QualitativeReportingPolicy } from './qualitative-reporting'

const policy: QualitativeReportingPolicy = {
  enabled: true,
  sublevels: ['elemental'],
  levelCodes: ['5B'],
  scale: [
    { min: 7, max: 10, code: 'A', label: 'Alcanza' },
    { min: 5, max: 6.99, code: 'EP', label: 'En proceso' },
    { min: 0, max: 4.99, code: 'I', label: 'Iniciado' },
  ],
  notEvaluatedCode: 'NE',
  notEvaluatedLabel: 'No evaluado',
}

describe('qualitative reporting policy', () => {
  it('applies by sublevel or by an explicitly configured level code', () => {
    expect(usesQualitativeReporting(policy, { code: '4B', subnivel: 'elemental' })).toBe(true)
    expect(usesQualitativeReporting(policy, { code: '3B', subnivel: null })).toBe(true)
    expect(usesQualitativeReporting(policy, { code: '5B', subnivel: 'media' })).toBe(true)
    expect(usesQualitativeReporting(policy, { code: '6B', subnivel: 'media' })).toBe(false)
  })

  it('uses the configured codes and the no-evaluation marker', () => {
    expect(qualitativeReportCode(8.25, policy)).toBe('A')
    expect(qualitativeReportCode(6.5, policy)).toBe('EP')
    expect(qualitativeReportCode(4, policy)).toBe('I')
    expect(qualitativeReportCode(null, policy)).toBe('NE')
  })
})
