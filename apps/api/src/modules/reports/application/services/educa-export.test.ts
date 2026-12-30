import { describe, expect, it } from 'vitest'
import { DEFAULT_QUALITATIVE_REPORTING_POLICY as policy } from '../../../../shared/domain/qualitative-reporting'
import { educaEvaluation, educaGrade } from './educa-export'

describe('envío a Educa Ecuador', () => {
  it('distingue Preparatoria, Elemental, materias cualitativas y numéricas', () => {
    expect(educaEvaluation({ code: '1B', subnivel: 'preparatoria' }, false, policy)).toBe('ambits')
    expect(educaEvaluation({ code: 'X', subnivel: 'inicial' }, false, policy)).toBe('ambits')
    expect(educaEvaluation({ code: '3B', subnivel: 'elemental' }, false, policy)).toBe('qualitative')
    expect(educaEvaluation({ code: '8B', subnivel: 'superior' }, true, policy)).toBe('qualitative')
    expect(educaEvaluation({ code: '8B', subnivel: 'superior' }, false, policy)).toBe('numeric')
  })
  it('envía la nota con recuperación y los decimales del año', () => {
    expect(educaGrade(6, 8, 'replace_if_higher')).toBe(8)
    expect(educaGrade(6, 8, 'average')).toBe(7)
    expect(educaGrade(7.899, null, 'average')).toBe(7.9)
    expect(educaGrade(7.899, null, 'average', { places: 2, method: 'truncate' } as never)).toBe(7.89)
    expect(educaGrade(null, 8, 'average')).toBeNull()
  })
})
