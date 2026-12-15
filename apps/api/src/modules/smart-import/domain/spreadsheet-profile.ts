export interface SpreadsheetProfile {
  sheets: Array<{
    name: string
    rows: Array<Array<string | number | null>>
  }>
}

export interface SpreadsheetMapping {
  sheetName: string
  headerRow: number
  columns: {
    firstName: number | null
    lastName: number | null
    fullName: number | null
    dni: number | null
    birthDate: number | null
  }
  gradeColumns: Array<{ index: number; label: string; kind: 'activity' | 'project' | 'exam' | 'average' | 'unknown' }>
  scale: number | null
  confidence: number
  source: 'rules' | 'ai'
  warnings: string[]
}

function normalize(value: unknown): string {
  return String(value ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

const aliases = {
  firstName: ['nombres', 'nombre', 'primer nombre'],
  lastName: ['apellidos', 'apellido', 'primer apellido'],
  fullName: ['apellidos y nombres', 'nombres y apellidos', 'estudiante', 'nomina', 'alumno'],
  dni: ['cedula', 'ci', 'dni', 'identificacion', 'documento'],
  birthDate: ['fecha nacimiento', 'nacimiento', 'birthdate'],
} as const

function exactOrContains(header: string, values: readonly string[]): boolean {
  return values.some((value) => header === value || header.includes(value))
}

function gradeKind(header: string): SpreadsheetMapping['gradeColumns'][number]['kind'] {
  if (/(promedio|media|total|final|nota trimestral|nota parcial)/.test(header)) return 'average'
  if (/(proyecto|producto)/.test(header)) return 'project'
  if (/(examen|evaluacion|prueba)/.test(header)) return 'exam'
  if (/(actividad|tarea|leccion|trabajo|deber|taller|insumo|aporte)/.test(header)) return 'activity'
  return 'unknown'
}

/** Mapeo sin costo para formatos comunes; la IA solo interviene si queda ambiguo. */
export function mapSpreadsheetByRules(profile: SpreadsheetProfile): SpreadsheetMapping {
  let best: { sheetName: string; row: number; headers: string[]; score: number } | null = null
  for (const sheet of profile.sheets) {
    sheet.rows.slice(0, 12).forEach((row, rowIndex) => {
      const headers = row.map(normalize)
      const score = headers.reduce((total, header) => total + Object.values(aliases).filter((group) => exactOrContains(header, group)).length, 0)
      if (!best || score > best.score) best = { sheetName: sheet.name, row: rowIndex, headers, score }
    })
  }
  const chosen = best ?? { sheetName: profile.sheets[0]?.name ?? '', row: 0, headers: [], score: 0 }
  const find = (key: keyof typeof aliases) => {
    const index = chosen.headers.findIndex((header) => exactOrContains(header, aliases[key]))
    return index < 0 ? null : index
  }
  const firstName = find('firstName')
  const lastName = find('lastName')
  const fullName = find('fullName')
  const mappedIdentity = (firstName !== null && lastName !== null) || fullName !== null
  const chosenSheet = profile.sheets.find((sheet) => sheet.name === chosen.sheetName)
  const identityColumns = new Set([firstName, lastName, fullName, find('dni'), find('birthDate')].filter((value): value is number => value !== null))
  const gradeColumns = chosen.headers.flatMap((header, index) => {
    if (!header || identityColumns.has(index)) return []
    const values = (chosenSheet?.rows.slice(chosen.row + 1) ?? [])
      .map((row) => row[index])
      .filter((value): value is number => typeof value === 'number' && Number.isFinite(value))
    const populated = (chosenSheet?.rows.slice(chosen.row + 1) ?? []).filter((row) => row[index] !== null && row[index] !== '').length
    if (values.length === 0 || values.length < Math.max(1, Math.ceil(populated * 0.5))) return []
    return [{ index, label: String(chosenSheet?.rows[chosen.row]?.[index] ?? header).trim().slice(0, 200), kind: gradeKind(header) }]
  })
  const scores = gradeColumns
    .filter((column) => column.kind !== 'average')
    .flatMap((column) => (chosenSheet?.rows.slice(chosen.row + 1) ?? []).map((row) => row[column.index]))
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0)
  const highest = scores.length ? Math.max(...scores) : null
  const scale = highest === null ? null : highest <= 10 ? 10 : highest <= 20 ? 20 : highest <= 100 ? 100 : null
  return {
    sheetName: chosen.sheetName,
    headerRow: chosen.row,
    columns: { firstName, lastName, fullName, dni: find('dni'), birthDate: find('birthDate') },
    gradeColumns,
    scale,
    confidence: mappedIdentity ? Math.min(0.98, 0.72 + chosen.score * 0.05) : 0.2,
    source: 'rules',
    warnings: mappedIdentity ? [] : ['No se identificó con seguridad la columna de estudiantes'],
  }
}
