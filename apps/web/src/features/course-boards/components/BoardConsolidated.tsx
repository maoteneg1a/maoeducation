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
  const [showFullSheet, setShowFullSheet] = useState(false)
  const qc = useQueryClient()
  const matrix = board?.matrix ?? readOnlyMatrix!
  const confirm = useMutation({ mutationFn: () => confirmBoardGrades(board!.id, board!.gradesHash), onSuccess: () => { qc.invalidateQueries({ queryKey: ['course-boards'] }); toast.success('Notas confirmadas por el tutor') }, onError: (e) => toast.error(getErrorMessage(e)) })
  const terms = normalizeStudentSearch(search).split(/\s+/).filter(Boolean)
  const rows = matrix.rows.filter((row) => terms.every((term) => normalizeStudentSearch(`${row.name} ${row.dni ?? ''}`).includes(term)))
  const preparatory = matrix.evaluationMode === 'preparatory'
  const scaleFor = (id:string) => {
    const policy = matrix.qualitativeReporting
    return matrix.subjects.find(s=>s.id===id)?.isQualitative && policy?.subjectScale || policy?.scale
  }
  const qualitativeBadgeClass = (code: string | null | undefined, id:string) => {
    const ordered = [...(scaleFor(id) ?? [])].sort((a, b) => b.min - a.min)
    const index = ordered.findIndex((band) => band.code === code)
    if (index <= 0) return 'border-emerald-200 bg-emerald-100 text-emerald-800'
    if (index >= ordered.length - 1) return 'border-red-200 bg-red-100 text-red-800'
    return 'border-amber-200 bg-amber-100 text-amber-800'
  }
  const subjectAverages = matrix.subjects.map((subject) => {
    const values = matrix.rows.map((row) => row.grades.find((grade) => grade.assignmentId === subject.id)?.value).filter((value): value is number => value != null)
    const value = values.length ? values.reduce((sum, current) => sum + current, 0) / values.length : null
    const scale = scaleFor(subject.id)
    const band = value == null ? null : scale?.find((item) => Number(value.toFixed(2)) >= item.min && Number(value.toFixed(2)) <= item.max)
    const orderedScale = scale?.length
      ? [...scale].sort((a, b) => b.min - a.min)
      : [{ min: 7 }, { min: 5 }, { min: 0 }]
    const rangeIndex = value == null ? -1 : orderedScale.findIndex((item, index) => value >= item.min && (index === 0 || value < orderedScale[index - 1].min))
    const rangeClass = value == null ? 'bg-slate-100 text-slate-700' : rangeIndex <= 0 ? 'bg-emerald-100 text-emerald-900' : rangeIndex >= orderedScale.length - 1 ? 'bg-red-100 text-red-900' : 'bg-amber-100 text-amber-900'
    return { subjectId: subject.id, numeric: value == null ? '—' : value.toFixed(2), qualitativeCode: matrix.qualitativeReporting?.enabled ? band?.code ?? null : null, rangeClass }
  })
  const preparatoryTotals = matrix.subjects.map((subject) => ({
    subjectId: subject.id,
    counts: Object.fromEntries((matrix.preparatoryScale ?? []).map((scale) => [scale.code, matrix.rows.filter((row) => row.grades.find((grade) => grade.assignmentId === subject.id)?.qualitativeCode === scale.code).length])),
    missingCount: matrix.rows.filter((row) => !row.grades.find((grade) => grade.assignmentId === subject.id)?.qualitativeCode).length,
  }))
  const preparatoryCodeClass = (code: string) => code === 'NE' ? 'border-slate-200 bg-slate-100 text-slate-700' : /^[AB]/.test(code) ? 'border-emerald-200 bg-emerald-100 text-emerald-800' : /^C/.test(code) ? 'border-amber-200 bg-amber-100 text-amber-800' : 'border-red-200 bg-red-100 text-red-800'
  const preparatoryAverage = (code: string | null | undefined, missingCount = 0) => code ? <span className="inline-flex items-center gap-1.5"><span className={`min-w-10 rounded-full border px-2.5 py-1 text-sm font-extrabold ${preparatoryCodeClass(code)}`}>{code}</span>{missingCount > 0 && <span className="text-[10px] font-medium text-amber-700">{missingCount} pendiente{missingCount === 1 ? '' : 's'}</span>}</span> : <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-800">Pendiente</span>
  const preparatoryBadges = (counts: Record<string, number> = {}, missingCount = 0) => <span className="inline-flex flex-wrap items-center justify-center gap-1">{(matrix.preparatoryScale ?? []).filter((scale) => (counts[scale.code] ?? 0) > 0).map((scale) => <span key={scale.code} className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${preparatoryCodeClass(scale.code)}`}>{scale.code} × {counts[scale.code]}</span>)}{missingCount > 0 && <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">Pend. × {missingCount}</span>}{!Object.values(counts).some(Boolean) && missingCount === 0 && '—'}</span>
  return <section className="space-y-3">
    {board?.status === 'OPEN' && <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border p-3">
      <p className="text-sm">{board.notesConfirmed ? 'Notas confirmadas por el tutor.' : 'Pendiente de revisión y confirmación del tutor.'}</p>
      {board.canConfirmGrades && <Button disabled={confirm.isPending} onClick={() => confirm.mutate()}>{confirm.isPending ? 'Confirmando...' : 'Confirmar notas'}</Button>}
    </div>}
    {board?.isTutor && board.status === 'OPEN' && <p className="text-sm text-muted-foreground">Revisa todas las materias y confirma que las notas estén correctas. Si cambian después, tendrás que confirmarlas nuevamente. Las correcciones se registran en Calificar.</p>}
    {preparatory && <div className="flex justify-end"><Button variant="outline" size="sm" onClick={() => setShowFullSheet((value) => !value)}>{showFullSheet ? 'Ver resumen por ámbitos' : 'Ver sábana completa'}</Button></div>}
    <Input aria-label="Buscar estudiante en el consolidado" placeholder="Buscar por apellidos, nombres o cédula" value={search} onChange={(e) => setSearch(e.target.value)} />
    {preparatory && showFullSheet ? <div className="max-h-[65vh] overflow-auto rounded-md border"><table className="w-max min-w-full text-xs"><thead className="sticky top-0 z-20 bg-muted"><tr><th className="sticky left-0 z-30 min-w-56 bg-muted p-3 text-left">Apellidos y nombres</th>{(matrix.preparatoryIndicators ?? []).map((indicator) => <th key={indicator.key} className="min-w-28 max-w-40 p-2 text-center" title={indicator.text}><span className="block font-bold">{indicator.code}</span><span className="line-clamp-2 font-normal text-muted-foreground">{indicator.text}</span></th>)}<th className="p-3">Comportamiento</th></tr></thead><tbody>{rows.map((row) => <tr className="border-t" key={row.id}><th className="sticky left-0 z-10 bg-background p-3 text-left font-medium">{row.name}</th>{(matrix.preparatoryIndicators ?? []).map((indicator) => { const code = row.grades.find((grade) => grade.assignmentId === indicator.ambitId)?.qualitativeDetails?.find((detail) => detail.itemKey === indicator.key)?.code; return <td key={indicator.key} className="p-2 text-center">{code ? <span className={`inline-flex min-w-9 justify-center rounded-full border px-2 py-1 font-bold ${preparatoryCodeClass(code)}`}>{code}</span> : <span className="text-amber-700">Pend.</span>}</td> })}<td className="p-3 text-center font-semibold">{row.behavior || '—'}</td></tr>)}</tbody></table></div> : <div className="max-h-[65vh] overflow-auto rounded-md border"><table className="w-full text-sm"><thead className="sticky top-0 z-20 bg-muted"><tr><th className="sticky left-0 z-30 min-w-56 bg-muted p-3 text-left">Apellidos y nombres</th>{matrix.subjects.map((subject) => <th key={subject.id} className="min-w-28 p-3" title={subject.teacherName}>{subject.name}</th>)}<th className="p-3">Comportamiento</th></tr></thead><tbody>{rows.map((row) => <tr className="border-t" key={row.id}><th className="sticky left-0 z-10 bg-background p-3 text-left font-medium">{row.name}</th>{row.grades.map((grade) => <td className="p-3 text-center tabular-nums" key={grade.assignmentId}>{preparatory ? preparatoryAverage(grade.qualitativeCode, grade.missingCount) : matrix.qualitativeReporting?.enabled && grade.qualitativeCode ? <span className="inline-flex items-center justify-center gap-1.5"><span className={`min-w-8 rounded-full border px-2 py-0.5 text-xs font-extrabold ${qualitativeBadgeClass(grade.qualitativeCode,grade.assignmentId)}`}>{grade.qualitativeCode}</span><span className="text-[11px] font-medium text-muted-foreground">{grade.numericDisplay ?? (grade.value == null ? '—' : grade.value.toFixed(2))}</span></span> : grade.display}{!preparatory && grade.partial && <span className="ml-1 text-amber-600">*</span>}</td>)}<td className="p-3 text-center font-semibold">{row.behavior || '—'}</td></tr>)}</tbody><tfoot className="sticky bottom-0 z-20">{preparatory ? <tr className="border-t-2 border-primary/40 bg-primary/5 shadow-[0_-3px_12px_rgba(0,0,0,0.12)]"><th className="sticky left-0 z-30 bg-primary p-3 text-left text-xs font-extrabold uppercase tracking-wide text-primary-foreground">Resultados del curso</th>{preparatoryTotals.map((total) => <td key={total.subjectId} className="p-3 text-center">{preparatoryBadges(total.counts, total.missingCount)}</td>)}<td /></tr> : <tr className="border-t-2 border-primary/40 shadow-[0_-3px_12px_rgba(0,0,0,0.12)]"><th className="sticky left-0 z-30 bg-primary p-3 text-left text-xs font-extrabold uppercase tracking-wide text-primary-foreground">Promedio por materia</th>{subjectAverages.map((average) => <td key={average.subjectId} className={`p-3 text-center tabular-nums ${average.rangeClass}`}>{average.qualitativeCode ? <span className="inline-flex items-center justify-center gap-1.5"><span className={`min-w-8 rounded-full border px-2 py-0.5 text-xs font-extrabold ${qualitativeBadgeClass(average.qualitativeCode,average.subjectId)}`}>{average.qualitativeCode}</span><span className="text-xs font-semibold opacity-75">{average.numeric}</span></span> : <span className="text-base font-extrabold">{average.numeric}</span>}</td>)}<td /></tr>}</tfoot></table></div>}
    {preparatory ? <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm"><span className="font-bold text-primary">Escala de Preparatoria:</span> {(matrix.preparatoryScale ?? []).map((item) => `${item.code}: ${item.label}`).join(' · ')}. El resultado del ámbito es una equivalencia visual calculada con los indicadores valorados; NE y pendientes no alteran las valoraciones originales.</div> : matrix.qualitativeReporting?.enabled && <div className="rounded-lg border border-primary/30 bg-primary/10 px-4 py-3 text-sm"><span className="font-bold text-primary">Escala cualitativa:</span> {matrix.qualitativeReporting.scale.map((band) => `${band.code}: ${band.label} (${band.min.toFixed(2)}–${band.max.toFixed(2)})`).join(' · ')} · {matrix.qualitativeReporting.notEvaluatedCode}: {matrix.qualitativeReporting.notEvaluatedLabel}
      {matrix.qualitativeReporting.subjectScale && <p className="mt-2"><strong>{matrix.subjects.filter(s=>s.isQualitative).map(s=>s.name).join(' / ')}</strong> · {matrix.qualitativeReporting.subjectScale.map(b=>b.code+' ('+b.min.toFixed(2)+'–'+b.max.toFixed(2)+')').join(' · ')}</p>}</div>}
    <p className="text-xs text-muted-foreground">{preparatory ? 'Pendiente: indicadores aún sin valorar en el período.' : '— Sin calificación registrada. * Faltan componentes de la nota del período.'}</p>
    {board?.isAuthority && <details className="rounded-md border p-3"><summary className="cursor-pointer text-sm">Observaciones del curso</summary><div className="overflow-x-auto"><table className="w-full text-sm"><thead><tr><th className="p-2 text-left">Estudiante</th>{matrix.config.showAttendance && <th className="p-2">Faltas / atrasos</th>}{matrix.config.showIncidents && <th className="p-2">Incidencias</th>}{matrix.config.showReinforcement && <th className="p-2">Refuerzos</th>}<th className="p-2 text-left">Observación</th></tr></thead><tbody>{matrix.rows.map((row) => <tr key={row.id} className="border-t"><td className="p-2">{row.name}</td>{matrix.config.showAttendance && <td className="p-2 text-center">{row.absences} / {row.late}</td>}{matrix.config.showIncidents && <td className="p-2 text-center">{row.incidents}</td>}{matrix.config.showReinforcement && <td className="p-2 text-center">{row.reinforcement}</td>}<td className="p-2">{[row.behavior, row.observation].filter(Boolean).join(' · ') || '—'}</td></tr>)}</tbody></table></div></details>}
    {board?.isTutor && <BoardTutorReports board={board} />}
  </section>
}
