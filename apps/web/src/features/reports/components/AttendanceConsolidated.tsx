import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ClipboardList, FileSpreadsheet, Printer } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Label } from '@/shared/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { EmptyState } from '@/shared/components/feedback/empty-state'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { getErrorMessage } from '@/shared/lib/utils'
import {
  getAttendanceConsolidated,
  getAttendanceConsolidatedOptions,
  getAttendanceConsolidatedPdf,
  type AttendanceConsolidatedTotals,
} from '../api/reports.api'
import {
  ATTENDANCE_CONSOLIDATED_COLUMNS,
  attendanceConsolidatedCounts,
  exportAttendanceConsolidated,
} from '../lib/excel-export'

const allGrades = 'all'
const dateFormatter = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' })

function CountCells({ totals }: { totals: AttendanceConsolidatedTotals }) {
  return attendanceConsolidatedCounts(totals).map((count, index) => (
    <td key={ATTENDANCE_CONSOLIDATED_COLUMNS[index + 1]} className="border-l border-border/60 px-3 py-2 text-right tabular-nums sm:px-4">{count}</td>
  ))
}

export function AttendanceConsolidated() {
  const [yearId, setYearId] = useState('')
  const [periodId, setPeriodId] = useState('')
  const [levelId, setLevelId] = useState(allGrades)
  const [printing, setPrinting] = useState(false)
  const options = useQuery({
    queryKey: ['attendance-consolidated-options'],
    queryFn: getAttendanceConsolidatedOptions,
  })
  const years = options.data ?? []
  const year = years.find(item => item.id === yearId) ?? years[0]
  const periods = year?.academicPeriods ?? []
  const period = periods.find(item => item.id === periodId) ?? periods.find(item => item.isActive) ?? periods[0]

  const report = useQuery({
    queryKey: ['attendance-consolidated', period?.id, levelId],
    queryFn: () => getAttendanceConsolidated({
      periodId: period.id,
      levelId: levelId === allGrades ? undefined : levelId,
    }),
    enabled: !!period,
  })

  async function openPrintPdf() {
    if (!period || printing) return
    const preview = window.open('about:blank', '_blank')
    if (preview) {
      preview.opener = null
      preview.document.body.textContent = 'Generando PDF…'
    }
    setPrinting(true)
    try {
      const pdf = await getAttendanceConsolidatedPdf({ periodId: period.id, levelId: levelId === allGrades ? undefined : levelId })
      const url = URL.createObjectURL(pdf)
      if (preview && !preview.closed) {
        preview.location.replace(url)
      } else {
        const link = document.createElement('a')
        link.href = url
        link.download = 'consolidado-asistencia.pdf'
        link.click()
      }
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000)
    } catch (error) {
      preview?.close()
      toast.error(getErrorMessage(error))
    } finally {
      setPrinting(false)
    }
  }

  if (options.isPending) return <PageLoader />
  if (options.isError) return <p role="alert" className="text-sm text-destructive">{getErrorMessage(options.error)}</p>
  if (!year) return <EmptyState icon={ClipboardList} title="No hay grados disponibles para el consolidado" />

  const data = report.data
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full space-y-1.5 sm:w-44">
          <Label htmlFor="attendance-consolidated-year">Año lectivo</Label>
          <Select value={year.id} onValueChange={value => {
            setYearId(value)
            setPeriodId('')
            setLevelId(allGrades)
          }}>
            <SelectTrigger id="attendance-consolidated-year"><SelectValue /></SelectTrigger>
            <SelectContent>
              {years.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full space-y-1.5 sm:w-52">
          <Label htmlFor="attendance-consolidated-period">Período</Label>
          <Select value={period?.id ?? ''} onValueChange={setPeriodId} disabled={!periods.length}>
            <SelectTrigger id="attendance-consolidated-period"><SelectValue placeholder="Sin períodos" /></SelectTrigger>
            <SelectContent>
              {periods.map(item => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full space-y-1.5 sm:w-52">
          <Label htmlFor="attendance-consolidated-grade">Grado</Label>
          <Select value={levelId} onValueChange={setLevelId}>
            <SelectTrigger id="attendance-consolidated-grade"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={allGrades}>Todos los grados</SelectItem>
              {year.grades.map(grade => <SelectItem key={grade.id} value={grade.id}>{grade.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <Button variant="outline" disabled={!data?.grades.length} onClick={() => data && exportAttendanceConsolidated(data)}>
          <FileSpreadsheet className="mr-2 h-4 w-4" /> Exportar Excel
        </Button>
        <Button variant="outline" disabled={!data?.grades.length} loading={printing} onClick={openPrintPdf}>
          <Printer className="mr-2 h-4 w-4" /> Imprimir PDF
        </Button>
      </div>

      {!period && <EmptyState icon={ClipboardList} title="No hay períodos configurados para este año lectivo" />}
      {period && report.isPending && <PageLoader />}
      {report.isError && <p role="alert" className="text-sm text-destructive">{getErrorMessage(report.error)}</p>}
      {data && (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            {dateFormatter.format(new Date(data.period.startDate))} al {dateFormatter.format(new Date(data.period.endDate))}
            {' · '}Solo se cuentan días con registro. Asistidos incluye los días registrados con atraso.
          </p>
          {data.grades.map(grade => (
            <section key={grade.id} className="overflow-hidden rounded-xl border bg-card shadow-sm">
              <h3 className="border-b bg-muted/40 px-4 py-3 text-base font-semibold">{grade.name}</h3>
              <div className="overflow-x-auto">
                <table aria-label={`Consolidado de asistencia de ${grade.name}`} className="w-full border-collapse text-sm">
                  <thead className="bg-primary text-primary-foreground">
                    <tr>
                      {ATTENDANCE_CONSOLIDATED_COLUMNS.map((label, index) => (
                        <th key={label} scope="col" className={`whitespace-nowrap px-3 py-2.5 font-semibold sm:px-4 ${index === 0 ? 'w-full text-left' : 'border-l border-primary-foreground/20 text-right'}`}>{label}</th>
                      ))}
                    </tr>
                  </thead>
                  {grade.parallels.map(parallel => (
                    <tbody key={parallel.id}>
                      <tr className="border-t bg-muted">
                        <th scope="rowgroup" colSpan={ATTENDANCE_CONSOLIDATED_COLUMNS.length} className="px-4 py-2 text-left font-semibold">
                          Paralelo {parallel.name}
                        </th>
                      </tr>
                      {parallel.students.map(student => (
                        <tr key={student.id} className="border-t even:bg-muted/25 hover:bg-muted/50">
                          <th scope="row" className="min-w-44 px-4 py-2 text-left font-medium">{student.name}</th>
                          <CountCells totals={student} />
                        </tr>
                      ))}
                      {!parallel.students.length && (
                        <tr><td colSpan={ATTENDANCE_CONSOLIDATED_COLUMNS.length} className="px-3 py-2 text-muted-foreground">Sin estudiantes</td></tr>
                      )}
                    </tbody>
                  ))}
                  <tfoot className="border-t-2 border-primary/30 bg-primary/5 font-semibold">
                    <tr>
                      <th scope="row" className="px-4 py-2.5 text-left">Total del grado</th>
                      <CountCells totals={grade.totals} />
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          ))}
          {!data.grades.length && <EmptyState icon={ClipboardList} title="No hay grados disponibles para este período" />}
        </div>
      )}
    </div>
  )
}
