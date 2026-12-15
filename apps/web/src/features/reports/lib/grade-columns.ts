import type { GradeSummary, GradesReportData } from '../api/reports.api'

type SummaryColumn = {
  id: string
  value: (summary: GradeSummary) => number | null | undefined
  label: string
  kind: 'component' | 'formative' | 'summative' | 'total'
}

/** Presenta los resultados del motor de notas sin duplicar la sumativa de un solo componente. */
export function gradeSummaryColumns(assignment: GradesReportData['assignment']): SummaryColumn[] {
  const sum = assignment.examWeight
  const project = assignment.projectWeight ?? sum / 2
  const exam = sum - project
  const hasBoth = project > 0 && exam > 0
  const columns: SummaryColumn[] = []

  if (hasBoth) {
    columns.push(
      { id: 'proyectoAvg', value: summary => summary.proyectoAvg, label: `Proyecto (${project} %)`, kind: 'component' },
      { id: 'examenAvg', value: summary => summary.examenAvg, label: `Examen (${exam} %)`, kind: 'component' },
    )
  }

  columns.push({ id: 'insumosBase', value: summary => summary.insumosBase, label: `Promedio formativa (${100 - sum} %)`, kind: 'formative' })
  if (sum > 0) {
    const component = hasBoth ? '' : project > 0 ? 'Proyecto · ' : 'Examen · '
    columns.push({ id: 'summativeAvg', value: summary => summary.summativeAvg, label: `Promedio sumativa (${component}${sum} %)`, kind: 'summative' })
  }
  if (sum < 100) {
    columns.push({
      id: 'formativeContribution',
      value: summary => summary.weightedContributions?.formative,
      label: `Aporte formativa (${100 - sum} %)`,
      kind: 'formative',
    })
  }
  if (sum > 0) {
    columns.push({
      id: 'summativeContribution',
      value: summary => summary.weightedContributions?.summative,
      label: `Aporte sumativa (${sum} %)`,
      kind: 'summative',
    })
  }
  columns.push({ id: 'total', value: summary => summary.total, label: 'Promedio del período', kind: 'total' })
  return columns
}
