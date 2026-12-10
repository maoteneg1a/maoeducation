import { comparePersonNames } from '@/shared/lib/person-name'
import { PreparatoryGrades } from '@/features/preparatoria/PreparatoryGrades'
import { StudentName } from '../components/StudentName'
import * as React from 'react'
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { DndContext, PointerSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent, type DragOverEvent, type DragStartEvent } from '@dnd-kit/core'
import { CSS } from '@dnd-kit/utilities'
import { toast } from 'sonner'
import { Link, useSearchParams } from 'react-router-dom'
import { Save, GraduationCap, BarChart3, Settings2, ExternalLink, CheckCheck, Keyboard, Plus, Pencil, Trash2, GripVertical, ChevronRight, ChevronDown, Ellipsis } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { PrintPdfButton } from '@/shared/components/ui/print-pdf-button'
import { Input } from '@/shared/components/ui/input'
import { Checkbox } from '@/shared/components/ui/checkbox'
import { Badge } from '@/shared/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/components/ui/dialog'
import { confirmDialog } from '@/shared/components/ui/confirm-dialog'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/shared/components/ui/dropdown-menu'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/shared/components/ui/table'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { EmptyState } from '@/shared/components/feedback/empty-state'
import { getErrorMessage, cn } from '@/shared/lib/utils'
import { printTableReport } from '@/shared/lib/print-table-report'
import { activitiesApi, type StudentGrade, type GradeInput, type GradeStatus } from '@/features/activities/api/activities.api'
import type { useTeacherDefaults } from '@/features/academic/hooks/useTeacherDefaults'
import { getGradesReport, getMyGrades, type GradesReportData, type MyGradesSubject } from '@/features/reports/api/reports.api'
import { useGuardianStudentId } from '@/features/guardian/components/ChildSwitcher'
import { academicApi, type AcademicPeriod } from '@/features/academic/api/academic.api'
import { normativeApi } from '@/features/normative/api/normative.api'
import { usePermissions } from '@/shared/hooks/usePermissions'
import { useGradingConfig } from '@/features/settings/hooks/useSettings'
import { useUnsavedChanges } from '@/shared/hooks/useUnsavedChanges'
import { useAuthStore } from '@/store/auth.store'

// ---- Query keys ----
const gradeKeys = {
  byActivity: (activityId: string) => ['grades', 'activity', activityId] as const,
  summary: (cid: string, pid: string) => ['grades', 'summary', cid, pid] as const,
}
const PERIOD_PROJECT_GROUP = '__period_project_group__'

function useGradesByActivity(activityId: string) {
  return useQuery({
    queryKey: gradeKeys.byActivity(activityId),
    queryFn: () => activitiesApi.getGradesByActivity(activityId),
    enabled: !!activityId && activityId !== PERIOD_PROJECT_GROUP,
  })
}

function useGradesSummary(courseAssignmentId: string, periodId: string) {
  return useQuery({
    queryKey: gradeKeys.summary(courseAssignmentId, periodId),
    queryFn: () => activitiesApi.getGradesSummary(courseAssignmentId, periodId),
    enabled: !!courseAssignmentId && !!periodId,
  })
}

function useBulkSaveGrades() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (grades: GradeInput[]) => activitiesApi.bulkSaveGrades(grades),
    onSuccess: () => {
      qc.invalidateQueries({ predicate: (query) => /grade|report|reinforcement|early-alert|dossier/i.test(String(query.queryKey[0])) })
      toast.success('Notas guardadas correctamente')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
}

// ---- Tabs ----
type Tab = 'entry' | 'manual' | 'summary'
const SHOW_MANUAL_GRADE_ENTRY = false

// ---- Grade Row Component ----
const STATUS_OPTIONS: Array<{ value: GradeStatus; label: string }> = [
  { value: 'entregado', label: 'Entregado' },
  { value: 'no_realizado', label: 'No realizado' },
  { value: 'atrasado', label: 'Atrasado' },
  { value: 'excusado', label: 'Excusado' },
]

interface GradeRowProps {
  grade: StudentGrade
  maxScore: number
  localScore: number | null | undefined
  localStatus: GradeStatus | undefined
  localReinforcementScore: number | null | undefined
  reinforcementEnabled: boolean
  reinforcementMode: 'replace' | 'average'
  /** El año de la actividad usa el Acuerdo 2026-00082-A: la nota final la calcula el servidor (topes y mejora). */
  agreementActive: boolean
  isModified: boolean
  rowIndex: number
  onChange: (studentId: string, value: number | null) => void
  /** Pegar una columna (Excel/Sheets) desde esta fila hacia abajo. */
  onPasteColumn: (rowIndex: number, values: string[]) => void
  onStatusChange: (studentId: string, status: GradeStatus) => void
  onReinforcementChange: (studentId: string, value: number | null) => void
}

