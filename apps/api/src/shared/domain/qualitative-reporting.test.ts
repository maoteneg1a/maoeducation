import { describe, expect, it } from 'vitest'
import { subjectReportCode, qualitativeReportCode, usesQualitativeReporting, type QualitativeReportingPolicy } from './qualitative-reporting'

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

describe('escala única por nivel', () => {
  const scale = ['A+', 'A-', 'B+', 'B-', 'C+', 'C-', 'D+', 'D-', 'E+', 'E-'].map((code, index) => ({
    code, label: code, min: 10 - index, max: index === 0 ? 10 : (1099 - 100 * index) / 100,
  }))
  const elementary = { ...policy, levelCodes: ['2B', '3B', '4B'], scale, applyToAllSubjects: true }
  const own = [{ min: 0, max: 10, code: 'propia' }]

  it.each(['2B', '3B', '4B'])('aplica ambos extremos de cada rango en todas las materias de %s', (code) => {
    expect(usesQualitativeReporting(elementary, { code, subnivel: null })).toBe(true)
    for (const qualitative of [false, true]) {
      for (const band of scale) {
        for (const score of [band.min, band.max]) {
          expect(subjectReportCode(score, qualitative, own, elementary)).toBe(band.code)
        }
      }
      expect(subjectReportCode(null, qualitative, own, elementary)).toBe('NE')
    }
  })

  it('clasifica el promedio con la precisión del reporte', () => {
    expect(subjectReportCode(9.999, true, own, elementary, { places: 2, method: 'truncate' })).toBe('A-')
    expect(subjectReportCode(8.991, false, own, elementary)).toBe('B+')
  })

  it('conserva las escalas propias fuera de los niveles seleccionados y en políticas anteriores', () => {
    expect(usesQualitativeReporting(elementary, { code: '5B', subnivel: 'media' })).toBe(false)
    expect(subjectReportCode(9.5, true, own)).toBe('propia')
    expect(subjectReportCode(9.5, true, own, policy)).toBe('propia')
    expect(subjectReportCode(9.5, false, own, policy)).toBe('A')
  })
})
