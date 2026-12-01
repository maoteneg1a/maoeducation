import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Input } from '@/shared/components/ui/input'
import { Button } from '@/shared/components/ui/button'
import { getErrorMessage } from '@/shared/lib/utils'
import { normalizeStudentSearch } from '@/shared/lib/student-options'
import { confirmBoardGrades, type BoardData } from '../api/course-boards.api'
import { BoardTutorReports } from './BoardTutorReports'

export function BoardConsolidated({ board, matrix: readOnlyMatrix }: { board?: BoardData; matrix?: BoardData['matrix'] }) {
  const [search, setSearch] = useState('')
  const qc = useQueryClient()
  const matrix = board?.matrix ?? readOnlyMatrix!
  const confirm = useMutation({ mutationFn: () => confirmBoardGrades(board!.id, board!.gradesHash), onSuccess: () => { qc.invalidateQueries({ queryKey: ['course-boards'] }); toast.success('Notas confirmadas por el tutor') }, onError: (e) => toast.error(getErrorMessage(e)) })
  const terms = normalizeStudentSearch(search).split(/\s+/).filter(Boolean)
  const rows = matrix.rows.filter((row) => terms.every((term) => normalizeStudentSearch(`${row.name} ${row.dni ?? ''}`).includes(term)))
  const preparatory = matrix.evaluationMode === 'preparatory'
  const qualitativeBadgeClass = (code: string | null | undefined) => {
    const ordered = [...(matrix.qualitativeReporting?.scale ?? [])].sort((a, b) => b.min - a.min)
    const index = ordered.findIndex((band) => band.code === code)
    if (index <= 0) return 'border-emerald-200 bg-emerald-100 text-emerald-800'
    if (index >= ordered.length - 1) return 'border-red-200 bg-red-100 text-red-800'
    return 'border-amber-200 bg-amber-100 text-amber-800'
  }
  const subjectAverages = matrix.subjects.map((subject) => {
    const values = matrix.rows.map((row) => row.grades.find((grade) => grade.assignmentId === subject.id)?.value).filter((value): value is number => value != null)
    const value = values.length ? values.reduce((sum, current) => sum + current, 0) / values.length : null
    const band = value == null ? null : matrix.qualitativeReporting?.scale.find((item) => value >= item.min && value <= item.max)
    const orderedScale = matrix.qualitativeReporting?.scale?.length
      ? [...matrix.qualitativeReporting.scale].sort((a, b) => b.min - a.min)
      : [{ min: 7 }, { min: 5 }, { min: 0 }]
    const rangeIndex = value == null ? -1 : orderedScale.findIndex((item, index) => value >= item.min && (index === 0 || value < orderedScale[index - 1].min))
    const rangeClass = value == null ? 'bg-slate-100 text-slate-700' : rangeIndex <= 0 ? 'bg-emerald-100 text-emerald-900' : rangeIndex >= orderedScale.length - 1 ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'
    return { subjectId: subject.id, numeric: value == null ? '—' : value.toFixed(2), qualitativeCode: matrix.qualitativeReporting?.enabled ? band?.code ?? null : null, rangeClass }
  })
  const preparatoryTotals = matrix.subjects.map((subject) => ({
    subjectId: subject.id,
    counts: Object.fromEntries((matrix.preparatoryScale ?? []).map((scale) => [scale.code, matrix.rows.reduce((total, row) => total + (row.grades.find((grade) => grade.assignmentId === subject.id)?.qualitativeCounts?.[scale.code] ?? 0), 0)])),
    missingCount: matrix.rows.reduce((total, row) => total + (row.grades.find((grade) => grade.assignmentId === subject.id)?.missingCount ?? 0), 0),
  }))
  const preparatoryBadges = (counts: Record<string, number> = {}, missingCount = 0) => <span className="inline-flex flex-wrap items-center justify-center gap-1">{(matrix.preparatoryScale ?? []).filter((scale) => (counts[scale.code] ?? 0) > 0).map((scale) => <span key={scale.code} className="rounded-full border border-primary/20 bg-primary/10 px-2 py-0.5 text-[11px] font-bold text-primary">{scale.code} × {counts[scale.code]}</span>)}{missingCount > 0 && <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Pend. × {missingCount}</span>}{!Object.values(counts).some(Boolean) && missingCount === 0 && '—'}</span>
  return <section className="space-y-3">
    {board && <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
      <p className="text-sm">{board.notesConfirmed ? 'Notas confirmadas por el tutor.' : 'Pendiente de revisión y confirmación del tutor.'}</p>
      {board.canConfirmGrades && <Button disabled={confirm.isPending} onClick={() => confirm.mutate()}>{confirm.isPending ? 'Confirmando...' : 'Confirmar notas'}</Button>}
    </div>}
    {board?.isTutor && board.status === 'OPEN' && <p className="text-sm text-muted-foreground">Revisa todas las materias y confirma que las notas estén correctas. Si cambian después, tendrás que confirmarlas nuevamente. Las correcciones se registran en Calificar.</p>}
    <Input aria-label="Buscar estudiante en el consolidado" placeholder="Buscar por apellidos, nombres o cédula" value={search} onChange={(e) => setSearch(e.target.value)} />
    <div className="max-h-[65vh] overflow-auto rounded-md border"><table className="w-full text-sm"><thead className="sticky top-0 z-20 bg-muted"><tr><th className="sticky left-0 z-30 min-w-56 bg-muted p-3 text-left">Apellidos y nombres</th>{matrix.subjects.map((subject) => <th key={subject.id} className="min-w-28 p-3" title={subject.teacherName}>{subject.name}</th>)}</tr></thead><tbody>{rows.map((row) => <tr className="border-t" key={row.id}><th className="sticky left-0 z-10 bg-background p-3 text-left font-medium">{row.name}</th>{row.grades.map((grade) => <td className="p-3 text-center tabular-nums" key={grade.assignmentId}>{preparatory ? preparatoryBadges(grade.qualitativeCounts, grade.missingCount) : matrix.qualitativeReporting?.enabled && grade.qualitativeCode ? <span className="inline-flex items-center justify-center gap-1.5"><span className={`min-w-8 rounded-full border px-2 py-0.5 text-xs font-extrabold ${qualitativeBadgeClass(grade.qualitativeCode)}`}>{grade.qualitativeCode}</span><span className="text-[11px] font-medium text-muted-foreground">{grade.numericDisplay ?? (grade.value == null ? '—' : grade.value.toFixed(2))}</span></span> : grade.display}{!preparatory && grade.partial && <span className="ml-1 text-amber-600">*</span>}</td>)}</tr>)}</tbody><tfoot className="sticky bottom-0 z-20">{preparatory ? <tr className="border-t-2 border-primary/40 bg-primary/5 shadow-[0_-3px_12px_rgba(0,0,0,0.12)]"><th className="sticky left-0 z-30 bg-primary p-3 text-left text-xs font-extrabold uppercase tracking-wide text-primary-foreground">Distribución del curso</th>{preparatoryTotals.map((total) => <td key={total.subjectId} className="p-3 text-center">{preparatoryBadges(total.counts, total.missingCount)}</td>)}</tr> : <tr className="border-t-2 border-primary/40 shadow-[0_-3px_12px_rgba(0,0,0,0.12)]"><th className="sticky left-0 z-30 bg-primary p-3 text-left text-xs font-extrabold uppercase tracking-wide text-primary-foreground">Promedio por materia</th>{subjectAverages.map((average) => <td key={average.subjectId} className={`p-3 text-center tabular-nums ${average.rangeClass}`}>{average.qualitativeCode ? <span className="inline-flex items-center justify-center gap-1.5"><span className={`min-w-8 rounded-full border px-2 py-0.5 text-xs font-extrabold ${qualitativeBadgeClass(average.qualitativeCode)}`}>{average.qualitativeCode}</span><span className="text-xs font-semibold opacity-75">{average.numeric}</span></span> : <span className="text-base font-extrabold">{average.numeric}</span>}</td>)}</tr>}</tfoot></table></div>
    {preparatory ? <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm"><span className="font-bold text-primary">Escala de Preparatoria:</span> {(matrix.preparatoryScale ?? []).map((item) => `${item.code}: ${item.label}`).join(' · ')}. No se calcula promedio numérico.</div> : matrix.qualitativeReporting?.enabled && <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm"><span className="font-bold text-primary">Escala cualitativa:</span> {matrix.qualitativeReporting.scale.map((band) => `${band.code}: ${band.label} (${band.min.toFixed(2)}–${band.max.toFixed(2)})`).join(' · ')} · {matrix.qualitativeReporting.notEvaluatedCode}: {matrix.qualitativeReporting.notEvaluatedLabel}</div>}
    <p className="text-xs text-muted-foreground">— Sin calificación registrada. * Faltan componentes de la nota del período.</p>
    {board?.isAuthority && <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Observaciones del curso</summary><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">Estudiante</th>{matrix.config.showAttendance && <th className="p-2">Faltas / atrasos</th>}{matrix.config.showIncidents && <th className="p-2">Incidencias</th>}{matrix.config.showReinforcement && <th className="p-2">Refuerzos</th>}<th className="p-2 text-left">Observación</th></tr></thead><tbody>{matrix.rows.map((row) => <tr key={row.id} className="border-t"><td className="p-2">{row.name}</td>{matrix.config.showAttendance && <td className="p-2 text-center">{row.absences} / {row.late}</td>}{matrix.config.showIncidents && <td className="p-2 text-center">{row.incidents}</td>}{matrix.config.showReinforcement && <td className="p-2 text-center">{row.reinforcement}</td>}<td className="p-2">{[row.behavior, row.observation].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody></table></div></details>}
    {board?.isTutor && <BoardTutorReports board={board} />}
  </section>
}