/** Enter/↓ baja a la siguiente nota, ↑ sube — como en una hoja de cálculo. */
function navigateGradeColumn(event: React.KeyboardEvent<HTMLInputElement>, rowIndex: number, column: 'score' | 'improvement') {
  if (!['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) return
  event.preventDefault()
  const direction = event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey) ? -1 : 1
  const inputs = Array.from(document.querySelectorAll<HTMLInputElement>(`input[data-grade-column="${column}"]:not(:disabled)`))
  const ordered = direction === 1 ? inputs : inputs.reverse()
  const target = ordered.find((input) => direction * (Number(input.dataset.gradeRow) - rowIndex) > 0)
  target?.focus()
  target?.select()
}

const AGREEMENT_MODE_LABEL: Record<string, string> = {
  agreement_formative: 'Mejora individual',
  agreement_direct: 'Mejora directa',
  agreement_with_reinforcement: 'Mejora con refuerzo',
}

function GradeRow({ grade, maxScore, localScore, localStatus, localReinforcementScore, reinforcementEnabled, reinforcementMode, agreementActive, isModified, rowIndex, onChange, onPasteColumn, onStatusChange, onReinforcementChange }: GradeRowProps) {
  const rawDisplayScore = localScore !== undefined ? localScore : grade.score
  const rawReinforcementScore = localReinforcementScore !== undefined ? localReinforcementScore : grade.reinforcementScore
  const displayScore = rawDisplayScore == null ? null : Number(rawDisplayScore)
  const reinforcementScore = rawReinforcementScore == null ? null : Number(rawReinforcementScore)
  // Con el acuerdo, la nota final (promedio con tope o mejora sumativa) la calcula el servidor:
  // se muestra la guardada si no hubo cambios locales; si los hay, se recalcula al guardar.
  const storedAgreementMode = !!grade.reinforcementMode?.startsWith('agreement_')
  const touched = localScore !== undefined || localReinforcementScore !== undefined
  const pendingServerCalc = (agreementActive || storedAgreementMode) && touched && displayScore != null && reinforcementScore != null
  const effectiveScore = storedAgreementMode && !touched
    ? grade.effectiveScore
    : displayScore == null || reinforcementScore == null
      ? displayScore
      : reinforcementMode === 'average'
        ? Math.max(displayScore, (displayScore + reinforcementScore) / 2)
        : Math.max(displayScore, reinforcementScore)
  const status = localStatus ?? grade.status
  // El puntaje solo se edita cuando hubo entrega (a tiempo o tarde).
  const scoreEditable = !grade.closedPlanId && (status === 'entregado' || status === 'atrasado')
  const outOfRange = displayScore != null && (Number.isNaN(displayScore) || displayScore < 0 || displayScore > maxScore)

  return (
    <TableRow className={cn(isModified && 'bg-amber-50/50')}>
      <TableCell className="font-medium">{grade.studentName}</TableCell>
      <TableCell>
        <div className="flex items-center gap-2">
          <Input
            type="number"
            min={0}
            max={maxScore}
            step={0.01}
            inputMode="decimal"
            pattern="[0-9]*[.,]?[0-9]*"
            disabled={!scoreEditable}
            data-grade-row={rowIndex}
            data-grade-column="score"
            aria-label={`Nota de ${grade.studentName}`}
            aria-invalid={outOfRange || undefined}
            value={status === 'excusado' ? '' : displayScore ?? ''}
            onChange={(e) => {
              const val = e.target.value === '' ? null : parseFloat(e.target.value.replace(',', '.'))
              onChange(grade.studentId, val)
            }}
            onKeyDown={(event) => navigateGradeColumn(event, rowIndex, 'score')}
            onPaste={(e) => {
              const text = e.clipboardData.getData('text')
              const values = text.split(/\r?\n/).map((v) => v.trim()).filter((v, i, arr) => v !== '' || i < arr.length - 1)
              if (values.length > 1) {
                e.preventDefault()
                onPasteColumn(rowIndex, values)
              }
            }}
            className={cn(
              'w-20 text-center text-base md:w-24 md:text-sm',
              isModified && 'border-amber-400 focus-visible:ring-amber-400',
              outOfRange && 'border-destructive focus-visible:ring-destructive',
              !scoreEditable && 'bg-muted text-muted-foreground',
            )}
            placeholder={status === 'excusado' ? 'Exc.' : '—'}
          />
          <span className="text-xs text-muted-foreground">/ {maxScore}</span>
        </div>
        {outOfRange && <p className="mt-1 text-[11px] text-destructive">Debe estar entre 0 y {maxScore}</p>}
      </TableCell>
      {reinforcementEnabled && (
        <TableCell>
          <div className="flex items-center gap-2">
            <Input
              type="number"
              min={0}
              max={maxScore}
              step={0.01}
              disabled={!!grade.closedPlanId}
              inputMode="decimal"
              data-grade-row={rowIndex}
              data-grade-column="improvement"
              aria-label={`Mejora individual de ${grade.studentName}`}
              onKeyDown={(event) => navigateGradeColumn(event, rowIndex, 'improvement')}
              value={reinforcementScore ?? ''}
              onChange={(e) => onReinforcementChange(
                grade.studentId,
                e.target.value === '' ? null : Number(e.target.value),
              )}
              className="w-20 text-center md:w-24"
              placeholder="—"
            />
            <span className="text-xs text-muted-foreground">/ {maxScore}</span>
          </div>
        </TableCell>
      )}
      {reinforcementEnabled && (
        <TableCell className="font-semibold tabular-nums">
          {pendingServerCalc
            ? <span className="text-xs font-normal text-muted-foreground">Se calcula al guardar</span>
            : effectiveScore == null ? '—' : Number(effectiveScore).toFixed(2)}
          {!touched && grade.reinforcementMode && AGREEMENT_MODE_LABEL[grade.reinforcementMode] && (
            <div className="text-[10px] font-normal text-muted-foreground">{AGREEMENT_MODE_LABEL[grade.reinforcementMode]}</div>
          )}
        </TableCell>
      )}
      <TableCell>
        <Select disabled={!!grade.closedPlanId} value={status} onValueChange={(v) => onStatusChange(grade.studentId, v as GradeStatus)}>
          <SelectTrigger className="h-8 w-36 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value} className="text-xs">{o.label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </TableCell>
      <TableCell>
        {grade.closedPlanId && <Button asChild size="sm" variant="outline"><Link to={`/refuerzo/casos/${grade.closedPlanId}?correction=1`}>Corregir notas</Link></Button>}
        {isModified && (
          <Badge variant="warning" className="text-xs">
            Modificado
          </Badge>
        )}
      </TableCell>
    </TableRow>
  )
}

// ---- Grades Grid (Excel-like) ----

function scoreColor(score: number | null | undefined, max: number) {
  if (score == null) return 'text-muted-foreground'
  const pct = score / max
  if (pct >= 0.9) return 'text-emerald-700 font-semibold'
  if (pct >= 0.7) return 'text-blue-700'
  if (pct >= 0.5) return 'text-amber-600'
  return 'text-red-600 font-semibold'
}

const gradeReportScroll = 'gradebook-scroll max-h-[65dvh] w-full min-w-0 touch-auto overflow-auto rounded-lg border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'
const reportStudentHeading = 'sticky left-0 z-10 w-32 min-w-32 max-w-32 border border-border bg-muted px-2 py-2 text-left font-semibold sm:w-52 sm:min-w-52 sm:max-w-52 sm:px-3'
const reportStudentCell = 'sticky left-0 z-10 w-32 min-w-32 max-w-32 border border-r-2 border-border bg-background px-2 py-1.5 text-left sm:w-52 sm:min-w-52 sm:max-w-52 sm:px-3'

function ReportStudentName({ lastName, firstName }: { lastName: string; firstName: string }) {
  return (
    <div className="text-[11px] leading-tight [overflow-wrap:anywhere] sm:text-xs" data-print-text={`${lastName} ${firstName}`}>
      <span className="block font-medium">{lastName}</span>
      <span className="block text-muted-foreground">{firstName}</span>
    </div>
  )
}

function GradeReportView({ wide, annual, onChange }: { wide: boolean; annual?: boolean; onChange: (wide: boolean) => void }) {
  return (
    <div className="inline-flex rounded-md border text-xs" role="group" aria-label="Vista de calificaciones">
      <button
        type="button"
        aria-pressed={!wide}
        className={cn('rounded-l-md px-3 py-2 font-medium', !wide ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
        onClick={() => onChange(false)}
      >
        Consolidado
      </button>
      <button
        type="button"
        aria-pressed={wide}
        className={cn('rounded-r-md border-l px-3 py-2 font-medium', wide ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}
        onClick={() => onChange(true)}
      >
        {annual ? 'Sábana anual' : 'Sábana'}
      </button>
    </div>
  )
}

function GradeReportPrint({ assignment, period, wide, report, disabled }: {
  assignment: GradesReportData['assignment']
  period: string
  wide: boolean
  report: React.RefObject<HTMLDivElement>
  disabled?: boolean
}) {
  const institution = useAuthStore(state => state.user?.institution?.name)
  const title = wide ? 'Sábana de calificaciones' : 'Consolidado de calificaciones'
  return (
    <PrintPdfButton disabled={disabled} onClick={() => {
      const table = report.current?.querySelector('table')
      if (!table) {
        toast.info('No hay calificaciones para imprimir en esta vista')
        return
      }
      const opened = printTableReport({
        table,
        title,
        institution,
        context: [
          assignment.subject.name,
          `${assignment.parallel.level.name} ${assignment.parallel.name}`,
          period,
          assignment.academicYear.name,
        ],
      })
      if (!opened) toast.error('Permite abrir la vista de impresión para generar el PDF')
    }} />
  )
}

function GradesGrid({ data }: { data: GradesReportData }) {
  const { data: gradingConfig } = useGradingConfig()
  const gradingScaleMax = gradingConfig?.gradingScaleMax ?? 10
  const { students } = data
  const insumos = data.insumos.filter(insumo => insumo.activities.length > 0)
  const allActivities = insumos.flatMap((ins) => ins.activities.map((a) => ({ ...a, insumoName: ins.name })))

  if (allActivities.length === 0) {
    return (
      <EmptyState icon={BarChart3} title="Sin actividades" description="No hay actividades publicadas en este período" />
    )
  }

  return (
    <div className={gradeReportScroll} role="region" aria-label="Tabla de calificaciones" tabIndex={0}>
      <table className="text-sm border-collapse w-full">
        <thead className="sticky top-0 z-20 bg-muted">
          {/* Row 1: Insumo headers */}
          <tr className="bg-muted/60">
            <th className={reportStudentHeading}>
              Estudiante
            </th>
            {insumos.map((ins) => (
              <th
                key={ins.id}
                colSpan={ins.activities.length + 1}
                className="border border-border px-2 py-1.5 text-center font-semibold text-primary whitespace-nowrap"
              >
                {ins.name}
                {ins.weight != null && Number(ins.weight) > 0 && (
                  <span className="ml-1 text-xs text-muted-foreground font-normal">({ins.weight}%)</span>
                )}
              </th>
            ))}
            <th className="border border-border px-3 py-2 text-center font-semibold bg-muted">
              Total
            </th>
          </tr>
          {/* Row 2: Activity headers */}
          <tr className="bg-muted/40">
            <th className={reportStudentHeading} />
            {insumos.map((ins) =>
              ins.activities.map((act) => (
                <th
                  key={act.id}
                  className="border border-border px-2 py-1.5 text-center font-medium whitespace-nowrap max-w-[90px]"
                  title={act.name}
                >
                  <div className="truncate max-w-[80px] mx-auto text-xs">{act.name}</div>
                  <div className="text-[10px] text-muted-foreground">/{act.maxScore}</div>
                </th>
              )).concat(
                <th key={`avg-${ins.id}`} className="border border-border px-2 py-1.5 text-center text-xs text-muted-foreground bg-muted/30">
                  Prom.
                </th>
              )
            )}
            <th className="border border-border px-3 py-1.5 text-center text-xs text-muted-foreground bg-muted/20" />
          </tr>
        </thead>
        <tbody>
          {students.map((row, i) => {
            const { student, grades } = row
            const fullName = `${student.profile.lastName} ${student.profile.firstName}`

            // Promedios por insumo y total: vienen del backend (única fuente).
            const avgById = avgByInsumoId(row.summary)
            const insumoAvgs = insumos.map((ins) => avgById.get(ins.id) ?? null)
            const overall = row.summary.total

            return (
              <tr key={student.id} className={cn('hover:bg-muted/20', i % 2 === 0 ? 'bg-background' : 'bg-muted/10')}>
                <td className={reportStudentCell}>
                  <ReportStudentName lastName={student.profile.lastName} firstName={student.profile.firstName} />
                </td>
                {insumos.map((ins, idx) =>
                  ins.activities.map((act) => {
                    const score = grades[act.id] ?? null
                    return (
                      <td key={act.id} className="border border-border px-2 py-2 text-center tabular-nums">
                        <span className={scoreColor(score, act.maxScore)}>
                          {score ?? '—'}
                        </span>
                      </td>
                    )
                  }).concat(
                    <td key={`avg-${ins.id}-${student.id}`} className="border border-border px-2 py-2 text-center bg-muted/20 tabular-nums">
                      <span className={scoreColor(insumoAvgs[idx], gradingScaleMax)}>
                        {insumoAvgs[idx] != null ? insumoAvgs[idx]!.toFixed(1) : '—'}
                      </span>
                    </td>
                  )
                )}
                <td className="border border-border px-3 py-2 text-center font-semibold tabular-nums bg-muted/20">
                  <span className={scoreColor(overall, gradingScaleMax)}>
                    {overall != null ? overall.toFixed(2) : '—'}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---- Compact Grid ----

/** Mapa insumoId -> promedio, a partir del summary calculado en el backend. */
function avgByInsumoId(summary: GradesReportData['students'][0]['summary']): Map<string, number | null> {
  return new Map(summary.insumoAvgs.map((i) => [i.id, i.avg]))
}

interface CompactGridProps {
  data: GradesReportData
  examWeight: number
  canEditWeight: boolean
  onEditWeight: () => void
}

function CompactGrid({ data, examWeight, canEditWeight, onEditWeight }: CompactGridProps) {
  const { data: gradingConfig } = useGradingConfig()
  const gradingScaleMax = gradingConfig?.gradingScaleMax ?? 10
  const { insumos, students } = data
  const regularWeight = 100 - examWeight
  const projectWeight = data.assignment.projectWeight ?? examWeight / 2

  const kindOf = (code: string) => (code === 'exam' ? 'exam' : code === 'project' ? 'project' : 'regular')

  const allActs = insumos.flatMap((i) => i.activities)
  const hasExam = (data.assignment.examWeight - (data.assignment.projectWeight ?? data.assignment.examWeight / 2)) > 0 && allActs.some((a) => kindOf(a.activityType.code) === 'exam')
  const hasProject = (data.assignment.projectWeight ?? data.assignment.examWeight / 2) > 0 && allActs.some((a) => kindOf(a.activityType.code) === 'project')
  const hasSummative = hasExam || hasProject

  // Insumos con nombre y al menos una actividad formativa (para columnas individuales)
  const regularInsumos = insumos
    .filter((i) => i.id !== 'no-insumo')
    .map((i) => ({ ...i, activities: i.activities.filter((a) => kindOf(a.activityType.code) === 'regular') }))
    .filter((i) => i.activities.length > 0)
  const hasRegular = insumos.some((i) => i.activities.some((a) => kindOf(a.activityType.code) === 'regular'))

  if (!hasRegular && !hasSummative) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Sin actividades publicadas"
        description="Publica actividades para ver el consolidado."
      />
    )
  }

  return (
    <div className={gradeReportScroll} role="region" aria-label="Tabla de calificaciones" tabIndex={0}>
      <table className="text-sm border-collapse w-full">
        <thead className="sticky top-0 z-20 bg-muted">
          <tr className="bg-muted/60">
            <th className={reportStudentHeading}>
              Estudiante
            </th>
            {regularInsumos.map((ins) => (
              <th key={ins.id} className="border border-border px-3 py-2 text-center font-semibold text-primary whitespace-nowrap">
                {ins.name}
                <div className="text-[10px] font-normal text-muted-foreground">promedio</div>
              </th>
            ))}
            {hasRegular && (
              <th className="border border-border px-3 py-2 text-center font-semibold text-primary whitespace-nowrap bg-blue-50/50">
                Formativa
                <div className="text-[10px] font-normal text-muted-foreground">
                  {hasSummative ? `${regularWeight}%` : 'promedio'}
                </div>
              </th>
            )}
            {hasExam && (
              <th className="border border-border px-3 py-2 text-center font-semibold text-primary whitespace-nowrap">
                <div className="flex items-center justify-center gap-1">
                  Examen
                  {canEditWeight && (
                    <button
                      type="button"
                      onClick={onEditWeight}
                      className="text-muted-foreground hover:text-foreground transition-colors"
                      title="Cambiar porcentajes de examen y proyecto"
                    >
                      <Settings2 className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <div className="text-[10px] font-normal text-muted-foreground">{examWeight - projectWeight}%</div>
              </th>
            )}
            {hasProject && (
              <th className="border border-border px-3 py-2 text-center font-semibold text-primary whitespace-nowrap">
                <div className="flex items-center justify-center gap-1">
                  Proyecto
                  {canEditWeight && <button type="button" onClick={onEditWeight} className="text-muted-foreground hover:text-foreground" title="Cambiar porcentajes de examen y proyecto"><Settings2 className="h-3 w-3" /></button>}
                </div>
                <div className="text-[10px] font-normal text-muted-foreground">{projectWeight}%</div>
              </th>
            )}
            <th className="border border-border px-3 py-2 text-center font-semibold bg-muted whitespace-nowrap">
              Total
              {hasSummative && <div className="text-[10px] font-normal text-muted-foreground">ponderado</div>}
            </th>
          </tr>
        </thead>
        <tbody>
          {students.map((row, i) => {
            const { student } = row
            const fullName = `${student.profile.lastName} ${student.profile.firstName}`
            const avgById = avgByInsumoId(row.summary)
            const insumoAvgs = regularInsumos.map((ins) => avgById.get(ins.id) ?? null)
            const regularAvg = row.summary.insumosBase
            const examenAvg = row.summary.examenAvg
            const proyectoAvg = row.summary.proyectoAvg
            const total = row.summary.total

            return (
              <tr key={student.id} className={cn('hover:bg-muted/20', i % 2 === 0 ? 'bg-background' : 'bg-muted/10')}>
                <td className={reportStudentCell}>
                  <ReportStudentName lastName={student.profile.lastName} firstName={student.profile.firstName} />
                </td>
                {insumoAvgs.map((avg, idx) => (
                  <td key={regularInsumos[idx].id} className="border border-border px-3 py-2 text-center tabular-nums">
                    <span className={scoreColor(avg, gradingScaleMax)}>
                      {avg != null ? avg.toFixed(2) : '—'}
                    </span>
                  </td>
                ))}
                {hasRegular && (
                  <td className="border border-border px-3 py-2 text-center tabular-nums bg-blue-50/50 font-semibold">
                    <span className={scoreColor(regularAvg, gradingScaleMax)}>
                      {regularAvg != null ? regularAvg.toFixed(2) : '—'}
                    </span>
                    {row.summary.formativeReinforcement && <div className="text-[10px] font-normal text-muted-foreground">Inicial {row.summary.formativeReinforcement.initial.toFixed(2)} · con refuerzo</div>}
                  </td>
                )}
                {hasExam && (
                  <td className="border border-border px-3 py-2 text-center tabular-nums">
                    <span className={scoreColor(examenAvg, gradingScaleMax)}>
                      {examenAvg != null ? examenAvg.toFixed(2) : '—'}
                    </span>
                  </td>
                )}
                {hasProject && (
                  <td className="border border-border px-3 py-2 text-center tabular-nums">
                    <span className={scoreColor(proyectoAvg, gradingScaleMax)}>
                      {proyectoAvg != null ? proyectoAvg.toFixed(2) : '—'}
                    </span>
                  </td>
                )}
                <td className="border border-border px-3 py-2 text-center font-bold tabular-nums bg-muted/20">
                  <span className={scoreColor(total, gradingScaleMax)}>
                    {total != null ? total.toFixed(2) : '—'}
                  </span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

// ---- Summary Tab ----
type SummaryView = 'compact' | 'full'

interface SummaryTabProps {
  courseAssignmentId: string
  periodId: string
}

function ManualInsumoAveragesGrid({ data }: { data: GradesReportData }) {
  const { data: gradingConfig } = useGradingConfig()
  const max = gradingConfig?.gradingScaleMax ?? 10
  const qc = useQueryClient()
  const insumos = React.useMemo(
    () => data.insumos.filter((insumo) => insumo.id !== 'no-insumo'),
    [data.insumos],
  )
  const initial = React.useMemo(() => Object.fromEntries(
    data.students.flatMap((row) => insumos.map((insumo) => [
      `${row.student.id}:${insumo.id}`,
      row.manualInsumoAverages?.[insumo.id] ?? null,
    ])),
  ) as Record<string, number | null>, [data.students, insumos])
  const [values, setValues] = React.useState(initial)
  const [changed, setChanged] = React.useState<Set<string>>(new Set())
  const [reason, setReason] = React.useState('')
  const showExam = data.students.some((row) => row.summary.examenAvg != null)
  const showProject = data.students.some((row) => row.summary.proyectoAvg != null)
  const examWeight = data.assignment.examWeight ?? 30

  function preview(row: GradesReportData['students'][number]) {
    if (!insumos.some((insumo) => changed.has(`${row.student.id}:${insumo.id}`))) return { formative: row.summary.insumosBase, total: row.summary.total }
    const insumoScores = insumos.map((insumo) => {
      const key = `${row.student.id}:${insumo.id}`
      return values[key] ?? row.summary.insumoAvgs.find((average) => average.id === insumo.id)?.avg ?? null
    }).filter((score): score is number => score != null)
    let formative = insumoScores.length > 0
      ? insumoScores.reduce((sum, score) => sum + score, 0) / insumoScores.length
      : null
    const reinforcement = row.summary.formativeReinforcement
    if (reinforcement?.mode === 'period_formative' && formative != null) formative = Math.max(formative, Math.min(reinforcement.cap, formative * (1 - reinforcement.weight / 100) + reinforcement.result * reinforcement.weight / 100))
    const summative = row.summary.summativeAvg
    const total = examWeight === 0 ? formative : examWeight === 100 ? summative : row.summary.hasSummative
      ? formative != null && summative != null
        ? formative * ((100 - examWeight) / 100) + summative * (examWeight / 100)
        : formative ?? summative
      : formative
    return { formative, total }
  }

  const save = useMutation({
    mutationFn: () => activitiesApi.bulkSaveManualInsumoAverages([...changed].map((key) => {
      const [studentId, insumoId] = key.split(':')
      return { studentId, insumoId, score: values[key], reason: reason.trim() || undefined }
    })),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['grades-grid', data.assignment.id] })
      setChanged(new Set())
      toast.success('Promedios manuales guardados')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  function update(studentIndex: number, insumoIndex: number, value: string) {
    if (data.students[studentIndex].closedPlanId || data.students[studentIndex].summary.formativeReinforcement?.mode === 'activity_set') return
    const key = `${data.students[studentIndex].student.id}:${insumos[insumoIndex].id}`
    const score = value.trim() === '' ? null : Number(value.replace(',', '.'))
    if (score != null && (!Number.isFinite(score) || score < 0 || score > max)) return
    setValues((current) => ({ ...current, [key]: score }))
    setChanged((current) => new Set(current).add(key))
  }

  function paste(startRow: number, startColumn: number, event: React.ClipboardEvent<HTMLInputElement>) {
    const rows = event.clipboardData.getData('text').trim().split(/\r?\n/).map((row) => row.split('\t'))
    if (rows.length === 1 && rows[0].length === 1) return
    event.preventDefault()
    rows.forEach((row, rowOffset) => row.forEach((cell, columnOffset) => {
      if (startRow + rowOffset < data.students.length && startColumn + columnOffset < insumos.length) {
        update(startRow + rowOffset, startColumn + columnOffset, cell)
      }
    }))
  }

  return (
    <div className="space-y-3 rounded-lg border p-4">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h3 className="font-semibold">Ingreso manual de calificaciones</h3>
          <p className="text-xs text-muted-foreground">Puedes pegar un rango copiado desde Excel. Vaciar una celda restaura el cálculo automático.</p>
        </div>
        <Button onClick={() => save.mutate()} disabled={changed.size === 0} loading={save.isPending}>Guardar cambios</Button>
      </div>
      <Input value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Motivo u observación (opcional)" />
      <div className="overflow-x-auto rounded-md border">
        <table className="w-full min-w-max text-sm">
          <thead><tr className="bg-muted/50">
            <th className="sticky left-0 z-10 w-28 min-w-28 max-w-28 md:w-auto md:min-w-52 md:max-w-none bg-muted px-3 py-2 text-left">Estudiante</th>
            {insumos.map((insumo) => <th key={insumo.id} className="min-w-32 px-3 py-2 text-center text-primary"><div>{insumo.name}</div><div className="text-[10px] font-normal text-muted-foreground">editable</div></th>)}
            <th className="min-w-24 bg-blue-50/60 px-3 py-2 text-center">Formativa</th>
            {showExam && <th className="min-w-24 px-3 py-2 text-center">Examen</th>}
            {showProject && <th className="min-w-24 px-3 py-2 text-center">Proyecto</th>}
            <th className="min-w-24 bg-muted px-3 py-2 text-center">Total</th>
          </tr></thead>
          <tbody>{data.students.map((row, rowIndex) => {
            const result = preview(row)
            return <tr key={row.student.id} className="border-t">
            <td className="sticky left-0 z-10 bg-background px-3 py-2 font-medium"><StudentName lastName={row.student.profile.lastName} firstName={row.student.profile.firstName} />{row.closedPlanId ? <Button variant="link" size="sm" asChild><Link to={`/refuerzo/casos/${row.closedPlanId}?correction=1`}>Corregir notas</Link></Button> : row.summary.formativeReinforcement?.mode === 'activity_set' && <p className="text-xs font-normal text-muted-foreground">Con refuerzo por actividades: edita las notas de las actividades.</p>}</td>
            {insumos.map((insumo, columnIndex) => {
              const key = `${row.student.id}:${insumo.id}`
              const calculated = row.summary.insumoAvgs.find((average) => average.id === insumo.id)?.avg
              return <td key={insumo.id} className="px-2 py-1.5"><Input type="number" disabled={!!row.closedPlanId || row.summary.formativeReinforcement?.mode === 'activity_set'} min={0} max={max} step="0.01" className={cn('text-center', changed.has(key) && 'border-amber-400')} value={values[key] ?? ''} placeholder={calculated == null ? '—' : calculated.toFixed(2)} title={calculated == null ? 'Sin promedio calculado' : `Promedio calculado: ${calculated.toFixed(2)}`} onChange={(event) => update(rowIndex, columnIndex, event.target.value)} onPaste={(event) => paste(rowIndex, columnIndex, event)} /></td>
            })}
            <td className="bg-blue-50/40 px-3 py-2 text-center font-semibold tabular-nums">{result.formative?.toFixed(2) ?? '—'}</td>
            {showExam && <td className="px-3 py-2 text-center tabular-nums">{row.summary.examenAvg?.toFixed(2) ?? '—'}</td>}
            {showProject && <td className="px-3 py-2 text-center tabular-nums">{row.summary.proyectoAvg?.toFixed(2) ?? '—'}</td>}
            <td className="bg-muted/30 px-3 py-2 text-center font-bold tabular-nums">{result.total?.toFixed(2) ?? '—'}</td>
          </tr>})}</tbody>
        </table>
      </div>
    </div>
  )
}

function ManualGradesTab({ courseAssignmentId, periodId }: SummaryTabProps) {
  const { data, isLoading } = useQuery({
    queryKey: ['grades-grid', courseAssignmentId, periodId],
    queryFn: () => getGradesReport({ courseAssignmentId, periodId }),
    enabled: !!courseAssignmentId && !!periodId,
  })

  if (isLoading) return <PageLoader />
  if (!data) {
    return <EmptyState icon={GraduationCap} title="Sin datos de calificaciones" description="No se encontraron estudiantes para esta materia y período" />
  }
  if (!data.insumos.some((insumo) => insumo.id !== 'no-insumo')) {
    return <EmptyState icon={GraduationCap} title="Sin insumos configurados" description="Configura al menos un insumo para ingresar sus promedios manualmente" />
  }
  return <ManualInsumoAveragesGrid data={data} />
}

function SummaryTab({ courseAssignmentId, periodId, periodName }: SummaryTabProps & { periodName: string }) {
  const table = React.useRef<HTMLDivElement>(null)
  const [view, setView] = React.useState<SummaryView>('compact')
  const [editingWeight, setEditingWeight] = React.useState(false)
  const [weightInput, setWeightInput] = React.useState('')
  const [projectWeightInput, setProjectWeightInput] = React.useState('')
  const { data: gradingConfig } = useGradingConfig()
  const { hasPermission } = usePermissions()
  const canManage = hasPermission('academic_config:manage')
  const qc = useQueryClient()

  const { data, isLoading } = useQuery({
    queryKey: ['grades-grid', courseAssignmentId, periodId],
    queryFn: () => getGradesReport({ courseAssignmentId, periodId }),
    enabled: !!courseAssignmentId && !!periodId,
  })

  const updateWeight = useMutation({
    mutationFn: (w: { total: number; project: number }) => academicApi.updateExamWeight(courseAssignmentId, w.total, w.project),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId] })
      for (const key of ['my-grades', 'course-assignments', 'student-bulletin', 'report-grades', 'promotion', 'pedagogic-recovery']) {
        qc.invalidateQueries({ queryKey: [key] })
      }
      setEditingWeight(false)
      toast.success('Porcentajes de examen y proyecto actualizados')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })

  if (isLoading) return <PageLoader />

  if (!data) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Sin datos de notas"
        description="No hay actividades o notas registradas para este período"
      />
    )
  }

  const examWeight = data.assignment.examWeight ?? 30
  const totalActivities = data.insumos.reduce((s, i) => s + i.activities.length, 0)
  const report = data

  function exportForEducarEcuador() {
    const missingDni = report.students.filter((row) => !row.student.profile.dni).length
    const payload = {
      format: 'auleka-educarecuador-grades',
      version: 1,
      exportedAt: new Date().toISOString(),
      gradeType: 'trimester_final_average',
      periodId,
      subject: report.assignment.subject.name,
      level: report.assignment.parallel.level.name,
      parallel: report.assignment.parallel.name,
      academicYear: report.assignment.academicYear.name,
      grades: report.students
        .filter((row) => row.student.profile.dni && row.summary.total != null)
        .map((row) => ({
          dni: row.student.profile.dni,
          name: `${row.student.profile.lastName} ${row.student.profile.firstName}`.trim(),
          grade: Number(row.summary.total!.toFixed(2)),
        })),
    }
    if (payload.grades.length === 0) {
      toast.error('No hay calificaciones con cédula para exportar')
      return
    }
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `educar-ecuador-${report.assignment.subject.name}-${report.assignment.parallel.level.name}-${report.assignment.parallel.name}.json`
      .toLowerCase().replace(/[^a-z0-9áéíóúñ.-]+/gi, '-')
    anchor.click()
    URL.revokeObjectURL(url)
    toast.success(`${payload.grades.length} promedios finales del trimestre preparados${missingDni ? `; ${missingDni} estudiantes sin cédula fueron omitidos` : ''}`)
  }

  function handleOpenWeightEdit() {
    const project = data?.assignment.projectWeight ?? examWeight / 2
    setWeightInput(String(examWeight - project))
    setProjectWeightInput(String(project))
    setEditingWeight(true)
  }

  function handleSaveWeight() {
    const exam = Number(weightInput)
    const project = Number(projectWeightInput)
    const total = exam + project
    if (!weightInput.trim() || !projectWeightInput.trim() || !Number.isFinite(exam) || !Number.isFinite(project) || exam < 0 || project < 0 || !Number.isInteger(total) || total > 100) {
      toast.error('Examen y proyecto deben sumar como máximo 100% y no pueden ser negativos')
      return
    }
    updateWeight.mutate({ total, project })
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-col gap-2 text-sm text-muted-foreground sm:flex-row sm:items-center sm:gap-3">
          <span>{data.students.length} estudiantes · {totalActivities} actividades</span>
          {editingWeight && (
            <div className="flex flex-wrap items-center gap-1 text-xs">
              <span className="font-medium text-foreground">Examen:</span>
              <Input
                type="number"
                min={0}
                max={100}
                inputMode="numeric"
                pattern="[0-9]*"
                value={weightInput}
                onChange={(e) => setWeightInput(e.target.value)}
                className="h-7 w-16 px-1 text-center text-sm"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSaveWeight()
                  if (e.key === 'Escape') setEditingWeight(false)
                }}
              />
              <span>% · Proyecto:</span>
              <Input type="number" min={0} max={100} step={1} value={projectWeightInput} aria-label="Porcentaje del proyecto"
                onChange={(e) => setProjectWeightInput(e.target.value)} className="h-7 w-16 px-1 text-center text-sm" />
              <span>% · Actividades: {100 - Number(weightInput) - Number(projectWeightInput)}%</span>
              <Button size="sm" className="h-6 px-2 text-xs" onClick={handleSaveWeight} disabled={updateWeight.isPending}>
                OK
              </Button>
              <Button size="sm" variant="ghost" className="h-6 px-2 text-xs" onClick={() => setEditingWeight(false)}>
                Cancelar
              </Button>
            </div>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <GradeReportView wide={view === 'full'} onChange={wide => setView(wide ? 'full' : 'compact')} />
          <GradeReportPrint assignment={data.assignment} period={periodName} wide={view === 'full'} report={table} disabled={!data.students.length || totalActivities === 0} />
          {canManage && !editingWeight && <Button variant="outline" size="sm" onClick={handleOpenWeightEdit}><Settings2 className="h-4 w-4" /> Porcentajes</Button>}
          {(gradingConfig?.educarEcuadorExportEnabled ?? true) && (
            <Button type="button" variant="outline" size="sm" onClick={exportForEducarEcuador}>
              <ExternalLink className="h-4 w-4" />
              Enviar a Educar Ecuador
            </Button>
          )}
        </div>
      </div>
      <div ref={table}>
        {view === 'compact'
          ? <CompactGrid data={data} examWeight={examWeight} canEditWeight={canManage} onEditWeight={handleOpenWeightEdit} />
          : <GradesGrid data={data} />}
      </div>
    </div>
  )
}

// ---- Annual (all-trimesters) Summary ----
const ALL_PERIODS = '__all__'
type AnnualView = 'byPeriod' | 'detail'

/** Total ponderado por estudiante para un período (calculado en el backend). */
function periodTotalsByStudent(data: GradesReportData): Map<string, number | null> {
  return new Map(data.students.map((row) => [row.student.id, row.summary.total]))
}

function mean(values: Array<number | null>): number | null {
  const valid = values.filter((v): v is number => v != null)
  return valid.length > 0 ? valid.reduce((s, v) => s + v, 0) / valid.length : null
}

function AnnualSummaryTab({
  courseAssignmentId,
  periods,
}: {
  courseAssignmentId: string
  periods: AcademicPeriod[]
}) {
  const table = React.useRef<HTMLDivElement>(null)
  const [view, setView] = React.useState<AnnualView>('byPeriod')
  const sortedPeriods = React.useMemo(
    () => [...periods].sort((a, b) => a.periodNumber - b.periodNumber),
    [periods],
  )

  const results = useQueries({
    queries: sortedPeriods.map((p) => ({
      queryKey: ['grades-grid', courseAssignmentId, p.id],
      queryFn: () => getGradesReport({ courseAssignmentId, periodId: p.id }),
      enabled: !!courseAssignmentId,
    })),
  })

  if (results.some((r) => r.isLoading)) return <PageLoader />

  const periodData = sortedPeriods.map((p, i) => ({ period: p, data: results[i].data }))
  const loaded = periodData.filter((pd): pd is { period: AcademicPeriod; data: GradesReportData } => !!pd.data)

  if (loaded.length === 0) {
    return (
      <EmptyState
        icon={BarChart3}
        title="Sin datos de notas"
        description="No hay actividades o notas registradas en este año lectivo"
      />
    )
  }

  const examWeight = loaded[0].data.assignment.examWeight ?? 30

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <span className="text-sm text-muted-foreground">
          Vista anual · {loaded.length} de {sortedPeriods.length} período(s) con datos
        </span>
        <div className="flex flex-wrap items-center gap-2 self-start">
          <GradeReportView wide={view === 'detail'} annual onChange={wide => setView(wide ? 'detail' : 'byPeriod')} />
          <GradeReportPrint
            assignment={loaded[0].data.assignment}
            period="Todos los trimestres"
            wide={view === 'detail'}
            report={table}
            disabled={loaded.every(({ data }) => data.students.length === 0)}
          />
        </div>
      </div>

      <div ref={table}>
        {view === 'byPeriod'
          ? <AnnualByPeriodGrid periodData={loaded} />
          : <AnnualDetailGrid periodData={loaded} examWeight={examWeight} />}
      </div>
    </div>
  )
}

function AnnualByPeriodGrid({
  periodData,
}: {
  periodData: Array<{ period: AcademicPeriod; data: GradesReportData }>
}) {
  const { data: gradingConfig } = useGradingConfig()
  const gradingScaleMax = gradingConfig?.gradingScaleMax ?? 10
  // Totales por período y unión de estudiantes
  const totalsByPeriod = periodData.map((pd) => periodTotalsByStudent(pd.data))
  const studentMap = new Map<string, { lastName: string; firstName: string }>()
  for (const pd of periodData) {
    for (const row of pd.data.students) {
      if (!studentMap.has(row.student.id)) {
        studentMap.set(row.student.id, {
          lastName: row.student.profile.lastName,
          firstName: row.student.profile.firstName,
        })
      }
    }
  }
  const students = [...studentMap.entries()]
    .map(([id, p]) => ({ id, ...p }))
    .sort(comparePersonNames)

  return (
    <div className={gradeReportScroll} role="region" aria-label="Tabla de calificaciones" tabIndex={0}>
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-20 bg-muted">
          <tr className="bg-muted/60">
            <th className={reportStudentHeading}>
              Estudiante
            </th>
            {periodData.map(({ period }) => (
              <th key={period.id} className="whitespace-nowrap border border-border px-3 py-2 text-center font-semibold text-primary">
                {period.name}
              </th>
            ))}
            <th className="whitespace-nowrap border border-border bg-muted px-3 py-2 text-center font-semibold">
              Anual
            </th>
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => {
            const perPeriod = totalsByPeriod.map((m) => m.get(s.id) ?? null)
            const annual = mean(perPeriod)
            return (
              <tr key={s.id} className={cn('hover:bg-muted/20', i % 2 === 0 ? 'bg-background' : 'bg-muted/10')}>
                <td className={reportStudentCell}>
                  <ReportStudentName lastName={s.lastName} firstName={s.firstName} />
                </td>
                {perPeriod.map((v, idx) => (
                  <td key={periodData[idx].period.id} className="border border-border px-3 py-2 text-center tabular-nums">
                    <span className={scoreColor(v, gradingScaleMax)}>{v != null ? v.toFixed(2) : '—'}</span>
                  </td>
                ))}
                <td className="border border-border bg-muted/20 px-3 py-2 text-center font-bold tabular-nums">
                  <span className={scoreColor(annual, gradingScaleMax)}>{annual != null ? annual.toFixed(2) : '—'}</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

/** Estructura de columnas de un período (mismos criterios que CompactGrid). */
function buildPeriodColumns(data: GradesReportData) {
  const kindOf = (code: string) => (code === 'exam' ? 'exam' : code === 'project' ? 'project' : 'regular')
  const allActs = data.insumos.flatMap((i) => i.activities)
  const regularInsumos = data.insumos
    .filter((i) => i.id !== 'no-insumo')
    .map((i) => ({ ...i, activities: i.activities.filter((a) => kindOf(a.activityType.code) === 'regular') }))
    .filter((i) => i.activities.length > 0)
  const summaryByStudent = new Map(data.students.map((s) => [s.student.id, s.summary]))
  const hasRegular = allActs.some((a) => kindOf(a.activityType.code) === 'regular')
  const hasExam = (data.assignment.examWeight - (data.assignment.projectWeight ?? data.assignment.examWeight / 2)) > 0 && allActs.some((a) => kindOf(a.activityType.code) === 'exam')
  const hasProject = (data.assignment.projectWeight ?? data.assignment.examWeight / 2) > 0 && allActs.some((a) => kindOf(a.activityType.code) === 'project')
  const colCount =
    regularInsumos.length + (hasRegular ? 1 : 0) + (hasExam ? 1 : 0) + (hasProject ? 1 : 0) + 1
  return { regularInsumos, summaryByStudent, hasRegular, hasExam, hasProject, colCount }
}

/** Detalle anual horizontal: una tabla, los trimestres como grupos de columnas. */
function AnnualDetailGrid({
  periodData,
  examWeight,
}: {
  periodData: Array<{ period: AcademicPeriod; data: GradesReportData }>
  examWeight: number
}) {
  const { data: gradingConfig } = useGradingConfig()
  const gradingScaleMax = gradingConfig?.gradingScaleMax ?? 10
  const regularWeight = 100 - examWeight
  const projectWeight = periodData[0]?.data.assignment.projectWeight ?? examWeight / 2
  const cols = periodData.map((pd) => ({ period: pd.period, ...buildPeriodColumns(pd.data) }))

  const studentMap = new Map<string, { lastName: string; firstName: string }>()
  for (const pd of periodData) {
    for (const row of pd.data.students) {
      if (!studentMap.has(row.student.id)) {
        studentMap.set(row.student.id, {
          lastName: row.student.profile.lastName,
          firstName: row.student.profile.firstName,
        })
      }
    }
  }
  const students = [...studentMap.entries()]
    .map(([id, p]) => ({ id, ...p }))
    .sort(comparePersonNames)

  return (
    <div className={gradeReportScroll} role="region" aria-label="Tabla de calificaciones" tabIndex={0}>
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-20 bg-muted">
          {/* Fila 1: grupos por trimestre */}
          <tr className="bg-muted/60">
            <th
              rowSpan={2}
              className={reportStudentHeading}
            >
              Estudiante
            </th>
            {cols.map((c) => (
              <th
                key={c.period.id}
                colSpan={c.colCount}
                className="border border-l-2 border-l-border/80 border-border px-3 py-2 text-center font-semibold"
              >
                {c.period.name}
              </th>
            ))}
          </tr>
          {/* Fila 2: subcolumnas */}
          <tr className="bg-muted/40">
            {cols.map((c) => (
              <React.Fragment key={c.period.id}>
                {c.regularInsumos.map((ins, idx) => (
                  <th
                    key={ins.id}
                    className={cn(
                      'whitespace-nowrap border border-border px-3 py-1.5 text-center font-semibold text-primary',
                      idx === 0 && 'border-l-2 border-l-border/80',
                    )}
                  >
                    {ins.name}
                    <div className="text-[10px] font-normal text-muted-foreground">promedio</div>
                  </th>
                ))}
                {c.hasRegular && (
                  <th
                    className={cn(
                      'whitespace-nowrap border border-border bg-blue-50/50 px-3 py-1.5 text-center font-semibold text-primary',
                      c.regularInsumos.length === 0 && 'border-l-2 border-l-border/80',
                    )}
                  >
                    Formativa
                    <div className="text-[10px] font-normal text-muted-foreground">
                      {c.hasExam || c.hasProject ? `${regularWeight}%` : 'promedio'}
                    </div>
                  </th>
                )}
                {c.hasExam && (
                  <th className="whitespace-nowrap border border-border px-3 py-1.5 text-center font-semibold text-primary">
                    Examen
                    <div className="text-[10px] font-normal text-muted-foreground">{examWeight - projectWeight}%</div>
                  </th>
                )}
                {c.hasProject && (
                  <th className="whitespace-nowrap border border-border px-3 py-1.5 text-center font-semibold text-primary">
                    Proyecto
                    <div className="text-[10px] font-normal text-muted-foreground">{projectWeight}%</div>
                  </th>
                )}
                <th
                  className={cn(
                    'whitespace-nowrap border border-border bg-muted px-3 py-1.5 text-center font-semibold',
                    c.colCount === 1 && 'border-l-2 border-l-border/80',
                  )}
                >
                  Total
                  {(c.hasExam || c.hasProject) && (
                    <div className="text-[10px] font-normal text-muted-foreground">ponderado</div>
                  )}
                </th>
              </React.Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {students.map((s, i) => (
            <tr key={s.id} className={cn('hover:bg-muted/20', i % 2 === 0 ? 'bg-background' : 'bg-muted/10')}>
              <td className={reportStudentCell}>
                <ReportStudentName lastName={s.lastName} firstName={s.firstName} />
              </td>
              {cols.map((c) => {
                const summary = c.summaryByStudent.get(s.id)
                const avgById = summary ? avgByInsumoId(summary) : new Map<string, number | null>()
                const insumoAvgs = c.regularInsumos.map((ins) => avgById.get(ins.id) ?? null)
                const regularAvg = summary?.insumosBase ?? null
                const examenAvg = summary?.examenAvg ?? null
                const proyectoAvg = summary?.proyectoAvg ?? null
                const total = summary?.total ?? null
                return (
                  <React.Fragment key={c.period.id}>
                    {insumoAvgs.map((avg, idx) => (
                      <td
                        key={c.regularInsumos[idx].id}
                        className={cn(
                          'border border-border px-3 py-2 text-center tabular-nums',
                          idx === 0 && 'border-l-2 border-l-border/80',
                        )}
                      >
                        <span className={scoreColor(avg, gradingScaleMax)}>{avg != null ? avg.toFixed(2) : '—'}</span>
                      </td>
                    ))}
                    {c.hasRegular && (
                      <td
                        className={cn(
                          'border border-border bg-blue-50/50 px-3 py-2 text-center font-semibold tabular-nums',
                          c.regularInsumos.length === 0 && 'border-l-2 border-l-border/80',
                        )}
                      >
                        <span className={scoreColor(regularAvg, gradingScaleMax)}>{regularAvg != null ? regularAvg.toFixed(2) : '—'}</span>
                        {summary?.formativeReinforcement && <div className="text-[10px] font-normal text-muted-foreground">Inicial {summary.formativeReinforcement.initial.toFixed(2)} · con refuerzo</div>}
                      </td>
                    )}
                    {c.hasExam && (
                      <td className="border border-border px-3 py-2 text-center tabular-nums">
                        <span className={scoreColor(examenAvg, gradingScaleMax)}>{examenAvg != null ? examenAvg.toFixed(2) : '—'}</span>
                      </td>
                    )}
                    {c.hasProject && (
                      <td className="border border-border px-3 py-2 text-center tabular-nums">
                        <span className={scoreColor(proyectoAvg, gradingScaleMax)}>{proyectoAvg != null ? proyectoAvg.toFixed(2) : '—'}</span>
                      </td>
                    )}
                    <td
                      className={cn(
                        'border border-border bg-muted/20 px-3 py-2 text-center font-bold tabular-nums',
                        c.colCount === 1 && 'border-l-2 border-l-border/80',
                      )}
                    >
                      <span className={scoreColor(total, gradingScaleMax)}>{total != null ? total.toFixed(2) : '—'}</span>
                    </td>
                  </React.Fragment>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

// ---- Main Page ----

// ---- Student Grades View ----
function StudentGradesView({ periodId }: { periodId: string }) {
  const guardianStudentId = useGuardianStudentId()
  const { data: subjects, isLoading } = useQuery({
    queryKey: ['my-grades', periodId, guardianStudentId],
    queryFn: () => getMyGrades({ periodId, studentId: guardianStudentId }),
    enabled: !!periodId,
  })

  if (isLoading) return <PageLoader />
  if (!subjects || subjects.length === 0)
    return <EmptyState icon={BarChart3} title="Sin datos" description="No hay notas registradas para este período" />

  return <StudentGradesTable subjects={subjects} />
}

/** Resumen por materia. Cada materia abre su propia sábana, evitando columnas vacías entre estructuras distintas. */
function StudentGradesTable({ subjects }: { subjects: MyGradesSubject[] }) {
  const { data: gradingConfig } = useGradingConfig()
  const gradingScaleMax = gradingConfig?.gradingScaleMax ?? 10
  const [selectedSubject, setSelectedSubject] = React.useState<MyGradesSubject | null>(null)

  return (
    <>
      <div className="mb-3 rounded-lg border border-primary/20 bg-primary/5 px-4 py-3 text-sm">
        <strong>Resumen del trimestre.</strong>{' '}
        <span className="text-muted-foreground">Pulsa una materia para ver todos sus insumos, actividades y notas.</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {subjects.map((subject) => (
          <button key={subject.assignmentId} type="button" onClick={() => setSelectedSubject(subject)} className="group rounded-xl border bg-background p-4 text-left shadow-sm transition hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <div className="flex items-start gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="break-words font-semibold leading-snug">{subject.subjectName}</h3>
                <p className="mt-1 break-words text-xs text-muted-foreground">{subject.teacherName}</p>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">Total</div>
                <div className={cn('text-xl font-bold tabular-nums', scoreColor(subject.total, gradingScaleMax))}>{subject.total?.toFixed(2) ?? '—'}</div>
              </div>
            </div>
            <p className="mt-4 text-xs text-muted-foreground">{subject.activityGrades.length} {subject.activityGrades.length === 1 ? 'actividad registrada' : 'actividades registradas'}</p>
            <div className="mt-4 flex items-center justify-between border-t pt-3 text-xs font-medium text-primary">
              <span>Ver sábana completa</span><ChevronRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </div>
          </button>
        ))}
      </div>
      <Dialog open={selectedSubject != null} onOpenChange={(open) => !open && setSelectedSubject(null)}>
        <DialogContent className="max-h-[90vh] w-[calc(100%_-_1.5rem)] overflow-y-auto rounded-lg p-4 sm:max-w-3xl sm:p-6">
          <DialogHeader>
            <DialogTitle>{selectedSubject?.subjectName}</DialogTitle>
            <DialogDescription>Sábana completa del trimestre · {selectedSubject?.teacherName}</DialogDescription>
          </DialogHeader>
          {selectedSubject && <div className="space-y-4">
            <div className="rounded-lg border border-primary/20 bg-primary/5 p-3 text-center"><div className="text-xs text-muted-foreground">Resultado del trimestre</div><div className={cn('mt-1 text-2xl font-bold tabular-nums', scoreColor(selectedSubject.total, gradingScaleMax))}>{selectedSubject.total?.toFixed(2) ?? '—'}</div></div>
            {selectedSubject.insumoColumns.map((column) => {
              const activities = selectedSubject.activityGrades.filter((activity) => activity.category === 'formative' && activity.insumoName === column.name)
              return <section key={column.name} className="overflow-hidden rounded-lg border">
                <div className="flex items-start justify-between gap-3 bg-muted/40 px-3 py-2"><div><h4 className="font-semibold">{column.name}</h4>{column.name === 'Otras actividades' && <p className="text-xs font-normal text-muted-foreground">Actividades que el docente aún no ha organizado dentro de un insumo.</p>}</div><span className="font-bold tabular-nums">{column.avg?.toFixed(2) ?? '—'}</span></div>
                {activities.length === 0 ? <p className="px-3 py-4 text-sm text-muted-foreground">{column.isManual ? 'Promedio ingresado manualmente por el docente.' : 'Sin actividades calificadas.'}</p> : <div className="divide-y">{activities.map((activity) => <div key={activity.activityId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3"><div className="min-w-0"><p className="break-words text-sm font-medium">{activity.activityName}</p>{activity.reinforcementScore != null && <p className="text-xs text-primary">Mejora individual: {activity.reinforcementScore.toFixed(2)}</p>}</div><div className="text-right"><div className="font-bold tabular-nums">{activity.finalScore?.toFixed(2) ?? '—'} <span className="text-xs font-normal text-muted-foreground">/{activity.maxScore}</span></div>{activity.previousScore != null && activity.reinforcementScore != null && <div className="text-[10px] text-muted-foreground">Antes: {activity.previousScore.toFixed(2)}</div>}</div></div>)}</div>}
              </section>
            })}
            {(['project', 'exam'] as const).map((category) => {
              const activities = selectedSubject.activityGrades.filter((activity) => activity.category === category)
              const average = category === 'project' ? selectedSubject.proyectoAvg : selectedSubject.examenAvg
              if (activities.length === 0 && average == null) return null
              const label = category === 'project' ? 'Proyecto' : 'Examen'
              return <section key={category} className={cn('overflow-hidden rounded-lg border', category === 'project' ? 'border-violet-200' : 'border-amber-200')}>
                <div className={cn('flex items-center justify-between px-3 py-2', category === 'project' ? 'bg-violet-50 text-violet-900' : 'bg-amber-50 text-amber-900')}><h4 className="font-semibold">{label}</h4><span className="font-bold tabular-nums">{average?.toFixed(2) ?? '—'}</span></div>
                {activities.length === 0 ? <p className="px-3 py-4 text-sm text-muted-foreground">Sin calificación registrada.</p> : <div className="divide-y">{activities.map((activity) => <div key={activity.activityId} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-3 py-3"><span className="break-words text-sm font-medium">{activity.activityName}</span><span className="font-bold tabular-nums">{activity.finalScore?.toFixed(2) ?? '—'} <span className="text-xs font-normal text-muted-foreground">/{activity.maxScore}</span></span></div>)}</div>}
              </section>
            })}
          </div>}
        </DialogContent>
      </Dialog>
    </>
  )
}

/** Vista anual del alumno/representante: consolida sus materias en todos los trimestres. */
function StudentAnnualView({ periods }: { periods: AcademicPeriod[] }) {
  const sortedPeriods = React.useMemo(
    () => [...periods].sort((a, b) => a.periodNumber - b.periodNumber),
    [periods],
  )

  const guardianStudentId = useGuardianStudentId()
  const results = useQueries({
    queries: sortedPeriods.map((p) => ({
      queryKey: ['my-grades', p.id, guardianStudentId],
      queryFn: () => getMyGrades({ periodId: p.id, studentId: guardianStudentId }),
    })),
  })

  if (results.some((r) => r.isLoading)) return <PageLoader />

  const periodData = sortedPeriods.map((p, i) => ({ period: p, subjects: results[i].data ?? [] }))
  const loaded = periodData.filter((pd) => pd.subjects.length > 0)

  if (loaded.length === 0) {
    return <EmptyState icon={BarChart3} title="Sin datos" description="No hay notas registradas en este año lectivo" />
  }

  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        Resumen anual · {loaded.length} de {sortedPeriods.length} trimestre(s) con datos
      </p>
      <StudentAnnualByPeriodGrid periodData={periodData} />
    </div>
  )
}

function StudentAnnualByPeriodGrid({
  periodData,
}: {
  periodData: Array<{ period: AcademicPeriod; subjects: MyGradesSubject[] }>
}) {
  const { data: gradingConfig } = useGradingConfig()
  const gradingScaleMax = gradingConfig?.gradingScaleMax ?? 10
  // Unión de materias por assignmentId (preserva nombre y docente)
  const subjectMap = new Map<string, { subjectName: string; teacherName: string }>()
  for (const pd of periodData) {
    for (const s of pd.subjects) {
      if (!subjectMap.has(s.assignmentId)) {
        subjectMap.set(s.assignmentId, { subjectName: s.subjectName, teacherName: s.teacherName })
      }
    }
  }
  const subjects = [...subjectMap.entries()]
    .map(([assignmentId, v]) => ({ assignmentId, ...v }))
    .sort((a, b) => a.subjectName.localeCompare(b.subjectName))

  // total por (assignmentId, período)
  const totalByKey = new Map<string, number | null>()
  for (const pd of periodData) {
    for (const s of pd.subjects) totalByKey.set(`${s.assignmentId}:${pd.period.id}`, s.total)
  }

  return (
    <div className="overflow-x-auto rounded-lg border bg-background shadow-sm">
      <table className="min-w-[620px] w-full border-collapse text-xs sm:text-sm">
        <thead>
          <tr className="bg-muted/60">
            <th className="sticky left-0 z-20 w-36 min-w-36 max-w-36 border border-border bg-muted px-2 py-2 text-left font-semibold sm:w-48 sm:min-w-48 sm:max-w-48 sm:px-3">
              Materia
            </th>
            {periodData.map(({ period }) => (
              <th key={period.id} className="whitespace-nowrap border border-border px-3 py-2 text-center font-semibold text-primary">
                {period.name}
              </th>
            ))}
            <th className="whitespace-nowrap border border-border bg-muted px-3 py-2 text-center font-semibold">Anual</th>
          </tr>
        </thead>
        <tbody>
          {subjects.map((s, i) => {
            const perPeriod = periodData.map((pd) => totalByKey.get(`${s.assignmentId}:${pd.period.id}`) ?? null)
            const annual = mean(perPeriod)
            return (
              <tr key={s.assignmentId} className={cn('hover:bg-muted/20', i % 2 === 0 ? 'bg-white' : 'bg-muted/10')}>
                <td className="sticky left-0 z-10 whitespace-normal border border-r-2 border-border bg-background px-2 py-2 font-medium sm:px-3">
                  <div className="break-words leading-tight">{s.subjectName}</div>
                  <div className="mt-0.5 break-words text-[10px] leading-tight text-muted-foreground sm:text-xs">{s.teacherName}</div>
                </td>
                {perPeriod.map((v, idx) => (
                  <td key={periodData[idx].period.id} className="border border-border px-3 py-2 text-center tabular-nums">
                    <span className={scoreColor(v, gradingScaleMax)}>{v != null ? v.toFixed(2) : '—'}</span>
                  </td>
                ))}
                <td className="border border-border bg-muted/20 px-3 py-2 text-center font-bold tabular-nums">
                  <span className={scoreColor(annual, gradingScaleMax)}>{annual != null ? annual.toFixed(2) : '—'}</span>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

function ProjectSharingControl({ activityId }: { activityId: string }) {
  const qc = useQueryClient()
  const { data } = useQuery({ queryKey: ['period-project-sharing', activityId], queryFn: () => activitiesApi.getProjectSharing(activityId) })
  const [selected, setSelected] = React.useState<string[]>([])
  React.useEffect(() => { if (data) setSelected(data.options.filter((row) => row.selected).map((row) => row.courseAssignmentId)) }, [data])
  const mutation = useMutation({
    mutationFn: () => activitiesApi.updateProjectSharing(activityId, selected),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['period-project-sharing', activityId] }); qc.invalidateQueries({ predicate: (query) => /activit|grade|report/i.test(String(query.queryKey[0])) }); toast.success(selected.length ? 'La misma nota se usará en las materias marcadas' : 'La materia quedó independiente; conserva sus notas') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  if (!data?.options.length) return null
  const original = data.options.filter((row) => row.selected).map((row) => row.courseAssignmentId).sort().join('|')
  const changed = original !== [...selected].sort().join('|')
  return <details className="rounded-lg border bg-background">
    <summary className="cursor-pointer px-4 py-3 text-sm font-medium">Compartir esta actividad en otras materias</summary>
    <div className="border-t px-4 py-3">
      <p className="text-sm font-medium">Usar estas mismas notas en</p>
      <div className="mt-2 flex flex-wrap gap-x-5 gap-y-2">{data.options.map((row) => <label key={row.courseAssignmentId} className="flex items-center gap-2 text-sm"><Checkbox checked={selected.includes(row.courseAssignmentId)} onCheckedChange={(checked) => setSelected((current) => checked ? [...current, row.courseAssignmentId] : current.filter((id) => id !== row.courseAssignmentId))} />{row.subjectName}</label>)}</div>
      <p className="mt-2 text-xs text-muted-foreground">Solo aparecen materias del mismo docente y paralelo. Al desmarcar una materia conserva su última nota.</p>
      {changed && <Button className="mt-2" size="sm" variant="outline" loading={mutation.isPending} onClick={() => { if (selected.length > data.options.filter((row) => row.selected).length && !window.confirm('Las notas de esta materia reemplazarán las notas actuales de las materias marcadas. ¿Continuar?')) return; mutation.mutate() }}>Aplicar selección</Button>}
    </div>
  </details>
}

function PeriodProjectActivities({
  activities, courseAssignmentId, periodId,
}: {
  activities: Array<{ id: string; name: string }>
  courseAssignmentId: string
  periodId: string
}) {
  const qc = useQueryClient()
  const [newName, setNewName] = React.useState('')
  const refresh = () => qc.invalidateQueries({ queryKey: ['activities', courseAssignmentId, periodId] })
  const add = useMutation({
    mutationFn: () => activitiesApi.addPeriodProjectComponent(courseAssignmentId, periodId, newName),
    onSuccess: () => { setNewName(''); refresh(); toast.success('Nueva columna agregada al proyecto') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const rename = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => activitiesApi.updateActivity(id, { name }),
    onSuccess: () => { refresh(); toast.success('Aspecto actualizado') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const remove = useMutation({
    mutationFn: activitiesApi.deleteActivity,
    onSuccess: () => { refresh(); toast.success('Aspecto eliminado') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  return <details className="rounded-lg border bg-background">
    <summary className="flex cursor-pointer items-center gap-2 px-4 py-3 text-sm font-medium"><span>Configurar actividades del proyecto</span><Badge variant="secondary">{activities.length}</Badge></summary>
    <div className="space-y-3 border-t p-4">
      <p className="text-xs text-muted-foreground">Usa una nota directa o divide el proyecto en varios aspectos; el sistema los promedia.</p>
      <div className="space-y-2">{activities.map((activity) => <div key={activity.id} className="flex items-center gap-2 rounded-md border p-2">
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{activity.name}</span>
      <Button type="button" variant="ghost" size="sm" title="Cambiar nombre" onClick={() => { const name = window.prompt('Nombre del aspecto del proyecto', activity.name)?.trim(); if (name && name !== activity.name) rename.mutate({ id: activity.id, name }) }}><Pencil className="h-3.5 w-3.5" /></Button>
      <Button type="button" variant="ghost" size="sm" title="Eliminar aspecto" disabled={remove.isPending} onClick={() => { if (window.confirm(`¿Eliminar "${activity.name}"? Solo se puede eliminar si no tiene notas registradas.`)) remove.mutate(activity.id) }}><Trash2 className="h-3.5 w-3.5 text-destructive" /></Button>
    </div>)}</div>
      <div className="flex gap-2"><Input value={newName} maxLength={200} placeholder="Ej. Investigación, producto final o exposición" onChange={(event) => setNewName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && newName.trim()) add.mutate() }} /><Button type="button" variant="outline" disabled={!newName.trim()} loading={add.isPending} onClick={() => add.mutate()}><Plus className="h-4 w-4" />Agregar</Button></div>
    </div>
  </details>
}

function PeriodProjectGradeGrid({
  activities, courseAssignmentId, periodId, scale,
}: {
  activities: Array<{ id: string; name: string; maxScore: number }>
  courseAssignmentId: string
  periodId: string
  scale: number
}) {
  const qc = useQueryClient()
  const gradeQueries = useQueries({ queries: activities.map((activity) => ({ queryKey: gradeKeys.byActivity(activity.id), queryFn: () => activitiesApi.getGradesByActivity(activity.id) })) })
  const [drafts, setDrafts] = React.useState<Record<string, string>>({})
  const [modified, setModified] = React.useState<Set<string>>(new Set())
  const addColumn = useMutation({
    mutationFn: (name: string) => activitiesApi.addPeriodProjectComponent(courseAssignmentId, periodId, name),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['activities', courseAssignmentId, periodId] }); toast.success('Nueva columna agregada') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const save = useMutation({
    mutationFn: () => activitiesApi.bulkSaveGrades([...modified].map((key) => { const [activityId, studentId] = key.split(':'); const text = drafts[key] ?? ''; return { activityId, studentId, score: text.trim() === '' ? null : Number(text), status: 'entregado' as const } })),
    onSuccess: () => { setModified(new Set()); setDrafts({}); qc.invalidateQueries({ predicate: (query) => /grade|report|activit/i.test(String(query.queryKey[0])) }); toast.success('Notas del proyecto guardadas') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  if (gradeQueries.some((query) => query.isLoading)) return <PageLoader />
  const students = gradeQueries[0]?.data ?? []
  const current = new Map<string, number | null>()
  activities.forEach((activity, index) => (gradeQueries[index]?.data ?? []).forEach((grade) => current.set(`${activity.id}:${grade.studentId}`, grade.score)))
  const valueOf = (activityId: string, studentId: string) => { const key = `${activityId}:${studentId}`; return Object.prototype.hasOwnProperty.call(drafts, key) ? drafts[key] : current.get(key) == null ? '' : String(current.get(key)) }
  const invalid = [...modified].some((key) => { const value = drafts[key]; const activity = activities.find((row) => row.id === key.split(':')[0]); return value?.trim() !== '' && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > (activity?.maxScore ?? scale)) })
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div><h2 className="font-semibold">Proyecto del período</h2><p className="text-xs text-muted-foreground">Cada actividad es una columna; el promedio de las columnas es la nota del proyecto.</p></div>
      <div className="flex gap-2">
        <Button type="button" variant="outline" onClick={() => { const name = window.prompt('Nombre de la nueva columna del proyecto')?.trim(); if (name) addColumn.mutate(name) }} loading={addColumn.isPending}><Plus className="h-4 w-4" />Nueva columna</Button>
        <Button type="button" onClick={() => save.mutate()} disabled={!modified.size || invalid} loading={save.isPending}><Save className="h-4 w-4" />Guardar {modified.size ? `(${modified.size})` : ''}</Button>
      </div>
    </div>
    {invalid && <p className="text-sm text-destructive">Hay notas fuera del rango permitido.</p>}
    <div className="overflow-x-auto rounded-lg border">
      <table className="min-w-max w-full text-sm">
        <thead className="bg-violet-50 text-violet-950 dark:bg-violet-950/30 dark:text-violet-100"><tr><th className="sticky left-0 z-10 min-w-64 border-r bg-inherit p-3 text-left">Estudiante</th>{activities.map((activity) => <th key={activity.id} className="min-w-40 border-r p-3 text-center"><div>{activity.name}</div><div className="text-[10px] font-normal opacity-70">/{activity.maxScore}</div></th>)}<th className="min-w-28 p-3 text-center">Promedio</th></tr></thead>
        <tbody>{students.map((student) => {
          const values = activities.map((activity) => { const text = valueOf(activity.id, student.studentId); return text === '' || !Number.isFinite(Number(text)) ? null : Number(text) * scale / activity.maxScore })
          const valid = values.filter((value): value is number => value != null)
          const average = valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null
          return <tr key={student.studentId} className="border-t"><td className="sticky left-0 z-10 border-r bg-background p-3 font-medium">{student.studentName}</td>{activities.map((activity) => { const key = `${activity.id}:${student.studentId}`; return <td key={activity.id} className="border-r p-2"><Input className="mx-auto w-24 text-center" type="number" min={0} max={activity.maxScore} step="0.01" value={valueOf(activity.id, student.studentId)} onChange={(event) => { setDrafts((rows) => ({ ...rows, [key]: event.target.value })); setModified((rows) => new Set(rows).add(key)) }} /></td>})}<td className="p-3 text-center font-semibold tabular-nums">{average == null ? '—' : average.toFixed(2)}</td></tr>
        })}</tbody>
      </table>
    </div>
  </div>
}

function GradebookDragTarget({ id, label, children }: { id: string; label: string; children: React.ReactNode }) {
  const draggable = useDraggable({ id })
  const droppable = useDroppable({ id })
  const setNodeRef = React.useCallback((node: HTMLDivElement | null) => {
    draggable.setNodeRef(node)
    droppable.setNodeRef(node)
  }, [draggable.setNodeRef, droppable.setNodeRef])
  return (
    <div
      ref={setNodeRef}
      className={cn('relative flex min-w-0 items-center gap-0.5', droppable.isOver && 'ring-2 ring-primary/50', draggable.isDragging && 'z-50 opacity-60')}
      style={{ transform: CSS.Translate.toString(draggable.transform) }}
    >
      <button
        ref={draggable.setActivatorNodeRef}
        type="button"
        className="inline-flex h-6 w-4 shrink-0 touch-none items-center justify-center rounded text-muted-foreground/70 hover:bg-black/10 hover:text-foreground"
        aria-label={`Arrastrar ${label}`}
        title={`Arrastrar ${label}`}
        {...draggable.attributes}
        {...draggable.listeners}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      {children}
    </div>
  )
}

function GradebookActions({ name, children }: { name: string; children: React.ReactNode }) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground hover:bg-black/10 hover:text-foreground focus-visible:ring-2 focus-visible:ring-primary"
          aria-label={`Acciones de ${name}`}
          title={`Acciones de ${name}`}
        >
          <Ellipsis className="h-4 w-4" aria-hidden />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="max-w-[calc(100vw-2rem)]">
        <DropdownMenuLabel className="break-words">{name}</DropdownMenuLabel>
        <DropdownMenuSeparator />
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function GradebookAddColumn({ groupName, onClick }: { groupName: string; onClick: () => void }) {
  return (
    <button
      type="button"
      className="inline-flex shrink-0 items-center gap-0.5 whitespace-nowrap rounded px-1 py-0.5 text-[10px] font-medium leading-tight text-primary hover:bg-primary/10 focus-visible:ring-2 focus-visible:ring-primary"
      aria-label={`Nueva columna en ${groupName}`}
      onClick={onClick}
    >
      <Plus className="h-3 w-3" aria-hidden /> Columna
    </button>
  )
}

type GradebookActivity = GradesReportData['insumos'][number]['activities'][number]

function ActivityImprovementDialog({ activity, onClose }: { activity: GradebookActivity; onClose: () => void }) {
  const [drafts, setDrafts] = React.useState<Record<string, string>>({})
  const grades = useGradesByActivity(activity.id)
  const save = useBulkSaveGrades()
  const maxScore = Number(activity.maxScore)
  const canImprove = (grade: StudentGrade) => grade.score != null && !grade.closedPlanId && grade.status !== 'excusado'
  const changes = (grades.data ?? []).flatMap((grade): GradeInput[] => {
    const raw = drafts[grade.studentId]
    if (raw === undefined || !canImprove(grade)) return []
    const improvement = raw.trim() === '' ? null : Number(raw.replace(',', '.'))
    return improvement === grade.reinforcementScore ? [] : [
      { studentId: grade.studentId, activityId: activity.id, reinforcementScore: improvement },
    ]
  })
  const invalid = changes.some(({ reinforcementScore }) =>
    reinforcementScore != null && (!Number.isFinite(reinforcementScore) || reinforcementScore < 0 || reinforcementScore > maxScore),
  )

  async function discardChanges(action: () => void) {
    if (save.isPending) return
    if (changes.length === 0 || await confirmDialog({
      title: '¿Descartar los cambios?',
      description: 'Las notas de mejora que todavía no guardaste se perderán.',
      confirmText: 'Descartar',
      destructive: true,
    })) action()
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) void discardChanges(onClose) }}>
      <DialogContent className="max-h-[90dvh] grid-rows-[auto_minmax(0,1fr)_auto] gap-3 overflow-hidden rounded-lg p-4 sm:max-w-2xl sm:p-6">
        <DialogHeader className="pr-8">
          <DialogTitle>Mejora individual</DialogTitle>
          <DialogDescription>{activity.name} · {activity.activityType.name}. Registra la segunda nota de la actividad.</DialogDescription>
        </DialogHeader>
        <div className="min-h-0 max-h-[52dvh] overflow-auto rounded-md border">
          {grades.isLoading ? <PageLoader /> : grades.isError ? (
            <p role="alert" className="p-3 text-sm text-destructive">{getErrorMessage(grades.error)}</p>
          ) : !grades.data?.length ? (
            <p className="p-3 text-sm text-muted-foreground">Sin estudiantes en esta actividad.</p>
          ) : (
            <table className="w-full text-xs sm:text-sm">
              <thead className="sticky top-0 z-10 bg-muted">
                <tr className="text-left">
                  <th scope="col" className="p-2">Estudiante</th>
                  <th scope="col" className="p-2 text-center">Original</th>
                  <th scope="col" className="p-2 text-center">Mejora /{maxScore}</th>
                  <th scope="col" className="p-2 text-center">Actual</th>
                </tr>
              </thead>
              <tbody>
                {grades.data.map(grade => (
                  <tr key={grade.studentId} className="border-t">
                    <th scope="row" className="p-2 text-left font-medium [overflow-wrap:anywhere]">
                      {grade.studentName}
                      {grade.closedPlanId && <span className="block text-xs font-normal text-muted-foreground">Refuerzo finalizado</span>}
                    </th>
                    <td className="p-2 text-center tabular-nums">{grade.score ?? '—'}</td>
                    <td className="p-1">
                      <Input
                        aria-label={`Mejora de ${grade.studentName}`}
                        type="number"
                        min={0}
                        max={maxScore}
                        step="0.01"
                        inputMode="decimal"
                        className="mx-auto h-8 w-16 px-1 text-center text-sm"
                        title={!canImprove(grade) && grade.score == null ? 'Registra primero la nota original' : undefined}
                        disabled={!canImprove(grade) || save.isPending}
                        value={drafts[grade.studentId] ?? grade.reinforcementScore ?? ''}
                        onChange={event => setDrafts(value => ({ ...value, [grade.studentId]: event.target.value }))}
                      />
                    </td>
                    <td className="p-2 text-center tabular-nums">{grade.effectiveScore ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
        <div className="space-y-2">
          {invalid && <p role="alert" className="text-xs text-destructive">La mejora debe estar entre 0 y {maxScore}.</p>}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" disabled={save.isPending} onClick={() => { void discardChanges(onClose) }}>Cerrar</Button>
            <Button type="button" loading={save.isPending} disabled={!changes.length || invalid} onClick={() => save.mutate(changes, { onSuccess: onClose })}>
              Guardar mejoras
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function SpreadsheetGradebook({
  courseAssignmentId,
  periodId,
  scale,
  highlightActivityId,
  eligibleImprovementTypes,
  agreementActive,
}: {
  courseAssignmentId: string
  periodId: string
  scale: number
  highlightActivityId?: string
  eligibleImprovementTypes?: string[]
  agreementActive: boolean
}) {
  const groupStyles = [
    'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-200',
    'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
    'bg-violet-50 text-violet-800 dark:bg-violet-950/40 dark:text-violet-200',
    'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-200',
    'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-200',
  ]
  const groupDivider = 'border-l-slate-300 dark:border-l-slate-600'
  const qc = useQueryClient()
  const [drafts, setDrafts] = React.useState<Record<string, string>>({})
  const [modified, setModified] = React.useState<Set<string>>(new Set())
  const [saveStatus, setSaveStatus] = React.useState<'saved' | 'pending' | 'saving' | 'error'>('saved')
  const draftsRef = React.useRef<Record<string, string>>({})
  const modifiedRef = React.useRef<Set<string>>(new Set())
  const savingRef = React.useRef<Promise<void> | null>(null)
  const autosaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null)
  const [highlightVisible, setHighlightVisible] = React.useState(false)
  const [createOpen, setCreateOpen] = React.useState(false)
  const [createGroupOpen, setCreateGroupOpen] = React.useState(false)
  const [columnName, setColumnName] = React.useState('')
  const [columnTypeId, setColumnTypeId] = React.useState('')
  const [improvementActivityId, setImprovementActivityId] = React.useState('')
  const [groupId, setGroupId] = React.useState('')
  const [newGroupName, setNewGroupName] = React.useState('')
  const [organizeActivityId, setOrganizeActivityId] = React.useState('')
  const [organizeActivityName, setOrganizeActivityName] = React.useState('')
  const [organizeOriginalName, setOrganizeOriginalName] = React.useState('')
  const [organizeOriginalGroupId, setOrganizeOriginalGroupId] = React.useState('')
  const [organizeIsProject, setOrganizeIsProject] = React.useState(false)
  const [fillActivityId, setFillActivityId] = React.useState('')
  const [fillColumnValue, setFillColumnValue] = React.useState('')
  const [moveGroupId, setMoveGroupId] = React.useState('')
  const [editGroupId, setEditGroupId] = React.useState('')
  const [editGroupName, setEditGroupName] = React.useState('')
  const [reordering, setReordering] = React.useState(false)
  const [dragGroupOrder, setDragGroupOrder] = React.useState<string[] | null>(null)
  const dragSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 300, tolerance: 8 } }),
  )
  const openCreateColumn = (targetGroupId = '') => {
    setColumnName('')
    setColumnTypeId('')
    setGroupId(targetGroupId)
    setNewGroupName('')
    setCreateOpen(true)
  }

  const openCreateGroup = () => {
    setNewGroupName('')
    setCreateGroupOpen(true)
  }

  const { data, isLoading } = useQuery({
    queryKey: ['grades-grid', courseAssignmentId, periodId],
    queryFn: () => getGradesReport({ courseAssignmentId, periodId }),
    refetchOnMount: 'always',
  })
  const { data: activityTypes = [] } = useQuery({ queryKey: ['activity-types'], queryFn: activitiesApi.getTypes })
  const formativeTypes = activityTypes.filter(type => type.isActive && !['exam', 'project'].includes(type.code))
  const columnType = groupId === '__project__'
    ? activityTypes.find(type => type.isActive && type.code === 'project')
    : formativeTypes.find(type => type.id === columnTypeId) ?? formativeTypes[0]
  const { data: insumos = [] } = useQuery({
    queryKey: ['insumos', courseAssignmentId, periodId],
    queryFn: () => activitiesApi.getInsumos(courseAssignmentId, periodId),
    refetchOnMount: 'always',
  })
  React.useEffect(() => {
    setDrafts({})
    setModified(new Set())
    setImprovementActivityId('')
    draftsRef.current = {}
    modifiedRef.current = new Set()
    setSaveStatus('saved')
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
  }, [courseAssignmentId, periodId])
  React.useEffect(() => () => { if (autosaveTimer.current) clearTimeout(autosaveTimer.current) }, [])
  React.useEffect(() => {
    if (!highlightActivityId || !data) return
    const timer = window.setTimeout(() => {
      const header = document.getElementById(`grade-column-${highlightActivityId}`)
      if (!header) return
      setHighlightVisible(true)
      header.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' })
      const firstInput = document.querySelector<HTMLInputElement>(`[data-grade-activity="${highlightActivityId}"] input`)
      window.setTimeout(() => firstInput?.focus({ preventScroll: true }), 350)
    }, 100)
    const clear = window.setTimeout(() => setHighlightVisible(false), 6000)
    return () => { window.clearTimeout(timer); window.clearTimeout(clear) }
  }, [highlightActivityId, data])

  const createColumn = useMutation({
    mutationFn: async () => {
      const name = columnName.trim()
      if (!name) throw new Error('Escribe un nombre para la columna')
      if (!columnType) throw new Error(groupId === '__project__' ? 'No existe el tipo de proyecto' : 'No existe un tipo de actividad formativa disponible')
      const targetGroupId = groupId
      const activity = await activitiesApi.createActivity({
        name,
        description: undefined,
        maxScore: scale,
        activityDate: new Date().toISOString().slice(0, 10),
        activityTypeId: columnType.id,
        insumoId: targetGroupId === '__project__' ? undefined : targetGroupId || undefined,
        courseAssignmentId,
        academicPeriodId: periodId,
        metadata: {},
      })
      return activitiesApi.publishActivity(activity.id, true)
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['activities', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['insumos', courseAssignmentId, periodId] }),
      ])
      setCreateOpen(false)
      setColumnName('')
      setGroupId('')
      setNewGroupName('')
      toast.success('Columna creada. Ya puedes calificarla.')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const createGroup = useMutation({
    mutationFn: () => activitiesApi.createInsumo({
      courseAssignmentId,
      academicPeriodId: periodId,
      name: newGroupName.trim(),
      sortOrder: insumos.length,
      weight: 0,
    }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['insumos', courseAssignmentId, periodId] })
      setCreateGroupOpen(false)
      setNewGroupName('')
      toast.success('Grupo creado. Puedes agregarle columnas cuando quieras.')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const saveColumn = useMutation({
    mutationFn: async () => {
      if (organizeActivityName.trim() !== organizeOriginalName) {
        await activitiesApi.updateActivity(organizeActivityId, { name: organizeActivityName.trim() })
      }
      if (!organizeIsProject && moveGroupId && moveGroupId !== organizeOriginalGroupId) {
        await activitiesApi.assignInsumo(organizeActivityId, moveGroupId)
      }
    },
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['activities', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['tasks'] }),
      ])
      setOrganizeActivityId('')
      setOrganizeActivityName('')
      setMoveGroupId('')
      toast.success('Columna actualizada')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const deleteColumn = useMutation({
    mutationFn: (id: string) => activitiesApi.deleteActivity(id),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['activities', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] }),
      ])
      setOrganizeActivityId('')
      setOrganizeActivityName('')
      setMoveGroupId('')
      toast.success('Actividad eliminada de este trimestre')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const updateGroup = useMutation({
    mutationFn: () => activitiesApi.updateInsumo(editGroupId, { name: editGroupName.trim() }),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['insumos', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] }),
      ])
      setEditGroupId('')
      setEditGroupName('')
      toast.success('Nombre del insumo actualizado')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const deleteGroup = useMutation({
    mutationFn: (id: string) => activitiesApi.deleteInsumo(id),
    onSuccess: async () => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ['insumos', courseAssignmentId, periodId] }),
        qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] }),
      ])
      setEditGroupId('')
      setEditGroupName('')
      toast.success('Insumo vacío eliminado de este trimestre')
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  if (isLoading) return <PageLoader />
  if (!data) return <EmptyState icon={GraduationCap} title="Sin estudiantes" description="No hay estudiantes disponibles para construir el libro de notas" />

  const rawGroups = data.insumos.flatMap((insumo) => {
    const regular = insumo.activities.filter((activity) => !['exam', 'project'].includes(activity.activityType.code))
    const exam = insumo.activities.filter((activity) => activity.activityType.code === 'exam')
    const project = insumo.activities.filter((activity) => activity.activityType.code === 'project')
    return [
      ...(regular.length ? [{ id: insumo.id, name: insumo.name, activities: regular }] : []),
      ...(exam.length ? [{ id: `${insumo.id}-exam`, name: 'Examen', activities: exam }] : []),
      ...(project.length ? [{ id: `${insumo.id}-project`, name: `Proyecto ${data.assignment.projectWeight ?? data.assignment.examWeight / 2}%`, activities: project }] : []),
    ]
  })
  const emptyGroups = insumos.filter((insumo) => !data.insumos.some((reportGroup) => reportGroup.id === insumo.id && reportGroup.activities.length > 0))
  const baseFormativeGroups = [
    ...rawGroups.filter((group) => group.activities[0]?.activityType.code !== 'exam' && group.activities[0]?.activityType.code !== 'project'),
    ...emptyGroups.map((group) => ({ id: group.id, name: group.name, activities: [] as typeof rawGroups[number]['activities'] })),
  ]
  const formativeGroups = dragGroupOrder
    ? [...baseFormativeGroups].sort((a, b) => dragGroupOrder.indexOf(a.id) - dragGroupOrder.indexOf(b.id))
    : baseFormativeGroups
  const projectWeight = data.assignment.projectWeight ?? data.assignment.examWeight / 2
  const summativeGroups = rawGroups
    .filter((group) => ['exam', 'project'].includes(group.activities[0]?.activityType.code ?? ''))
    .sort((a, b) => Number(b.activities[0]?.activityType.code === 'project') - Number(a.activities[0]?.activityType.code === 'project'))
  const hasProjectGroup = summativeGroups.some((group) => group.activities[0]?.activityType.code === 'project')
  const groups = [...formativeGroups, ...summativeGroups]
  const columns = groups.flatMap((group, groupIndex) => group.activities.map((activity, activityIndex) => ({
    ...activity,
    insumoId: group.id,
    groupName: group.name,
    groupIndex,
    isGroupStart: activityIndex === 0,
  })))
  const editedColumn = columns.find(column => column.id === organizeActivityId)
  const improvementActivity = columns.find(column => column.id === improvementActivityId)
  const canImproveColumn = (column: GradebookActivity) => !!eligibleImprovementTypes && (
    eligibleImprovementTypes.includes(column.activityTypeId) || (agreementActive && eligibleImprovementTypes.length === 0)
  )
  const hasColumnEdits = organizeActivityName.trim() !== organizeOriginalName ||
    (!organizeIsProject && !!moveGroupId && moveGroupId !== organizeOriginalGroupId)
  const formativeWeight = 100 - data.assignment.examWeight
  const formativeColumnCount = formativeGroups.reduce((total, group) => total + group.activities.length, 0)
  const indexedColumns = new Map(columns.map((column, index) => [column.id, { column, index }]))
  const formativeSlots = formativeGroups.flatMap((group): Array<{ column: typeof columns[number]; index: number } | { group: typeof group }> =>
    group.activities.length ? group.activities.map(activity => indexedColumns.get(activity.id)!) : [{ group }],
  )
  const examWeight = Math.max(0, data.assignment.examWeight - projectWeight)
  const handleDeleteGroup = async (group: { id: string; name: string }) => {
    if (!emptyGroups.some(item => item.id === group.id)) return
    const confirmed = await confirmDialog({
      title: `¿Eliminar el insumo “${group.name}”?`,
      description: 'Se eliminará únicamente de esta materia y este trimestre. Solo es posible porque no contiene actividades.',
      confirmText: 'Eliminar insumo',
      destructive: true,
    })
    if (confirmed) deleteGroup.mutate(group.id)
  }
  const handleDeleteColumn = async (column: GradebookActivity) => {
    const linkedTask = column.task
    const confirmed = await confirmDialog({
      title: `¿Eliminar la actividad “${column.name}”?`,
      description: linkedTask
        ? `Está ligada al deber “${linkedTask.title}”. Se quitará únicamente la columna de Notas; el deber, sus instrucciones y archivos se conservarán. Desde Deberes podrás usar “Agregar nuevamente a Notas”. Si contiene calificaciones, AULEKA impedirá eliminarla.`
        : 'Se eliminará únicamente de esta materia y este trimestre. Si ya contiene calificaciones registradas, AULEKA impedirá la eliminación para protegerlas.',
      confirmText: 'Eliminar actividad',
      destructive: true,
    })
    if (confirmed) deleteColumn.mutate(column.id)
  }
  const refreshGradebookOrder = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['insumos', courseAssignmentId, periodId] }),
      qc.invalidateQueries({ queryKey: ['activities', courseAssignmentId, periodId] }),
      qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] }),
    ])
  }
  const groupIdFromDragTarget = (targetId: string) => {
    if (targetId.startsWith('group:')) return targetId.slice(6)
    if (targetId.startsWith('activity:')) return columns.find((column) => column.id === targetId.slice(9))?.insumoId
    return undefined
  }
  const handleDragStart = ({ active }: DragStartEvent) => {
    if (String(active.id).startsWith('group:')) setDragGroupOrder(baseFormativeGroups.map((group) => group.id))
  }
  const handleDragOver = ({ active, over }: DragOverEvent) => {
    const source = String(active.id)
    if (!over || !source.startsWith('group:')) return
    const sourceId = source.slice(6)
    const targetId = groupIdFromDragTarget(String(over.id))
    if (!targetId || sourceId === targetId) return
    setDragGroupOrder((current) => {
      if (!current) return current
      const from = current.indexOf(sourceId)
      const to = current.indexOf(targetId)
      if (from < 0 || to < 0) return current
      const next = [...current]
      next.splice(to, 0, next.splice(from, 1)[0])
      return next
    })
  }
  const handleDragEnd = async ({ active, over }: DragEndEvent) => {
    const source = String(active.id)
    const target = over ? String(over.id) : ''
    if (source.startsWith('group:') && dragGroupOrder) {
      const orderedIds = dragGroupOrder.filter((id) => id !== 'no-insumo')
      setReordering(true)
      try {
        await Promise.all(orderedIds.map((id, index) => activitiesApi.reorderInsumo(id, index)))
        setDragGroupOrder(null)
        await refreshGradebookOrder()
        toast.success('Orden de insumos guardado en este trimestre')
      } catch (error) {
        setDragGroupOrder(null)
        toast.error(getErrorMessage(error))
      } finally {
        setReordering(false)
      }
      return
    }
    setDragGroupOrder(null)
    if (!over || active.id === over.id) return
    setReordering(true)
    try {
      if (source.startsWith('activity:')) {
        const activityId = source.slice(9)
        const moving = columns.find((column) => column.id === activityId)
        if (!moving || moving.activityType.code === 'project') return
        const targetActivity = target.startsWith('activity:') ? columns.find((column) => column.id === target.slice(9)) : undefined
        const targetGroupId = target.startsWith('group:') ? target.slice(6) : targetActivity?.insumoId
        if (!targetGroupId || targetGroupId === 'no-insumo' || targetActivity?.activityType.code === 'project') return
        const sourceGroupId = moving.insumoId
        const sourceItems = columns.filter((column) => column.insumoId === sourceGroupId && column.id !== activityId)
        const targetItems = sourceGroupId === targetGroupId
          ? [...sourceItems]
          : columns.filter((column) => column.insumoId === targetGroupId)
        const insertAt = targetActivity ? Math.max(0, targetItems.findIndex((column) => column.id === targetActivity.id)) : targetItems.length
        targetItems.splice(insertAt < 0 ? targetItems.length : insertAt, 0, moving)
        if (sourceGroupId !== targetGroupId) await activitiesApi.assignInsumo(activityId, targetGroupId)
        await Promise.all([
          ...sourceItems.map((column, index) => activitiesApi.reorderActivity(column.id, index)),
          ...targetItems.map((column, index) => activitiesApi.reorderActivity(column.id, index)),
        ])
      }
      await refreshGradebookOrder()
      toast.success('Nuevo orden guardado en este trimestre')
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setReordering(false)
    }
  }
  const handleDragCancel = () => setDragGroupOrder(null)
  const valueOf = (activityId: string, studentId: string) => {
    const key = `${activityId}:${studentId}`
    return Object.prototype.hasOwnProperty.call(drafts, key)
      ? drafts[key]
      : String(data.students.find((row) => row.student.id === studentId)?.grades[activityId] ?? '')
  }
  const payloadFor = (keys: string[], snapshot: Record<string, string>): GradeInput[] => keys.map((key) => {
    const separator = key.indexOf(':')
    const activityId = key.slice(0, separator)
    const studentId = key.slice(separator + 1)
    const raw = snapshot[key]?.trim() ?? ''
    return { activityId, studentId, score: raw === '' ? null : Number(raw.replace(',', '.')) }
  })
  const flushAutoSave = async () => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    const keys = [...modifiedRef.current]
    if (savingRef.current) return savingRef.current
    if (keys.length === 0) return
    const snapshot = { ...draftsRef.current }
    const invalidKeys = keys.filter((key) => {
      const raw = snapshot[key]
      if (raw == null || raw.trim() === '') return false
      const activityId = key.slice(0, key.indexOf(':'))
      const max = columns.find((column) => column.id === activityId)?.maxScore ?? scale
      const value = Number(raw.replace(',', '.'))
      return !Number.isFinite(value) || value < 0 || value > max
    })
    if (invalidKeys.length > 0) {
      setSaveStatus('error')
      return
    }
    setSaveStatus('saving')
    const saving = (async () => {
      let saved = false
      try {
        await activitiesApi.bulkSaveGrades(payloadFor(keys, snapshot))
        saved = true
        await qc.invalidateQueries({ queryKey: ['grades-grid', courseAssignmentId, periodId] })
        const savedKeys = new Set(keys.filter((key) => draftsRef.current[key] === snapshot[key]))
        draftsRef.current = Object.fromEntries(Object.entries(draftsRef.current).filter(([key]) => !savedKeys.has(key)))
        modifiedRef.current = new Set([...modifiedRef.current].filter((key) => !savedKeys.has(key)))
        setDrafts(draftsRef.current)
        setModified(new Set(modifiedRef.current))
        setSaveStatus(modifiedRef.current.size > 0 ? 'pending' : 'saved')
        qc.invalidateQueries({ queryKey: ['dashboard-teacher-today'] })
      } catch (error) {
        setSaveStatus('error')
        toast.error(getErrorMessage(error))
      } finally {
        savingRef.current = null
        if (saved && modifiedRef.current.size > 0) scheduleAutoSave()
      }
    })()
    savingRef.current = saving
    return saving
  }

  const scheduleAutoSave = () => {
    if (autosaveTimer.current) clearTimeout(autosaveTimer.current)
    autosaveTimer.current = setTimeout(() => { void flushAutoSave() }, 1000)
  }
  const updateCell = (activityId: string, studentId: string, value: string) => {
    const key = `${activityId}:${studentId}`
    draftsRef.current = { ...draftsRef.current, [key]: value }
    modifiedRef.current = new Set(modifiedRef.current).add(key)
    setDrafts(draftsRef.current)
    setModified(new Set(modifiedRef.current))
    setSaveStatus('pending')
    scheduleAutoSave()
  }
  const fillEmptyColumnGrades = () => {
    const column = columns.find((item) => item.id === fillActivityId)
    const value = Number(fillColumnValue.replace(',', '.'))
    if (!column || !Number.isFinite(value) || value < 0 || value > column.maxScore) {
      toast.error(`Ingresa una nota entre 0 y ${column?.maxScore ?? scale}`)
      return
    }
    const emptyStudents = data.students.filter((row) => valueOf(column.id, row.student.id).trim() === '')
    if (emptyStudents.length === 0) {
      toast.info('Esta columna no tiene notas vacías')
      return
    }
    emptyStudents.forEach((row) => updateCell(column.id, row.student.id, String(value)))
    toast.success(`${emptyStudents.length} ${emptyStudents.length === 1 ? 'nota completada' : 'notas completadas'}. Se guardarán automáticamente.`)
    setFillActivityId('')
    setFillColumnValue('')
  }
  const invalid = [...modified].filter((key) => {
    const raw = drafts[key]
    if (raw == null || raw.trim() === '') return false
    const activityId = key.split(':')[0]
    const max = columns.find((column) => column.id === activityId)?.maxScore ?? scale
    const value = Number(raw.replace(',', '.'))
    return !Number.isFinite(value) || value < 0 || value > max
  })
  const saveAll = () => {
    if (invalid.length > 0) return toast.error(`Corrige ${invalid.length} ${invalid.length === 1 ? 'nota fuera de rango' : 'notas fuera de rango'}`)
    void flushAutoSave()
  }
  const openImprovement = async (column: GradebookActivity) => {
    await flushAutoSave()
    if (modifiedRef.current.size > 0) {
      toast.error('Guarda las notas pendientes antes de registrar una mejora')
      return
    }
    setImprovementActivityId(column.id)
  }
  const pasteFrom = (studentIndex: number, columnIndex: number, event: React.ClipboardEvent<HTMLInputElement>) => {
    const matrix = event.clipboardData.getData('text').trimEnd().split(/\r?\n/).map((row) => row.split('\t'))
    if (matrix.length === 1 && matrix[0].length === 1) return
    event.preventDefault()
    matrix.forEach((row, rowOffset) => row.forEach((cell, columnOffset) => {
      const student = data.students[studentIndex + rowOffset]
      const column = columns[columnIndex + columnOffset]
      if (student && column) updateCell(column.id, student.student.id, cell.trim())
    }))
    toast.success('Datos pegados desde la hoja de cálculo')
  }
  const navigateGradeCell = (studentIndex: number, columnIndex: number, event: React.KeyboardEvent<HTMLInputElement>) => {
    const movement: Record<string, [number, number]> = {
      ArrowUp: [-1, 0],
      ArrowDown: [1, 0],
      ArrowLeft: [0, -1],
      ArrowRight: [0, 1],
    }
    const delta = movement[event.key]
    if (!delta) {
      if (event.key === 'Enter') event.currentTarget.blur()
      return
    }
    event.preventDefault()
    const nextRow = studentIndex + delta[0]
    const nextColumn = columnIndex + delta[1]
    const next = document.querySelector<HTMLInputElement>(`[data-grade-cell="${nextRow}:${nextColumn}"]`)
    if (next) {
      next.focus()
      next.select()
    }
  }
  const averageNumbers = (values: Array<number | null>) => {
    const valid = values.filter((value): value is number => value != null && Number.isFinite(value))
    return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null
  }
  const liveSummary = (row: GradesReportData['students'][number]) => {
    const normalizedScore = (column: typeof columns[number]) => {
      const raw = valueOf(column.id, row.student.id)
      if (raw.trim() === '') return null
      const value = Number(raw.replace(',', '.'))
      return Number.isFinite(value) ? value / column.maxScore * scale : null
    }
    const groupAverages = formativeGroups
      .filter((group) => group.activities.length > 0)
      .map((group) => averageNumbers(columns.filter((column) => column.insumoId === group.id).map(normalizedScore)))
    const insumosBase = averageNumbers(groupAverages)
    const examAvg = averageNumbers(columns.filter((column) => column.activityType.code === 'exam').map(normalizedScore))
    const projectAvg = averageNumbers(columns.filter((column) => column.activityType.code === 'project').map(normalizedScore))
    const rowHasPending = columns.some((column) => modified.has(`${column.id}:${row.student.id}`))
    if (!rowHasPending) return { insumosBase: row.summary.insumosBase, total: row.summary.total }
    const hasSummative = columns.some((column) => ['exam', 'project'].includes(column.activityType.code))
    const total = hasSummative
      ? (insumosBase ?? 0) * formativeWeight / 100 + (examAvg ?? 0) * examWeight / 100 + (projectAvg ?? 0) * projectWeight / 100
      : insumosBase
    return { insumosBase, total }
  }

  const renderActivityHeader = (column: typeof columns[number], formative: boolean) => {
    const project = column.activityType.code === 'project'
    const title = (
      <div className="flex min-w-0 flex-1 items-center justify-between gap-0.5">
        <span className="min-w-0 truncate text-[11px] font-medium leading-tight sm:text-xs" title={column.name}>{column.name}</span>
        <GradebookActions name={column.name}>
          <DropdownMenuItem onSelect={() => {
            const currentGroupId = formative && column.insumoId !== 'no-insumo' ? column.insumoId : ''
            setOrganizeActivityId(column.id)
            setOrganizeActivityName(column.name)
            setOrganizeOriginalName(column.name)
            setOrganizeOriginalGroupId(currentGroupId)
            setOrganizeIsProject(!formative)
            setMoveGroupId(currentGroupId)
          }}>
            {formative ? 'Editar nombre o insumo' : 'Editar columna'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => { setFillActivityId(column.id); setFillColumnValue('') }}>
            Completar vacías
          </DropdownMenuItem>
          {canImproveColumn(column) && (
            <DropdownMenuItem onSelect={() => { void openImprovement(column) }}>Mejora individual</DropdownMenuItem>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={deleteColumn.isPending} className="text-destructive focus:text-destructive" onSelect={() => { void handleDeleteColumn(column) }}>
            Eliminar actividad
          </DropdownMenuItem>
        </GradebookActions>
      </div>
    )
    return (
      <th
        id={`grade-column-${column.id}`}
        key={column.id}
        scope="col"
        className={cn(
          'min-w-24 max-w-[7.5rem] border px-1 py-0.5 text-left align-top transition-colors sm:min-w-32 sm:max-w-40 sm:px-2',
          column.isGroupStart && 'border-l-2',
          column.isGroupStart && groupDivider,
          highlightVisible && highlightActivityId === column.id && 'bg-primary/15 ring-2 ring-inset ring-primary',
        )}
      >
        {formative ? <GradebookDragTarget id={`activity:${column.id}`} label={column.name}>{title}</GradebookDragTarget> : title}
        {column.isGroupStart && (formative || project) && (
          <div className="flex justify-center">
            <GradebookAddColumn groupName={column.groupName} onClick={() => openCreateColumn(
              project ? '__project__' : column.insumoId === 'no-insumo' ? '' : column.insumoId,
            )} />
          </div>
        )}
      </th>
    )
  }

  return <div className="space-y-2 sm:space-y-3">
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:p-3">
      <div>
        <p className="hidden font-medium sm:block">Libro de notas</p>
        <p className="text-xs text-muted-foreground">
          {data.students.length} estudiantes
          <span className="hidden sm:inline"> · {columns.length} {columns.length === 1 ? 'columna' : 'columnas'}. Escribe o pega directamente desde Excel.</span>
          {' · '}
          <span role="status" className={cn(saveStatus === 'error' && 'font-medium text-destructive', saveStatus === 'saving' && 'text-primary')}>
            {saveStatus === 'saving' ? 'Guardando…' : saveStatus === 'pending' ? 'Cambios pendientes' : saveStatus === 'error' ? 'Error al guardar' : 'Guardado'}
          </span>
        </p>
      </div>
      <div className="grid w-full grid-cols-3 gap-1.5 sm:flex sm:w-auto sm:gap-2">
        <Button type="button" variant="outline" className="min-w-0 gap-1 px-1.5 text-xs sm:gap-2 sm:px-3 sm:text-sm" aria-label="Nuevo insumo" onClick={openCreateGroup}>
          <Plus className="h-4 w-4 shrink-0" /><span className="sm:hidden">Insumo</span><span className="hidden sm:inline">Nuevo insumo</span>
        </Button>
        <Button type="button" variant="outline" className="min-w-0 gap-1 px-1.5 text-xs sm:gap-2 sm:px-3 sm:text-sm" aria-label="Nueva columna" onClick={() => openCreateColumn()}>
          <Plus className="h-4 w-4 shrink-0" /><span className="sm:hidden">Columna</span><span className="hidden sm:inline">Nueva columna</span>
        </Button>
        <Button type="button" className="min-w-0 gap-1 px-1.5 text-xs sm:gap-2 sm:px-3 sm:text-sm" onClick={saveAll} disabled={modified.size === 0 && saveStatus !== 'error'} loading={saveStatus === 'saving'}>
          {saveStatus !== 'saving' && <Save className="h-4 w-4 shrink-0" />}
          {saveStatus === 'error' ? 'Reintentar' : <>Guardar<span className="hidden sm:inline"> ahora{modified.size > 0 ? ` (${modified.size})` : ''}</span></>}
        </Button>
      </div>
    </div>

    {columns.length === 0 && <p className="rounded-lg border border-dashed border-primary/40 bg-primary/5 px-3 py-2 text-xs sm:text-sm">Agrega una columna para empezar a calificar.</p>}
    <DndContext sensors={dragSensors} onDragStart={handleDragStart} onDragOver={handleDragOver} onDragEnd={handleDragEnd} onDragCancel={handleDragCancel}>
      <div
        role="region"
        aria-label="Tabla del libro de notas"
        tabIndex={0}
        className={cn('gradebook-scroll max-h-[65dvh] w-full min-w-0 max-w-full touch-auto overflow-auto rounded-lg border bg-background focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary', reordering && 'pointer-events-none opacity-80')}
      >
        <table className="w-max min-w-full border-collapse text-sm">
          <thead className="sticky top-0 z-20 text-xs sm:text-sm">
            <tr className="bg-muted">
              <th rowSpan={2} scope="col" className="sticky left-0 z-30 w-32 min-w-32 max-w-32 border bg-muted px-2 py-1 text-left sm:w-52 sm:min-w-52 sm:max-w-52 sm:px-3">Estudiante</th>
              {formativeGroups.map((group, groupIndex) => (
                <th
                  key={group.id}
                  colSpan={Math.max(1, group.activities.length)}
                  className={cn('border border-l-2 px-1 py-0.5 text-left font-semibold sm:px-2', groupStyles[groupIndex % groupStyles.length], groupDivider)}
                >
                  <GradebookDragTarget id={`group:${group.id}`} label={group.name}>
                    <div className="flex min-w-0 flex-1 items-center gap-1">
                      <span className="truncate" title={group.name}>{group.name}</span>
                      {group.id !== 'no-insumo' && (
                        <GradebookActions name={group.name}>
                          <DropdownMenuItem onSelect={() => { setEditGroupId(group.id); setEditGroupName(group.name) }}>Editar insumo</DropdownMenuItem>
                          {group.activities.length === 0 && (
                            <DropdownMenuItem disabled={deleteGroup.isPending} className="text-destructive focus:text-destructive" onSelect={() => { void handleDeleteGroup(group) }}>
                              Eliminar insumo
                            </DropdownMenuItem>
                          )}
                        </GradebookActions>
                      )}
                    </div>
                  </GradebookDragTarget>
                </th>
              ))}
              <th rowSpan={2} scope="col" className={cn('min-w-20 border border-l-2 bg-slate-100 px-1 py-1 text-center text-xs leading-tight dark:bg-slate-900 sm:min-w-24 sm:px-2', groupDivider)}>
                Prom. insumos
                <div className="text-[10px] font-normal text-muted-foreground">Aporte {formativeWeight}%</div>
              </th>
              {!hasProjectGroup && (
                <th className={cn('border border-l-2 bg-violet-50 px-1 py-0.5 text-center font-semibold text-violet-800 dark:bg-violet-950/40 dark:text-violet-200', groupDivider)}>
                  Proyecto {projectWeight}%
                </th>
              )}
              {summativeGroups.map((group, offset) => (
                <th key={group.id} colSpan={group.activities.length} className={cn(
                  'border border-l-2 px-1 py-0.5 text-center font-semibold',
                  groupStyles[(formativeGroups.length + offset) % groupStyles.length],
                  groupDivider,
                )}>{group.name}</th>
              ))}
              <th rowSpan={2} scope="col" className={cn('min-w-20 border border-l-2 bg-muted px-2 py-1 text-center', groupDivider)}>Final</th>
            </tr>
            <tr className="bg-muted">
              {formativeSlots.map(slot => 'column' in slot ? renderActivityHeader(slot.column, true) : (
                <th key={`empty-${slot.group.id}`} scope="col" className={cn('min-w-24 border border-l-2 px-1 py-0.5 text-center sm:min-w-32', groupDivider)}>
                  <GradebookAddColumn groupName={slot.group.name} onClick={() => openCreateColumn(slot.group.id)} />
                </th>
              ))}
              {!hasProjectGroup && (
                <th scope="col" className={cn('min-w-24 border border-l-2 bg-violet-50/40 px-1 py-0.5 text-center sm:min-w-32 dark:bg-violet-950/10', groupDivider)}>
                  <GradebookAddColumn groupName="Proyecto" onClick={() => openCreateColumn('__project__')} />
                </th>
              )}
              {columns.slice(formativeColumnCount).map(column => renderActivityHeader(column, false))}
            </tr>
          </thead>
          <tbody>{data.students.map((row, studentIndex) => {
            const currentSummary = liveSummary(row)
            return <tr key={row.student.id} className="hover:bg-muted/20">
            <th scope="row" className="sticky left-0 z-10 w-32 min-w-32 max-w-32 whitespace-normal border bg-background px-2 py-1.5 text-left text-[11px] font-medium leading-tight [overflow-wrap:anywhere] sm:w-52 sm:min-w-52 sm:max-w-52 sm:px-3 sm:text-xs">
              <span className="block">{row.student.profile.lastName}</span>
              <span className="block font-normal text-muted-foreground">{row.student.profile.firstName}</span>
            </th>
            {formativeSlots.map(slot => {
              if ('group' in slot) {
                return <td key={`empty-${slot.group.id}-${row.student.id}`} className={cn('min-w-24 border border-l-2 bg-muted/5 sm:min-w-32', groupDivider)} />
              }
              const { column, index: columnIndex } = slot
              const key = `${column.id}:${row.student.id}`
              const raw = valueOf(column.id, row.student.id)
              const numeric = raw === '' ? null : Number(raw.replace(',', '.'))
              const outOfRange = numeric != null && (!Number.isFinite(numeric) || numeric < 0 || numeric > column.maxScore)
              return <td key={column.id} data-grade-activity={column.id} className={cn('border p-1 transition-colors sm:p-1.5', column.isGroupStart && 'border-l-2', column.isGroupStart && groupDivider, modified.has(key) && 'bg-amber-50/70', highlightVisible && highlightActivityId === column.id && 'bg-primary/5')}>
                <Input type="number" min={0} max={column.maxScore} step="0.01" inputMode="decimal" value={raw}
                  data-grade-cell={`${studentIndex}:${columnIndex}`}
                  aria-label={`${column.name} de ${row.student.profile.firstName} ${row.student.profile.lastName}`}
                  aria-invalid={outOfRange || undefined}
                  className={cn('mx-auto h-8 w-16 px-1 text-center sm:w-20 sm:px-2', modified.has(key) && 'border-amber-400', outOfRange && 'border-destructive')}
                  onChange={(event) => updateCell(column.id, row.student.id, event.target.value)}
                  onKeyDown={(event) => navigateGradeCell(studentIndex, columnIndex, event)}
                  onBlur={() => { if (modifiedRef.current.has(key)) void flushAutoSave() }}
                  onPaste={(event) => pasteFrom(studentIndex, columnIndex, event)} />
              </td>
            })}
            <td className={cn('border border-l-2 bg-slate-100 px-2 py-2 text-center text-xs font-medium tabular-nums dark:bg-slate-900', groupDivider)}>{currentSummary.insumosBase == null ? '—' : <><div>{currentSummary.insumosBase.toFixed(2)}</div><div className="mt-1 whitespace-nowrap text-[10px] text-muted-foreground">Aporta {(currentSummary.insumosBase * formativeWeight / 100).toFixed(2)} / {(scale * formativeWeight / 100).toFixed(0)}</div></>}</td>
            {!hasProjectGroup && <td className={cn('min-w-28 border border-l-2 bg-violet-50/20 sm:min-w-32 dark:bg-violet-950/10', groupDivider)} />}
            {columns.slice(formativeColumnCount).map((column, summativeIndex) => {
              const columnIndex = formativeColumnCount + summativeIndex
              const key = `${column.id}:${row.student.id}`
              const raw = valueOf(column.id, row.student.id)
              const numeric = raw === '' ? null : Number(raw.replace(',', '.'))
              const outOfRange = numeric != null && (!Number.isFinite(numeric) || numeric < 0 || numeric > column.maxScore)
              return <td key={column.id} data-grade-activity={column.id} className={cn('border p-1 transition-colors sm:p-1.5', column.isGroupStart && 'border-l-2', column.isGroupStart && groupDivider, modified.has(key) && 'bg-amber-50/70', highlightVisible && highlightActivityId === column.id && 'bg-primary/5')}>
                <Input type="number" min={0} max={column.maxScore} step="0.01" inputMode="decimal" value={raw} data-grade-cell={`${studentIndex}:${columnIndex}`} aria-label={`${column.name} de ${row.student.profile.firstName} ${row.student.profile.lastName}`} aria-invalid={outOfRange || undefined} className={cn('mx-auto h-8 w-16 px-1 text-center sm:w-20 sm:px-2', modified.has(key) && 'border-amber-400', outOfRange && 'border-destructive')} onChange={(event) => updateCell(column.id, row.student.id, event.target.value)} onKeyDown={(event) => navigateGradeCell(studentIndex, columnIndex, event)} onBlur={() => { if (modifiedRef.current.has(key)) void flushAutoSave() }} onPaste={(event) => pasteFrom(studentIndex, columnIndex, event)} />
                {column.activityType.code === 'project' && numeric != null && Number.isFinite(numeric) && <div className="mt-1 whitespace-nowrap text-center text-[10px] font-medium text-violet-700 dark:text-violet-300">Aporta {(numeric * projectWeight / 100).toFixed(2)} / {(column.maxScore * projectWeight / 100).toFixed(0)}</div>}
              </td>
            })}
            <td className={cn('border border-l-2 bg-muted/20 px-2 py-2 text-center font-semibold tabular-nums', groupDivider)}>{currentSummary.total == null ? '—' : currentSummary.total.toFixed(2)}</td>
          </tr>})}</tbody>
        </table>
      </div>
    </DndContext>

    {improvementActivity && <ActivityImprovementDialog activity={improvementActivity} onClose={() => setImprovementActivityId('')} />}

    <Dialog open={createOpen} onOpenChange={setCreateOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nueva columna</DialogTitle><DialogDescription>La columna se guarda como una actividad del período.</DialogDescription></DialogHeader>
        <div className="space-y-4 py-2">
          <div><label htmlFor="grade-column-name" className="mb-1 block text-sm font-medium">Nombre</label><Input id="grade-column-name" autoFocus placeholder="Ej. Deber 1" maxLength={200} value={columnName} onChange={(event) => setColumnName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && columnName.trim() && columnType && !createColumn.isPending) createColumn.mutate() }} /></div>
          {groupId === '__project__' ? (
            <p className="text-sm font-medium">Tipo de actividad: {columnType?.name ?? 'Proyecto'}</p>
          ) : (
            <div>
              <label htmlFor="grade-column-type" className="mb-1 block text-sm font-medium">Tipo de actividad</label>
              <Select value={columnType?.id ?? ''} onValueChange={setColumnTypeId} disabled={!formativeTypes.length}>
                <SelectTrigger id="grade-column-type"><SelectValue placeholder="Seleccionar tipo" /></SelectTrigger>
                <SelectContent>
                  {formativeTypes.map(type => <SelectItem key={type.id} value={type.id}>{type.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {groupId !== '__project__' && <div><label className="mb-1 block text-sm font-medium">Grupo</label><Select value={groupId || '__none__'} onValueChange={(value) => setGroupId(value === '__none__' ? '' : value)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="__none__">Sin agrupar</SelectItem>{insumos.map((insumo) => <SelectItem key={insumo.id} value={insumo.id}>{insumo.name}</SelectItem>)}</SelectContent></Select></div>}
        </div>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setCreateOpen(false)}>Cancelar</Button><Button type="button" onClick={() => createColumn.mutate()} loading={createColumn.isPending} disabled={!columnName.trim() || !columnType}>Crear columna</Button></div>
      </DialogContent>
    </Dialog>

    <Dialog open={createGroupOpen} onOpenChange={setCreateGroupOpen}>
      <DialogContent>
        <DialogHeader><DialogTitle>Nuevo insumo</DialogTitle><DialogDescription>Crea el grupo primero. Después podrás agregar o mover columnas desde la tabla.</DialogDescription></DialogHeader>
        <div className="py-2"><label htmlFor="new-insumo-name" className="mb-1 block text-sm font-medium">Nombre del insumo</label><Input id="new-insumo-name" autoFocus placeholder="Ej. Deberes" maxLength={100} value={newGroupName} onChange={(event) => setNewGroupName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && newGroupName.trim()) createGroup.mutate() }} /></div>
        <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={() => setCreateGroupOpen(false)}>Cancelar</Button><Button type="button" onClick={() => createGroup.mutate()} loading={createGroup.isPending} disabled={!newGroupName.trim()}>Crear insumo</Button></div>
      </DialogContent>
    </Dialog>

    <Dialog open={!!editGroupId} onOpenChange={(open) => { if (!open) { setEditGroupId(''); setEditGroupName('') } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Editar insumo</DialogTitle><DialogDescription>Cambia el nombre del grupo. Las columnas y calificaciones no se modificarán.</DialogDescription></DialogHeader>
        <div className="py-2"><label htmlFor="edit-insumo-name" className="mb-1 block text-sm font-medium">Nombre del insumo</label><Input id="edit-insumo-name" autoFocus maxLength={100} value={editGroupName} onChange={(event) => setEditGroupName(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && editGroupName.trim()) updateGroup.mutate() }} /></div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setEditGroupId('')}>Cancelar</Button>
          <Button type="button" onClick={() => updateGroup.mutate()} loading={updateGroup.isPending} disabled={!editGroupName.trim()}>Guardar nombre</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={!!organizeActivityId} onOpenChange={(open) => { if (!open) { setOrganizeActivityId(''); setOrganizeActivityName(''); setMoveGroupId('') } }}>
      <DialogContent>
        <DialogHeader><DialogTitle>Editar columna</DialogTitle><DialogDescription>Tipo de actividad: {editedColumn?.activityType.name}. Cambia el nombre{organizeIsProject ? '' : ' o muévela al insumo correcto'}. Las notas registradas se conservan.</DialogDescription></DialogHeader>
        <div className="space-y-4 py-2"><div><label htmlFor="edit-activity-name" className="mb-1 block text-sm font-medium">Nombre de la columna</label><Input id="edit-activity-name" autoFocus maxLength={200} value={organizeActivityName} onChange={(event) => setOrganizeActivityName(event.target.value)} /></div>{!organizeIsProject && <div><label className="mb-1 block text-sm font-medium">Insumo</label><Select value={moveGroupId} onValueChange={setMoveGroupId}><SelectTrigger><SelectValue placeholder="Selecciona un insumo" /></SelectTrigger><SelectContent>{insumos.map((insumo) => <SelectItem key={insumo.id} value={insumo.id}>{insumo.name}</SelectItem>)}</SelectContent></Select></div>}</div>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => setOrganizeActivityId('')}>Cancelar</Button>
          <Button type="button" onClick={() => saveColumn.mutate()} loading={saveColumn.isPending} disabled={!organizeActivityName.trim() || !hasColumnEdits}>Guardar cambios</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    <Dialog open={!!fillActivityId} onOpenChange={(open) => { if (!open) { setFillActivityId(''); setFillColumnValue('') } }}>
      <DialogContent className="max-w-sm">
        <DialogHeader><DialogTitle>Completar notas</DialogTitle><DialogDescription>Asigna una misma nota a quienes todavía están vacíos en “{columns.find((item) => item.id === fillActivityId)?.name}”. Las notas existentes no cambiarán.</DialogDescription></DialogHeader>
        <div className="space-y-2 py-2"><label htmlFor="fill-column-value" className="block text-sm font-medium">Nota para todos los vacíos</label><Input id="fill-column-value" autoFocus type="number" min={0} max={columns.find((item) => item.id === fillActivityId)?.maxScore ?? scale} step={0.01} inputMode="decimal" value={fillColumnValue} onChange={(event) => setFillColumnValue(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter' && fillColumnValue !== '') fillEmptyColumnGrades() }} placeholder={`0 a ${columns.find((item) => item.id === fillActivityId)?.maxScore ?? scale}`} className="text-center text-lg" /><p className="text-xs text-muted-foreground">{fillActivityId ? data.students.filter((row) => valueOf(fillActivityId, row.student.id).trim() === '').length : 0} estudiantes sin nota.</p></div>
        <DialogFooter><Button type="button" variant="outline" onClick={() => setFillActivityId('')}>Cancelar</Button><Button type="button" onClick={fillEmptyColumnGrades} disabled={fillColumnValue === ''}>Completar notas</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  </div>
}

function GradesPage({ mode, teacherDefaults, onPendingChange, onOpenPreparatory, ignoreAssignmentLink }: {
  mode: 'entry' | 'summary'
  teacherDefaults: ReturnType<typeof useTeacherDefaults>
  onPendingChange: (dirty: boolean) => void
  ignoreAssignmentLink: boolean
  onOpenPreparatory?: () => void
}) {
  const qc = useQueryClient()
  const user = useAuthStore((state) => state.user)
  const { hasAnyRole, hasPermission } = usePermissions()
  const isStudentOrGuardian = hasAnyRole('student', 'guardian')
  const [searchParams] = useSearchParams()
  const requestedAssignmentId = isStudentOrGuardian || ignoreAssignmentLink ? '' : (searchParams.get('assignmentId') ?? '')
  const requestedPeriodId = isStudentOrGuardian ? '' : (searchParams.get('periodId') ?? '')
  const requestedActivityId = isStudentOrGuardian || ignoreAssignmentLink ? '' : (searchParams.get('activityId') ?? '')

  const { data: gradingConfig } = useGradingConfig()

  // Student: load their own assignments + periods (backend resolves the active year)
  const { data: myData, isSuccess: myDataLoaded } = useQuery({
    queryKey: ['my-course-assignments'],
    queryFn: () => academicApi.getMyAssignments(),
    enabled: isStudentOrGuardian,
  })
  const studentAssignments = myData?.assignments ?? []
  const studentPeriods = myData?.periods ?? []

  const consultationMode = isStudentOrGuardian || mode === 'summary'
  const showManualGradeEntry = SHOW_MANUAL_GRADE_ENTRY && !consultationMode && hasPermission('grades:write')
  const assignments = isStudentOrGuardian
    ? studentAssignments
    : consultationMode ? teacherDefaults.consultableAssignments : teacherDefaults.assignments
  const periods = isStudentOrGuardian ? studentPeriods : teacherDefaults.periods
  const defaultAssignmentId = isStudentOrGuardian
    ? (myDataLoaded && studentAssignments.length === 1 ? studentAssignments[0].id : '')
    : consultationMode ? teacherDefaults.defaultConsultationAssignmentId : teacherDefaults.defaultAssignmentId
  const defaultPeriodId = isStudentOrGuardian
    ? (studentPeriods.find((p) => p.isActive)?.id ?? studentPeriods[0]?.id ?? '')
    : teacherDefaults.defaultPeriodId

  // Students only see summary tab
  const [activeTab, setActiveTab] = React.useState<Tab>(consultationMode ? 'summary' : 'entry')
  const [filtersExpanded, setFiltersExpanded] = React.useState(false)
  const gradeFiltersId = React.useId()
  const [selectedAssignmentId, setSelectedAssignmentId] = React.useState(() => requestedAssignmentId || localStorage.getItem('auleka.teacher.last-assignment') || '')
  const [selectedPeriodId, setSelectedPeriodId] = React.useState(() => requestedPeriodId || localStorage.getItem('auleka.teacher.last-period') || '')
  const [selectedActivityId, setSelectedActivityId] = React.useState(requestedActivityId)
  const [consultationScope, setConsultationScope] = React.useState<'tutor' | 'own' | null>(null)
  const previousAssignmentId = React.useRef(selectedAssignmentId)
  const previousPeriodId = React.useRef(selectedPeriodId)

  React.useEffect(() => {
    if (isStudentOrGuardian && defaultAssignmentId && !selectedAssignmentId) setSelectedAssignmentId(defaultAssignmentId)
  }, [defaultAssignmentId, isStudentOrGuardian, selectedAssignmentId])

  React.useEffect(() => {
    if (requestedAssignmentId) setSelectedAssignmentId(requestedAssignmentId)
    if (requestedPeriodId) setSelectedPeriodId(requestedPeriodId)
  }, [requestedAssignmentId, requestedPeriodId])

  React.useEffect(() => {
    if ((!consultationMode || isStudentOrGuardian) && assignments.length > 0 && selectedAssignmentId && !assignments.some((assignment) => assignment.id === selectedAssignmentId)) {
      setSelectedAssignmentId('')
      if (!isStudentOrGuardian) localStorage.removeItem('auleka.teacher.last-assignment')
    }
  }, [assignments, consultationMode, isStudentOrGuardian, selectedAssignmentId])

  React.useEffect(() => {
    if (periods.length > 0 && selectedPeriodId && selectedPeriodId !== ALL_PERIODS && !periods.some((period) => period.id === selectedPeriodId)) {
      setSelectedPeriodId('')
      if (!isStudentOrGuardian) localStorage.removeItem('auleka.teacher.last-period')
    }
  }, [isStudentOrGuardian, periods, selectedPeriodId])

  React.useEffect(() => {
    if (selectedPeriodId) return
    if (isStudentOrGuardian && studentPeriods.length > 0) {
      setSelectedPeriodId(ALL_PERIODS)
    } else if (consultationMode && defaultPeriodId) {
      setSelectedPeriodId(defaultPeriodId)
    }
  }, [consultationMode, defaultPeriodId, isStudentOrGuardian, selectedPeriodId, studentPeriods.length])

  const { data: activitiesList = [] } = useQuery({
    queryKey: ['activities', selectedAssignmentId, selectedPeriodId],
    queryFn: () =>
      activitiesApi.getActivities({
        courseAssignmentId: selectedAssignmentId,
        periodId: selectedPeriodId,
      }),
    enabled: !!selectedAssignmentId && !!selectedPeriodId && selectedPeriodId !== ALL_PERIODS,
  })

  const selectedActivity = activitiesList.find((a) => a.id === selectedActivityId)
  const periodProjectActivities = activitiesList.filter((activity) => activity.metadata?.periodProject === true)
  const formativeActivities = activitiesList.filter((activity) => !['exam', 'project'].includes(activity.activityType?.code ?? ''))
  const examActivities = activitiesList.filter((activity) => activity.activityType?.code === 'exam')
  const standaloneProjectActivities = activitiesList.filter((activity) => activity.activityType?.code === 'project' && activity.metadata?.periodProject !== true)
  React.useEffect(() => {
    if (periodProjectActivities.some((activity) => activity.id === selectedActivityId)) setSelectedActivityId(PERIOD_PROJECT_GROUP)
  }, [periodProjectActivities, selectedActivityId])
  const completionPeriodId = consultationMode && selectedPeriodId !== ALL_PERIODS ? selectedPeriodId : ''
  const { data: gradeCompletion = [] } = useQuery({
    queryKey: ['grade-completion', completionPeriodId],
    queryFn: () => activitiesApi.getGradeCompletion(completionPeriodId),
    enabled: !!completionPeriodId && !isStudentOrGuardian,
  })
  const completionByAssignment = React.useMemo(
    () => new Map(gradeCompletion.map((item) => [item.courseAssignmentId, item])),
    [gradeCompletion],
  )
  const tutorParallelIds = new Set(user?.tutorParallelIds ?? [])
  const tutoredAssignments = consultationMode
    ? assignments.filter((assignment) => tutorParallelIds.has(assignment.parallelId))
    : []
  const ownAssignments = consultationMode
    ? teacherDefaults.assignments
    : assignments
  const tutoredParallelName = tutoredAssignments[0]
    ? `${tutoredAssignments[0].parallel?.level?.name ?? ''} ${tutoredAssignments[0].parallel?.name ?? tutoredAssignments[0].parallelName ?? ''}`.trim()
    : ''
  // La consulta abre en Mis materias. Un enlace a una asignatura exclusiva de tutoría conserva su contexto.
  const tutorLink = !!requestedAssignmentId &&
    tutoredAssignments.some(assignment => assignment.id === requestedAssignmentId) &&
    !ownAssignments.some(assignment => assignment.id === requestedAssignmentId)
  const openTutorScope = tutoredAssignments.length > 0 &&
    (consultationScope === 'tutor' || ownAssignments.length === 0 || (consultationScope === null && tutorLink))
  const visibleAssignments = openTutorScope ? tutoredAssignments : ownAssignments
  const defaultVisibleAssignment = visibleAssignments.find(assignment => assignment.id === defaultAssignmentId)?.id
    ?? visibleAssignments[0]?.id ?? ''
  const hasVisibleAssignment = visibleAssignments.some(assignment => assignment.id === selectedAssignmentId)
  const subjectsRequiringReview = gradeCompletion.filter(item =>
    item.status !== 'complete' && visibleAssignments.some(assignment => assignment.id === item.courseAssignmentId),
  )

  React.useEffect(() => {
    if (consultationMode && !isStudentOrGuardian && !hasVisibleAssignment && defaultVisibleAssignment) {
      setSelectedAssignmentId(defaultVisibleAssignment)
    }
  }, [consultationMode, defaultVisibleAssignment, hasVisibleAssignment, isStudentOrGuardian])

  function changeConsultationScope(scope: 'own' | 'tutor') {
    setConsultationScope(scope)
    setSelectedActivityId('')
    const available = scope === 'own' ? ownAssignments : tutoredAssignments
    if (!available.some(assignment => assignment.id === selectedAssignmentId)) {
      setSelectedAssignmentId(available[0]?.id ?? '')
    }
  }
  const reinforcementEnabled = !!selectedActivity && (
    gradingConfig?.activityGradeReinforcement?.eligibleActivityTypeIds?.includes(selectedActivity.activityTypeId) ?? false
  )
  const reinforcementMode = gradingConfig?.activityGradeReinforcement?.mode ?? 'replace'
  const { data: normative } = useQuery({
    queryKey: ['normative-profile'],
    queryFn: normativeApi.getProfile,
    enabled: !isStudentOrGuardian,
    staleTime: 60_000,
  })
  const selectedYearId = (assignments as Array<{ id: string; academicYearId?: string }>).find((a) => a.id === selectedAssignmentId)?.academicYearId
  const agreementActive = !!normative &&
    ((selectedYearId && normative.profile.frameworkByYear[selectedYearId]) || normative.profile.framework) === 'MINEDEC-2026-00082-A'

  const { data: grades = [], isLoading: gradesLoading } = useGradesByActivity(selectedActivityId)
  const bulkSave = useBulkSaveGrades()
  const ensureProject = useMutation({
    mutationFn: () => activitiesApi.ensurePeriodProject(selectedAssignmentId, selectedPeriodId),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['activities', selectedAssignmentId, selectedPeriodId] }); setSelectedActivityId(PERIOD_PROJECT_GROUP); toast.success('Proyecto del período listo para calificar') },
    onError: (error) => toast.error(getErrorMessage(error)),
  })

  // Local grade state
  const [localGrades, setLocalGrades] = React.useState<Record<string, number | null>>({})
  const [localStatus, setLocalStatus] = React.useState<Record<string, GradeStatus>>({})
  const [localReinforcementScores, setLocalReinforcementScores] = React.useState<Record<string, number | null>>({})
  const [modified, setModified] = React.useState<Set<string>>(new Set())

  // Reset local state when activity changes
  React.useEffect(() => {
    setLocalGrades({})
    setLocalStatus({})
    setLocalReinforcementScores({})
    setModified(new Set())
  }, [selectedActivityId])

  // Reset period/activity when assignment changes
  React.useEffect(() => {
    if (previousAssignmentId.current === selectedAssignmentId) return
    previousAssignmentId.current = selectedAssignmentId
    setSelectedActivityId('')
  }, [selectedAssignmentId])

  React.useEffect(() => {
    if (previousPeriodId.current === selectedPeriodId) return
    previousPeriodId.current = selectedPeriodId
    setSelectedActivityId('')
  }, [selectedPeriodId])

  function handleScoreChange(studentId: string, value: number | null) {
    if (grades.find((grade) => grade.studentId === studentId)?.closedPlanId) return
    setLocalGrades((prev) => ({ ...prev, [studentId]: value }))
    setModified((prev) => new Set(prev).add(studentId))
  }

  function handleStatusChange(studentId: string, status: GradeStatus) {
    if (grades.find((grade) => grade.studentId === studentId)?.closedPlanId) return
    setLocalStatus((prev) => ({ ...prev, [studentId]: status }))
    // Ajustar la nota según el estado: no realizado → 0, excusado → sin nota.
    if (status === 'no_realizado') {
      setLocalGrades((prev) => ({ ...prev, [studentId]: 0 }))
    } else if (status === 'excusado') {
      setLocalGrades((prev) => ({ ...prev, [studentId]: null }))
    }
    setModified((prev) => new Set(prev).add(studentId))
  }

  function handleReinforcementChange(studentId: string, value: number | null) {
    if (grades.find((grade) => grade.studentId === studentId)?.closedPlanId) return
    setLocalReinforcementScores((prev) => ({ ...prev, [studentId]: value }))
    setModified((prev) => new Set(prev).add(studentId))
  }

  function handleSaveAll() {
    if (modified.size === 0) {
      toast.info('No hay cambios pendientes')
      return
    }
    if (invalidCount > 0) {
      toast.error(`Hay ${invalidCount} ${invalidCount === 1 ? 'nota fuera de rango' : 'notas fuera de rango'} (0 a ${maxScore}). Corrígelas antes de guardar.`)
      return
    }
    const current = new Map(grades.map((g) => [g.studentId, g]))
    const gradesToSave: GradeInput[] = Array.from(modified).map((studentId) => ({
      studentId,
      activityId: selectedActivityId,
      score: Object.prototype.hasOwnProperty.call(localGrades, studentId)
        ? localGrades[studentId]
        : current.get(studentId)?.score ?? null,
      status: localStatus[studentId] ?? current.get(studentId)?.status ?? 'entregado',
      reinforcementScore: Object.prototype.hasOwnProperty.call(localReinforcementScores, studentId)
        ? localReinforcementScores[studentId]
        : current.get(studentId)?.reinforcementScore ?? null,
    }))
    bulkSave.mutate(gradesToSave, {
      onSuccess: () => {
        setModified(new Set())
        setLocalGrades({})
        setLocalStatus({})
        setLocalReinforcementScores({})
      },
    })
  }

  const canShowGrades = !!selectedAssignmentId && !!selectedPeriodId && !!selectedActivityId
  const maxScore = selectedActivity?.maxScore ?? 10

  React.useEffect(() => { onPendingChange?.(modified.size > 0) }, [modified.size, onPendingChange])
  const { confirmDiscard } = useUnsavedChanges(modified.size > 0)
  /** Cambia el filtro solo por acción del docente y recuerda esa elección. */
  const guardedRemembered = (kind: 'assignment' | 'period', setter: (v: string) => void, current: string) => async (value: string) => {
    if (value === current || !(await confirmDiscard())) return
    setter(value)
    if (value && value !== ALL_PERIODS) localStorage.setItem(`auleka.teacher.last-${kind}`, value)
    else localStorage.removeItem(`auleka.teacher.last-${kind}`)
  }

  const scoreOf = (g: StudentGrade) =>
    Object.prototype.hasOwnProperty.call(localGrades, g.studentId) ? localGrades[g.studentId] : g.score
  const statusOf = (g: StudentGrade) => localStatus[g.studentId] ?? g.status
  const invalidCount = grades.filter((g) => {
    const v = scoreOf(g)
    return v != null && (Number.isNaN(Number(v)) || Number(v) < 0 || Number(v) > maxScore)
  }).length
  const gradedCount = grades.filter((g) => scoreOf(g) != null || statusOf(g) === 'excusado').length

  function handlePasteColumn(startIndex: number, values: string[]) {
    const targets = grades.slice(startIndex, startIndex + values.length)
    targets.forEach((g, i) => {
      if (statusOf(g) === 'excusado' || statusOf(g) === 'no_realizado') return
      const raw = values[i].replace(',', '.')
      handleScoreChange(g.studentId, raw === '' ? null : parseFloat(raw))
    })
    toast.success(`${targets.length} notas pegadas`)
  }

  function markAllDelivered() {
    grades.forEach((g) => {
      if (statusOf(g) !== 'entregado') handleStatusChange(g.studentId, 'entregado')
    })
  }

  const [fillValue, setFillValue] = React.useState('')
  function fillBlanks() {
    const v = parseFloat(fillValue.replace(',', '.'))
    if (Number.isNaN(v) || v < 0 || v > maxScore) {
      toast.error(`Ingresa un valor entre 0 y ${maxScore}`)
      return
    }
    let n = 0
    grades.forEach((g) => {
      const st = statusOf(g)
      if (scoreOf(g) == null && (st === 'entregado' || st === 'atrasado')) {
        handleScoreChange(g.studentId, v)
        n++
      }
    })
    toast.success(n === 0 ? 'No hay notas vacías' : `${n} notas completadas con ${v}`)
    setFillValue('')
  }

  const assignmentLabel = (assignment: (typeof assignments)[number]) => {
    const subject = assignment.subject?.name ?? assignment.subjectName ?? assignment.subjectId
    const parallel = assignment.parallel?.level?.name
      ? `${assignment.parallel.level.name} ${assignment.parallel.name}`
      : assignment.parallelName
    return parallel ? `${subject} — ${parallel}` : subject
  }
  const compactGradePage = !isStudentOrGuardian && activeTab !== 'manual'
  const activeAssignment = visibleAssignments.find(assignment => assignment.id === selectedAssignmentId)
  const periodLabel = selectedPeriodId === ALL_PERIODS
    ? 'Todos los trimestres'
    : periods.find(period => period.id === selectedPeriodId)?.name
  const showCompactFilters = compactGradePage && activeAssignment && periodLabel

  const renderAssignmentOption = (assignment: (typeof assignments)[number]) => {
    const teacherName = assignment.teacher?.profile
      ? `${assignment.teacher.profile.firstName} ${assignment.teacher.profile.lastName}`
      : assignment.teacherName
    const completion = completionByAssignment.get(assignment.id)
    const status = completion?.status === 'no_activities'
      ? ' · Sin actividades'
      : completion?.status === 'no_grades'
        ? ' · Sin notas'
        : completion?.status === 'incomplete'
          ? ` · ${completion.missing} pendientes`
          : ''
    return (
      <SelectItem key={assignment.id} value={assignment.id}>
        {assignmentLabel(assignment)}
        {consultationMode && teacherName ? ` · ${teacherName}` : ''}
        {status}
      </SelectItem>
    )
  }

  return (
    <div className={cn(compactGradePage ? 'space-y-2' : 'space-y-4', 'sm:space-y-6')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className={cn(compactGradePage ? 'text-lg sm:text-2xl' : 'text-2xl', 'font-bold tracking-tight')}>
            {isStudentOrGuardian ? 'Mis calificaciones' : consultationMode ? 'Consultar notas' : 'Calificar'}
          </h1>
          <p className={cn('mt-1 text-sm text-muted-foreground', compactGradePage && 'hidden sm:block')}>
            {isStudentOrGuardian
              ? 'Consulta tus resultados por trimestre'
              : consultationMode
                ? 'Consulta los resultados de tus materias y de los paralelos donde eres tutor'
                : 'Registra las calificaciones de las materias que impartes'}
          </p>
        </div>
        {onOpenPreparatory && <Button variant="outline" onClick={onOpenPreparatory}>Preparatoria</Button>}
      </div>

      {showManualGradeEntry && (
        <div className="flex gap-1 border-b">
          <button
            type="button"
            onClick={() => setActiveTab('entry')}
            className={cn(
              'border-b-2 px-2 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm',
              activeTab === 'entry'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            <span className="sm:hidden">Libro de notas</span>
            <span className="hidden sm:inline">Ingresar Notas</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('manual')
              if (selectedPeriodId === ALL_PERIODS) setSelectedPeriodId(defaultPeriodId)
            }}
            className={cn(
              'border-b-2 px-2 py-2 text-xs font-medium transition-colors sm:px-4 sm:text-sm',
              activeTab === 'manual'
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            <span className="sm:hidden">Ingreso manual</span>
            <span className="hidden sm:inline">Ingreso manual de calificaciones</span>
          </button>
        </div>
      )}

      {!isStudentOrGuardian && consultationMode && tutoredAssignments.length > 0 && (
        <div className="flex flex-wrap gap-2" role="group" aria-label="Tipo de consulta">
          <Button
            type="button"
            size="sm"
            variant={!openTutorScope ? 'default' : 'outline'}
            aria-pressed={!openTutorScope}
            disabled={ownAssignments.length === 0}
            onClick={() => changeConsultationScope('own')}
          >
            Mis materias
          </Button>
          <Button
            type="button"
            size="sm"
            variant={openTutorScope ? 'default' : 'outline'}
            aria-pressed={openTutorScope}
            onClick={() => changeConsultationScope('tutor')}
          >
            Mi tutoría{tutoredParallelName ? ` · ${tutoredParallelName}` : ''}
          </Button>
        </div>
      )}

      {showCompactFilters && (
        <button
          type="button"
          aria-controls={gradeFiltersId}
          aria-expanded={filtersExpanded}
          onClick={() => setFiltersExpanded(value => !value)}
          className="flex w-full items-center justify-between gap-2 rounded-lg border bg-background px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:hidden"
        >
          <span className="min-w-0">
            <span className="block break-words text-xs font-semibold leading-tight">{assignmentLabel(activeAssignment)}</span>
            <span className="block text-xs text-muted-foreground">{periodLabel}</span>
          </span>
          <span className="flex shrink-0 items-center gap-1 text-xs font-medium text-primary">
            {filtersExpanded ? 'Ocultar' : 'Cambiar'}
            <ChevronDown className={cn('h-4 w-4', filtersExpanded && 'rotate-180')} aria-hidden />
          </span>
        </button>
      )}

      <div id={gradeFiltersId} className={cn(
        showCompactFilters && !filtersExpanded ? 'hidden sm:flex' : 'flex',
        'flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:gap-4',
      )}>
        {!isStudentOrGuardian && (
          <div className="w-full sm:w-64">
            <label htmlFor={`${gradeFiltersId}-subject`} className="mb-1 block text-sm font-medium">
              {consultationMode && !tutoredAssignments.length ? 'Mis materias' : 'Materia'}
            </label>
            <Select value={selectedAssignmentId} onValueChange={guardedRemembered('assignment', setSelectedAssignmentId, selectedAssignmentId)}>
              <SelectTrigger id={`${gradeFiltersId}-subject`}>
                <SelectValue placeholder="Seleccionar materia" />
              </SelectTrigger>
              <SelectContent>
                {visibleAssignments.map(renderAssignmentOption)}
              </SelectContent>
            </Select>
          </div>
        )}

        {isStudentOrGuardian ? (
          <div className="-mx-1 flex w-[calc(100%+0.5rem)] gap-2 overflow-x-auto px-1 pb-1" role="tablist" aria-label="Trimestre">
            {[{ id: ALL_PERIODS, name: 'Resumen anual' }, ...periods.map((period) => ({ id: period.id, name: period.name }))].map((period) => (
              <button
                key={period.id}
                type="button"
                role="tab"
                aria-selected={selectedPeriodId === period.id}
                onClick={() => setSelectedPeriodId(period.id)}
                className={cn(
                  'shrink-0 rounded-md border px-3 py-2 text-sm font-medium transition-colors',
                  selectedPeriodId === period.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'bg-background text-muted-foreground hover:bg-muted',
                )}
              >
                {period.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="w-full sm:w-44">
            <label htmlFor={`${gradeFiltersId}-period`} className="mb-1 block text-sm font-medium">Período</label>
            <Select
              value={selectedPeriodId}
              onValueChange={guardedRemembered('period', setSelectedPeriodId, selectedPeriodId)}
              disabled={!selectedAssignmentId}
            >
              <SelectTrigger id={`${gradeFiltersId}-period`}>
                <SelectValue placeholder="Período" />
              </SelectTrigger>
              <SelectContent>
                {activeTab === 'summary' && <SelectItem value={ALL_PERIODS}>Todos los trimestres</SelectItem>}
                {periods.map((p) => <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        )}

      </div>

      {consultationMode && !isStudentOrGuardian && completionPeriodId && subjectsRequiringReview.length > 0 && (
        <details className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-100">
          <summary className="cursor-pointer font-medium">
            {subjectsRequiringReview.length} {subjectsRequiringReview.length === 1 ? 'materia requiere' : 'materias requieren'} revisión
          </summary>
          <ul className="mt-2 space-y-1">
            {subjectsRequiringReview.map(item => (
              <li key={item.courseAssignmentId}>
                {item.subject} · {item.status === 'no_activities' ? 'sin actividades registradas'
                  : item.status === 'no_grades' ? 'sin notas cargadas' : `${item.missing} calificaciones pendientes`}
              </li>
            ))}
          </ul>
        </details>
      )}

      {/* Tab content */}
      {showManualGradeEntry && activeTab === 'manual' ? (
        selectedAssignmentId && selectedPeriodId ? (
          <ManualGradesTab courseAssignmentId={selectedAssignmentId} periodId={selectedPeriodId} />
        ) : (
          <EmptyState
            icon={GraduationCap}
            title="Selecciona una asignación y período"
            description="Elige la materia y el período para ingresar promedios manuales"
          />
        )
      ) : activeTab === 'summary' ? (
        isStudentOrGuardian ? (
          selectedPeriodId === ALL_PERIODS ? (
            <StudentAnnualView periods={periods} />
          ) : selectedPeriodId ? (
            <StudentGradesView periodId={selectedPeriodId} />
          ) : (
            <EmptyState icon={BarChart3} title="Selecciona un período" description="Elige el período académico para ver tus notas" />
          )
        ) : selectedAssignmentId && selectedPeriodId === ALL_PERIODS ? (
          <AnnualSummaryTab courseAssignmentId={selectedAssignmentId} periods={periods} />
        ) : selectedAssignmentId && selectedPeriodId ? (
          <SummaryTab courseAssignmentId={selectedAssignmentId} periodId={selectedPeriodId} periodName={periods.find(period => period.id === selectedPeriodId)?.name ?? 'Período académico'} />
        ) : (
          <EmptyState
            icon={BarChart3}
            title="Selecciona una asignación y período"
            description="Para ver el resumen de notas, selecciona la asignación y el período"
          />
        )
      ) : !isStudentOrGuardian ? (
        selectedAssignmentId && selectedPeriodId ? (
          <SpreadsheetGradebook
            courseAssignmentId={selectedAssignmentId}
            periodId={selectedPeriodId}
            scale={gradingConfig?.gradingScaleMax ?? 10}
            highlightActivityId={requestedActivityId || undefined}
            eligibleImprovementTypes={gradingConfig ? gradingConfig.activityGradeReinforcement?.eligibleActivityTypeIds ?? [] : undefined}
            agreementActive={agreementActive}
          />
        ) : (
          <EmptyState icon={GraduationCap} title="Selecciona materia y período" description="Elige la materia y el período para abrir el libro de notas" />
        )
      ) : selectedActivityId === PERIOD_PROJECT_GROUP && periodProjectActivities.length > 0 ? (
        <PeriodProjectGradeGrid activities={periodProjectActivities} courseAssignmentId={selectedAssignmentId} periodId={selectedPeriodId} scale={gradingConfig?.gradingScaleMax ?? 10} />
      ) : !canShowGrades ? (
        <EmptyState
          icon={GraduationCap}
          title="Selecciona los filtros"
          description="Selecciona la asignación, período y actividad para ingresar notas"
        />
      ) : gradesLoading ? (
        <PageLoader />
      ) : grades.length === 0 ? (
        <EmptyState
          icon={GraduationCap}
          title="Sin estudiantes"
          description="No hay estudiantes registrados para esta actividad"
        />
      ) : (
        <div className="space-y-4">
          {selectedActivity?.metadata?.periodProject === true && <ProjectSharingControl activityId={selectedActivity.id} />}
          {/* Activity info + Save button */}
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="flex min-w-0 items-start gap-3">
              <div>
                <p className="break-words text-sm font-semibold">{selectedActivity?.name}</p>
                <p className="text-xs text-muted-foreground">
                  Puntaje máximo: {selectedActivity?.maxScore} pts · {gradedCount}/{grades.length} calificados
                  {modified.size > 0 && (
                    <span className="ml-2 text-amber-600">
                      · {modified.size} {modified.size === 1 ? 'cambio pendiente' : 'cambios pendientes'}
                    </span>
                  )}
                </p>
              </div>
              {selectedActivity?.isPublished ? (
                <Badge variant="success">Publicado</Badge>
              ) : (
                <Badge variant="secondary">Borrador</Badge>
              )}
            </div>
            <Button
              onClick={handleSaveAll}
              loading={bulkSave.isPending}
              disabled={modified.size === 0}
              className="w-full sm:w-auto"
            >
              <Save className="h-4 w-4" />
              Guardar todo
              {modified.size > 0 && (
                <Badge variant="warning" className="ml-1">
                  {modified.size}
                </Badge>
              )}
            </Button>
          </div>

          {/* Acciones masivas */}
          <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3 sm:flex-row sm:flex-wrap sm:items-center">
            <Button type="button" variant="outline" size="sm" onClick={markAllDelivered}>
              <CheckCheck className="h-4 w-4" />
              Todos entregados
            </Button>
            <div className="flex items-center gap-2">
              <Input
                type="number"
                min={0}
                max={maxScore}
                step={0.01}
                inputMode="decimal"
                value={fillValue}
                onChange={(e) => setFillValue(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && fillBlanks()}
                placeholder="Nota"
                aria-label="Nota para completar vacíos"
                className="h-8 w-20 text-center text-sm"
              />
              <Button type="button" variant="outline" size="sm" onClick={fillBlanks} disabled={!fillValue}>
                Completar vacíos
              </Button>
            </div>
            <p className="text-xs text-muted-foreground sm:ml-auto">
              <Keyboard className="mr-1 inline h-3.5 w-3.5" aria-hidden />
              Enter/↓ siguiente · ↑ anterior · pega una columna desde Excel
            </p>
          </div>

          {grades.some((grade) => grade.closedPlanId) && <p role="status" className="rounded border border-primary/30 bg-primary/5 p-3 text-sm">Hay notas protegidas por un refuerzo finalizado. Usa «Corregir notas» junto al estudiante; se abrirá su seguimiento y quedará registro del cambio.</p>}
          {reinforcementEnabled && <p className="text-xs text-muted-foreground">La mejora individual afecta esta actividad y nunca reduce su nota. El plan de refuerzo se registra desde la alerta temprana.</p>}

          {/* Grade table */}
          <Card className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead>Estudiante</TableHead>
                  <TableHead>Nota</TableHead>
                  {reinforcementEnabled && <TableHead>Mejora individual</TableHead>}
                  {reinforcementEnabled && <TableHead>Resultado de la actividad</TableHead>}
                  <TableHead>Entrega</TableHead>
                  <TableHead className="w-32">Estado</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {grades.map((grade, index) => (
                  <GradeRow
                    key={grade.studentId}
                    grade={grade}
                    rowIndex={index}
                    onPasteColumn={handlePasteColumn}
                    maxScore={maxScore}
                    localScore={localGrades[grade.studentId]}
                    localStatus={localStatus[grade.studentId]}
                    localReinforcementScore={localReinforcementScores[grade.studentId]}
                    reinforcementEnabled={reinforcementEnabled}
                    reinforcementMode={reinforcementMode}
                    agreementActive={agreementActive}
                    isModified={modified.has(grade.studentId)}
                    onChange={handleScoreChange}
                    onStatusChange={handleStatusChange}
                    onReinforcementChange={handleReinforcementChange}
                  />
                ))}
              </TableBody>
            </Table>
          </Card>
        </div>
      )}
    </div>
  )
}

export function GradeEntryPage() {
  return <PreparatoryGrades mode="entry">{props => <GradesPage mode="entry" {...props} />}</PreparatoryGrades>
}

export function GradeConsultationPage() {
  return <PreparatoryGrades mode="summary">{props => <GradesPage mode="summary" {...props} />}</PreparatoryGrades>
}
