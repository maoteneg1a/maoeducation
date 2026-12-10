import type { GradesReportData } from '../api/reports.api'
import { gradeSummaryColumns } from './grade-columns'

type GradeRow = GradesReportData['students'][number]
type Column = { id: string; label: string; score: (row: GradeRow) => number | null | undefined }

export function courseGradeSheet(reports: GradesReportData[], wide: boolean) {
  const students = new Map<string, { name: string; dni?: string }>()
  const sources = reports.map(report => {
    const byStudent = new Map(report.students.map(row => {
      const { id, profile } = row.student
      students.set(id, { name: `${profile.lastName} ${profile.firstName}`.trim(), dni: profile.dni })
      return [id, row]
    }))
    const columns: Column[] = wide
      ? [
          ...report.insumos.flatMap(insumo => [
            ...insumo.activities.map(activity => ({
              id: activity.id,
              label: `${insumo.name} · ${activity.name} (/${Number(activity.maxScore)})`,
              score: (row: GradeRow) => row.grades[activity.id],
            })),
            { id: `insumo-${insumo.id}`, label: `Prom. ${insumo.name}`, score: (row: GradeRow) => row.summary.insumoAvgs.find(item => item.id === insumo.id)?.avg },
          ]),
          ...gradeSummaryColumns(report.assignment).map(column => ({
            id: column.key,
            label: column.label,
            score: (row: GradeRow) => row.summary[column.key],
          })),
        ]
      : [{ id: 'total', label: 'Promedio del período', score: row => row.summary.total }]
    return { id: report.assignment.id, name: report.assignment.subject.name, columns, byStudent }
  })

  return {
    groups: sources.map(({ id, name, columns }) => ({
      id,
      name,
      columns: columns.map(column => ({ id: `${id}-${column.id}`, label: column.label })),
    })),
    rows: [...students].sort(([, a], [, b]) => a.name.localeCompare(b.name, 'es')).map(([id, student]) => ({
      id,
      ...student,
      values: sources.flatMap(({ byStudent, columns }) => {
        const row = byStudent.get(id)
        return columns.map(column => row ? column.score(row) ?? null : null)
      }),
    })),
  }
}

export type CourseGradeSheet = ReturnType<typeof courseGradeSheet>
