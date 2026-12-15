import { describe, expect, it } from 'vitest'
import { mapSpreadsheetByRules } from './spreadsheet-profile'

describe('mapSpreadsheetByRules', () => {
  it('encuentra una cabecera aunque existan títulos antes', () => {
    const result = mapSpreadsheetByRules({ sheets: [{ name: 'T2', rows: [
      ['UNIDAD EDUCATIVA', null, null],
      ['Segundo trimestre', null, null],
      ['Cédula', 'Apellidos y nombres', 'Promedio'],
      ['ID_10_DIGITS', 'TEXT_4_WORDS', 8.75],
    ] }] })
    expect(result.sheetName).toBe('T2')
    expect(result.headerRow).toBe(2)
    expect(result.columns.dni).toBe(0)
    expect(result.columns.fullName).toBe(1)
    expect(result.confidence).toBeGreaterThanOrEqual(0.85)
  })

  it('pide ayuda cuando no reconoce la identidad', () => {
    const result = mapSpreadsheetByRules({ sheets: [{ name: 'Datos', rows: [['Código', 'Persona'], ['ID_10_DIGITS', 'TEXT_4_WORDS']] }] })
    expect(result.confidence).toBeLessThan(0.85)
    expect(result.warnings).not.toHaveLength(0)
  })
})
