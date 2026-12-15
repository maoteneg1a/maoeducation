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
  return {
    sheetName: chosen.sheetName,
    headerRow: chosen.row,
    columns: { firstName, lastName, fullName, dni: find('dni'), birthDate: find('birthDate') },
    gradeColumns: [],
    scale: null,
    confidence: mappedIdentity ? Math.min(0.98, 0.72 + chosen.score * 0.05) : 0.2,
    source: 'rules',
    warnings: mappedIdentity ? [] : ['No se identificó con seguridad la columna de estudiantes'],
  }
}
