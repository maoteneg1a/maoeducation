import type { GradesReportData } from '../api/reports.api'
import { gradeSummaryColumns } from './grade-columns'

export type CourseGradeColumnKind = 'activity' | 'average' | 'component' | 'formative' | 'summative' | 'total'

type GradeRow = GradesReportData['students'][number]
type Column = {
  id: string
  label: string
  kind: CourseGradeColumnKind
  score: (row: GradeRow) => number | null | undefined
}

export function courseGradeSheet(reports: GradesReportData[], wide: boolean) {
  const students = new Map<string, { name: string; dni?: string }>()
  const sources = reports.map(report => {
    const reportedAverages = new Set(report.students.flatMap(row =>
      row.summary.insumoAvgs.filter(item => item.avg != null).map(item => item.id),
    ))
    const byStudent = new Map(report.students.map(row => {
      const { id, profile } = row.student
      students.set(id, { name: `${profile.lastName} ${profile.firstName}`.trim(), dni: profile.dni })
      return [id, row]
    }))
    const columns: Column[] = wide
      ? [
          ...report.insumos.flatMap<Column>(insumo => [
            ...insumo.activities.map<Column>(activity => ({
              id: activity.id,
              kind: ['exam', 'project'].includes(activity.activityType.code) ? 'component' : 'activity',
              label: insumo.id === 'no-insumo' && activity.activityType.code === 'project'
                ? `${activity.name} (/${Number(activity.maxScore)})`
                : `${insumo.name} · ${activity.name} (/${Number(activity.maxScore)})`,
              score: (row: GradeRow) => row.grades[activity.id],
            })),
            ...(insumo.activities.some(activity => !['exam', 'project'].includes(activity.activityType.code)) || reportedAverages.has(insumo.id)
              ? [{
                  id: `insumo-${insumo.id}`,
                  kind: 'average' as const,
                  label: `Prom. ${insumo.name}`,
                  score: (row: GradeRow) => row.summary.insumoAvgs.find(item => item.id === insumo.id)?.avg,
                }]
              : []),
          ]),
          ...gradeSummaryColumns(report.assignment).map<Column>(column => ({
            id: column.id,
            kind: column.kind,
            label: column.label,
            score: (row: GradeRow) => column.value(row.summary),
          })),
        ]
      : [{ id: 'total', kind: 'total', label: 'Promedio del período', score: row => row.summary.total }]
    return { id: report.assignment.id, name: report.assignment.subject.name, columns, byStudent }
  })

  return {
    wide,
    hasUnweightedTotals: wide && reports.some(report => report.students.some(({ summary }) =>
      summary.total != null && summary.weightedContributions?.formative === null && summary.weightedContributions.summative === null,
    )),
    groups: sources.map(({ id, name, columns }) => ({
      id,
      name,
      columns: columns.map(({ id: columnId, label, kind }) => ({ id: `${id}-${columnId}`, label, kind })),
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
