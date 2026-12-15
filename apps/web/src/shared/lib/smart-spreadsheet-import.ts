import * as XLSX from 'xlsx'
import { apiPost } from './api-client'

export interface SpreadsheetMapping {
  sheetName: string
  headerRow: number
  columns: { firstName: number | null; lastName: number | null; fullName: number | null; dni: number | null; birthDate: number | null }
  gradeColumns: Array<{ index: number; label: string; kind: 'activity' | 'project' | 'exam' | 'average' | 'unknown' }>
  scale: number | null
  confidence: number
  source: 'rules' | 'ai'
  warnings: string[]
}

const EDUCATION_TERMS = /(?:nombre|apellido|estudiante|alumno|nomina|cedula|dni|ident|fecha|nacimiento|actividad|tarea|leccion|proyecto|evaluacion|examen|promedio|nota|curso|paralelo|trimestre|insumo)/i

function anonymousCell(value: unknown, preserveHeader: boolean): string | number | null {
  if (value == null || value === '') return null
  if (typeof value === 'number') return value
  if (value instanceof Date) return 'DATE'
  const text = String(value).trim().slice(0, 80)
  if (preserveHeader || EDUCATION_TERMS.test(text)) return text
  if (/^\d{6,20}$/.test(text.replace(/\s/g, ''))) return `ID_${text.replace(/\s/g, '').length}_DIGITS`
  if (/^-?\d+(?:[.,]\d+)?$/.test(text)) return Number(text.replace(',', '.'))
  const words = text.split(/\s+/).length
  return `TEXT_${Math.min(words, 9)}_WORDS`
}

/** Envía solo una representación pequeña y anonimizada; el archivo no sale del navegador. */
export function spreadsheetProfile(workbook: XLSX.WorkBook) {
  return {
    sheets: workbook.SheetNames.slice(0, 10).map((name) => {
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(workbook.Sheets[name], { header: 1, defval: null, raw: true }).slice(0, 20)
      const headerRow = matrix.slice(0, 12).reduce((best, row, index) => {
        const score = row.filter((cell) => EDUCATION_TERMS.test(String(cell ?? ''))).length
        return score > best.score ? { index, score } : best
      }, { index: 0, score: -1 })
      return { name, rows: matrix.map((row, rowIndex) => row.slice(0, 100).map((cell) => anonymousCell(cell, rowIndex === headerRow.index))) }
    }),
  }
}

export function analyzeSpreadsheet(workbook: XLSX.WorkBook) {
  return apiPost<SpreadsheetMapping>('smart-import/analyze', spreadsheetProfile(workbook), { timeout: 25_000 })
}

export function splitFullName(value: unknown, header: unknown): { firstName: string; lastName: string } {
  const parts = String(value ?? '').trim().split(/\s+/).filter(Boolean)
  if (parts.length < 2) return { firstName: parts[0] ?? '', lastName: '' }
  const middle = Math.ceil(parts.length / 2)
  const lastNamesFirst = /apellido.*nombre/i.test(String(header ?? ''))
  return lastNamesFirst
    ? { lastName: parts.slice(0, middle).join(' '), firstName: parts.slice(middle).join(' ') }
    : { firstName: parts.slice(0, middle).join(' '), lastName: parts.slice(middle).join(' ') }
}
