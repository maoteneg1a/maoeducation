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

  it('detecta actividades, promedios y escala sin convertir el promedio en actividad', () => {
    const result = mapSpreadsheetByRules({ sheets: [{ name: 'Notas', rows: [
      ['Nombres', 'Apellidos', 'Cédula', 'Tarea 1', 'Evaluación', 'Promedio'],
      ['TEXT_1_WORDS', 'TEXT_1_WORDS', 'ID_10_DIGITS', 8, 9.5, 8.75],
      ['TEXT_2_WORDS', 'TEXT_1_WORDS', 'ID_10_DIGITS', 7, 10, 8.5],
    ] }] })
    expect(result.gradeColumns).toEqual([
      { index: 3, label: 'Tarea 1', kind: 'activity' },
      { index: 4, label: 'Evaluación', kind: 'exam' },
      { index: 5, label: 'Promedio', kind: 'average' },
    ])
    expect(result.scale).toBe(10)
  })
})
