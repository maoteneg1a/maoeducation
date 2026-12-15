import { useId, useRef, useState } from 'react'
import { useQueries, useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { BarChart2, FileSpreadsheet } from 'lucide-react'
import { toast } from 'sonner'
import { academicKeys, useAcademicYears, usePeriods } from '@/features/academic/hooks/useAcademic'
import { academicApi } from '@/features/academic/api/academic.api'
import { Button } from '@/shared/components/ui/button'
import { PrintPdfButton } from '@/shared/components/ui/print-pdf-button'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { EmptyState } from '@/shared/components/feedback/empty-state'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { useAsyncAction } from '@/shared/hooks/useAsyncAction'
import { institutionLogoSource } from '@/shared/lib/institution-logo'
import { printTableReport } from '@/shared/lib/print-table-report'
import { cn, getErrorMessage } from '@/shared/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { getGradesReport } from '../api/reports.api'
import { courseGradeSheet } from '../lib/course-grade-sheet'

const ALL_SUBJECTS = 'all'
const subjectDivider = 'border-l border-l-slate-400/70 dark:border-l-slate-500'
const columnColors = {
  activity: { header: 'bg-muted font-medium', cell: 'group-hover:bg-muted/40' },
  average: { header: 'bg-slate-200 font-medium dark:bg-slate-800', cell: 'bg-muted/40 group-hover:bg-muted' },
  component: {
    header: 'bg-violet-100 font-medium text-violet-950 dark:bg-violet-950 dark:text-violet-100',
    cell: 'bg-violet-50 group-hover:bg-violet-100 dark:bg-violet-950/60 dark:text-violet-100 dark:group-hover:bg-violet-950',
  },
  formative: {
    header: 'bg-teal-100 font-semibold text-teal-950 dark:bg-teal-950 dark:text-teal-100',
    cell: 'bg-teal-50 font-medium group-hover:bg-teal-100 dark:bg-teal-950/60 dark:text-teal-100 dark:group-hover:bg-teal-950',
  },
  summative: {
    header: 'bg-amber-100 font-semibold text-amber-950 dark:bg-amber-950 dark:text-amber-100',
    cell: 'bg-amber-50 font-medium group-hover:bg-amber-100 dark:bg-amber-950/60 dark:text-amber-100 dark:group-hover:bg-amber-950',
  },
  total: {
    header: 'bg-sky-100 font-semibold text-sky-950 dark:bg-sky-950 dark:text-sky-100',
    cell: 'bg-sky-50 font-semibold text-sky-950 group-hover:bg-sky-100 dark:bg-sky-950/60 dark:text-sky-100 dark:group-hover:bg-sky-950',
  },
}

export function CourseGradesReport({ startBySubject = false }: { startBySubject?: boolean }) {
  const id = useId()
  const downloads = useAsyncAction()
  const [params] = useSearchParams()
  const institution = useAuthStore(state => state.user?.institution)
  const logoSource = institutionLogoSource(institution?.branding?.logoUrl)
  const tutorParallels = useAuthStore(state => state.user?.tutorParallelIds)
  const years = useAcademicYears()
  const [yearChoice, setYear] = useState(params.get('yearId') ?? '')
  const [parallelChoice, setParallel] = useState(params.get('parallelId') ?? '')
  const [periodChoice, setPeriod] = useState(params.get('periodId') ?? '')
  const [subjectChoice, setSubject] = useState(params.get('assignmentId') ?? '')
  const [wide, setWide] = useState(true)
  const table = useRef<HTMLTableElement>(null)

  const year = years.data?.find(item => item.id === yearChoice) ?? years.data?.find(item => item.isActive) ?? years.data?.[0]
  const assignmentFilter = { academicYearId: year?.id ?? '', scope: 'consultable' }
  const assignmentQuery = useQuery({
    queryKey: academicKeys.assignments(assignmentFilter),
    queryFn: () => academicApi.getAssignments(assignmentFilter),
    enabled: !!year,
  })
  const periods = usePeriods(year?.id ?? '')
  const assignments = (assignmentQuery.data ?? []).filter(item => item.academicYearId === year?.id && item.isActive)
  const parallels = new Map(assignments.map(item => [item.parallelId, item.parallel?.level
    ? `${item.parallel.level.name} ${item.parallel.name}`
    : item.parallelName ?? 'Curso']))
  const linkedParallel = assignments.find(item => item.id === subjectChoice)?.parallelId
  const parallelId = parallels.has(parallelChoice) ? parallelChoice
    : linkedParallel ?? tutorParallels?.find(item => parallels.has(item)) ?? parallels.keys().next().value
  const subjectOptions = assignments.filter(item => item.parallelId === parallelId)
  const subjectId = subjectChoice === ALL_SUBJECTS || subjectOptions.some(item => item.id === subjectChoice)
    ? subjectChoice : startBySubject ? subjectOptions[0]?.id ?? ALL_SUBJECTS : ALL_SUBJECTS
  const selectedAssignments = subjectId === ALL_SUBJECTS ? subjectOptions : subjectOptions.filter(item => item.id === subjectId)
  const period = periods.data?.find(item => item.id === periodChoice) ?? periods.data?.find(item => item.isActive) ?? periods.data?.[0]
  const reports = useQueries({
    queries: period ? selectedAssignments.map(item => ({
      queryKey: ['grades-grid', item.id, period.id],
      queryFn: () => getGradesReport({ courseAssignmentId: item.id, periodId: period.id }),
    })) : [],
  })
  const pending = reports.some(report => report.isPending)
  const failed = reports.filter(report => report.isError)
  const canShow = reports.length > 0 && reports.every(report => report.isSuccess)
  const title = wide ? 'Sábana completa de calificaciones' : 'Consolidado de calificaciones'
  const context = [parallels.get(parallelId ?? '') ?? '', period?.name ?? '']
  const academicYear = year?.name ?? ''
  const sheet = canShow ? courseGradeSheet(reports.flatMap(report => report.data ? [report.data] : []), wide) : null

  const columns = sheet?.groups.flatMap((group, groupIndex) =>
    group.columns.map((column, columnIndex) => ({
      ...column,
      startsSubject: groupIndex > 0 && columnIndex === 0,
    })),
  ) ?? []

  if (years.isPending || (year && (assignmentQuery.isPending || periods.isPending))) return <PageLoader />
  const optionError = years.error ?? (year ? assignmentQuery.error ?? periods.error : null)
  if (optionError) return <p role="alert" className="text-sm text-destructive">{getErrorMessage(optionError)}</p>

  function print() {
    if (!table.current || !printTableReport({
      table: table.current, title, institution: institution?.name, context,
      letterhead: { logoSource, academicYear },
    })) {
      toast.error('Permite abrir ventanas emergentes para imprimir el reporte.')
    }
  }

  function changeYear(value: string) {
    setYear(value)
    setParallel('')
    setPeriod('')
    setSubject('')
  }

  return (
    <section className="space-y-3" aria-label="Reporte de calificaciones">
      <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
        <div className="min-w-0 sm:w-44">
          <label htmlFor={`${id}-year`} className="text-xs font-medium">Año lectivo</label>
          <Select value={year?.id ?? ''} onValueChange={changeYear}>
            <SelectTrigger id={`${id}-year`}><SelectValue placeholder="Año lectivo" /></SelectTrigger>
            <SelectContent>{years.data?.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="min-w-0 sm:w-52">
          <label htmlFor={`${id}-period`} className="text-xs font-medium">Período</label>
          <Select value={period?.id ?? ''} onValueChange={setPeriod}>
            <SelectTrigger id={`${id}-period`}><SelectValue placeholder="Período" /></SelectTrigger>
            <SelectContent>{periods.data?.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="min-w-0 sm:w-56">
          <label htmlFor={`${id}-parallel`} className="text-xs font-medium">Grado y paralelo</label>
          <Select value={parallelId ?? ''} onValueChange={value => { setParallel(value); setSubject(ALL_SUBJECTS) }}>
            <SelectTrigger id={`${id}-parallel`}><SelectValue placeholder="Curso" /></SelectTrigger>
            <SelectContent>{[...parallels].map(([value, name]) => <SelectItem key={value} value={value}>{name}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="min-w-0 sm:w-56">
          <label htmlFor={`${id}-subject`} className="text-xs font-medium">Materia</label>
          <Select value={subjectId} onValueChange={setSubject}>
            <SelectTrigger id={`${id}-subject`}><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL_SUBJECTS}>Todas las disponibles</SelectItem>
              {subjectOptions.map(item => <SelectItem key={item.id} value={item.id}>{item.subject?.name ?? item.subjectName ?? 'Materia'}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Vista del reporte">
          <Button type="button" size="sm" variant={wide ? 'ghost' : 'secondary'} aria-pressed={!wide} onClick={() => setWide(false)}>Consolidado</Button>
          <Button type="button" size="sm" variant={wide ? 'secondary' : 'ghost'} aria-pressed={wide} onClick={() => setWide(true)}>Sábana completa</Button>
        </div>
        {sheet && sheet.rows.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              loading={downloads.isPending('excel')}
              onClick={() => downloads.run('excel', async () => {
                try {
                  const { exportCourseGradeSheet } = await import('../lib/course-grade-excel')
                  await exportCourseGradeSheet(sheet, {
                    title, institution: institution?.name, logoSource, academicYear, context,
                  })
                } catch (error) {
                  toast.error(getErrorMessage(error))
                }
              })}
            >
              <FileSpreadsheet className="h-4 w-4" /> Descargar Excel
            </Button>
            <PrintPdfButton onClick={print} />
          </div>
        )}
      </div>

      {sheet?.hasUnweightedTotals && (
        <p className="text-xs text-muted-foreground">Los aportes quedan en blanco en las filas donde todavía no se aplica la ponderación.</p>
      )}

      {failed.length > 0 ? (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-destructive">No se pudo cargar el reporte completo. {getErrorMessage(failed[0].error)}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => failed.forEach(report => void report.refetch())}>Reintentar</Button>
        </div>
      ) : pending ? <PageLoader /> : sheet?.rows.length ? (
        <div role="region" tabIndex={0} aria-label={title} className="max-h-[65dvh] overflow-auto rounded-lg border focus-visible:ring-2 focus-visible:ring-ring">
          <table ref={table} className="w-full border-separate border-spacing-0 text-xs">
            <thead className="sticky top-0 z-20">
              <tr>
                <th scope="col" rowSpan={wide ? 2 : 1} className="sticky left-0 z-10 w-36 min-w-36 border-b border-r bg-muted px-2 py-2 text-left sm:w-52 sm:min-w-52">Estudiante</th>
                {sheet.groups.map((group, index) => (
                  <th
                    key={group.id}
                    scope={wide ? 'colgroup' : 'col'}
                    colSpan={group.columns.length}
                    className={cn(
                      'border-b border-r px-2 py-1.5 text-left font-semibold last:border-r-0',
                      wide ? 'bg-muted' : columnColors.total.header,
                      index > 0 && subjectDivider,
                    )}
                  >
                    <span className="sticky left-[9.5rem] sm:left-[13.5rem]">{group.name}</span>
                  </th>
                ))}
              </tr>
              {wide && (
                <tr>{columns.map(column => (
                  <th key={column.id} scope="col" className={cn(
                    'min-w-24 border-b border-r px-2 py-1.5 last:border-r-0',
                    columnColors[column.kind].header,
                    column.startsSubject && subjectDivider,
                  )}>{column.label}</th>
                ))}</tr>
              )}
            </thead>
            <tbody>
              {sheet.rows.map(row => (
                <tr key={row.id} className="group">
                  <th scope="row" className="sticky left-0 z-10 border-b border-r bg-background px-2 py-1.5 text-left font-medium [overflow-wrap:anywhere] group-hover:bg-muted">{row.name}</th>
                  {columns.map((column, index) => {
                    const value = row.values[index]
                    return (
                      <td key={column.id} className={cn(
                        'border-b border-r px-2 py-1.5 text-center tabular-nums last:border-r-0',
                        columnColors[column.kind].cell,
                        column.startsSubject && subjectDivider,
                        value == null && 'text-muted-foreground',
                      )}>{value?.toFixed(2) ?? '—'}</td>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyState icon={BarChart2} title={!parallelId ? 'Sin cursos disponibles' : !period ? 'Sin períodos disponibles' : 'Sin estudiantes en el curso'} />
      )}
    </section>
  )
}
