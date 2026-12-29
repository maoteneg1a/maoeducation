import { apiGet, apiPost } from '@/shared/lib/api-client'
import * as React from 'react'
import { useQuery } from '@tanstack/react-query'
import { ExternalLink, Eye, Puzzle, Send, ShieldCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/components/ui/card'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/shared/components/ui/dialog'
import { EmptyState } from '@/shared/components/feedback/empty-state'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { Label } from '@/shared/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { useTeacherDefaults } from '@/features/academic/hooks/useTeacherDefaults'
import { getGradesReport } from '@/features/reports/api/reports.api'
import { useGradingConfig } from '@/features/settings/hooks/useSettings'
import { getErrorMessage } from '@/shared/lib/utils'

const EXTENSION_STORE_URL = 'https://chromewebstore.google.com/detail/auleka-%C2%B7-conector-educar/jgaapebikkeiijaccjlkeojkdaafgfkd?hl=es'
const EDUCAR_ECUADOR_URL = 'https://academico.educarecuador.gob.ec/'

function sendToConnector(payload: object) {
  return new Promise<void>((resolve, reject) => {
    const requestId = crypto.randomUUID()
    const timeout = window.setTimeout(() => {
      window.removeEventListener('message', receive)
      reject(new Error('No detectamos el conector AULEKA. Instálalo o actualízalo desde Chrome Web Store.'))
    }, 2500)
    function receive(event: MessageEvent) {
      if (event.source !== window || event.origin !== window.location.origin || event.data?.type !== 'AULEKA_EDUCAR_ECUADOR_READY' || event.data.requestId !== requestId) return
      window.clearTimeout(timeout)
      window.removeEventListener('message', receive)
      if (event.data.ok) resolve()
      else reject(new Error(event.data.error || 'El conector no pudo recibir los promedios'))
    }
    window.addEventListener('message', receive)
    window.postMessage({ type: 'AULEKA_EDUCAR_ECUADOR_PREPARE', requestId, payload }, window.location.origin)
  })
}

export function EducarEcuadorPage() {
  const config = useGradingConfig()
  const quota = useQuery({
    queryKey: ['educa-quota'],
    queryFn: () => apiGet<{ limit: number | null; subjects: Record<string, string[]> }>('reports/educa-quota'),
    staleTime: 0,
  })
  const defaults = useTeacherDefaults()
  const [assignmentId, setAssignmentId] = React.useState('')
  const [periodId, setPeriodId] = React.useState('')
  const [sending, setSending] = React.useState(false)

  React.useEffect(() => {
    if (!assignmentId && defaults.defaultAssignmentId) setAssignmentId(defaults.defaultAssignmentId)
  }, [assignmentId, defaults.defaultAssignmentId])
  React.useEffect(() => {
    if (!periodId && defaults.defaultPeriodId) setPeriodId(defaults.defaultPeriodId)
  }, [periodId, defaults.defaultPeriodId])

  const report = useQuery({
    queryKey: ['educar-ecuador-grades', assignmentId, periodId],
    queryFn: () => getGradesReport({ courseAssignmentId: assignmentId, periodId }),
    enabled: !!assignmentId && !!periodId && (config.data?.educarEcuadorExportEnabled ?? false),
  })

  if (config.isLoading || defaults.assignmentsPending) return <PageLoader />
  if (config.data?.educaRequiresRenewal) {
    return <div className="space-y-4">
      <h1 className="text-2xl font-bold">Renueva para usar Educa Ecuador</h1>
      <p>Prepara los promedios del trimestre y revisa las coincidencias antes de cargar tus notas.</p>
      <a className="inline-block font-semibold text-blue-700 underline" href="/subscription">Ver planes</a>
    </div>
  }
  if (!(config.data?.educarEcuadorExportEnabled ?? true)) {
    return <EmptyState icon={ShieldCheck} title="Integración deshabilitada" description="La regla general de la institución no permite la carga a Educa Ecuador." />
  }

  const selected = defaults.assignments.find((item) => item.id === assignmentId)
  const limit = quota.data?.limit
  const used = selected ? quota.data?.subjects[selected.academicYearId] ?? [] : []
  const newSubject = !!selected && !!limit && !used.includes(selected.subjectId)
  const blocked = newSubject && !!limit && used.length >= limit
  const ready = report.data?.students.filter((row) => row.student.profile.dni && row.summary.total != null) ?? []
  const missingDni = report.data?.students.filter((row) => !row.student.profile.dni && row.summary.total != null).length ?? 0
  const missingGrade = report.data?.students.filter((row) => row.student.profile.dni && row.summary.total == null).length ?? 0

  async function continueToPortal() {
    if (!selected || !report.data || ready.length === 0) {
      toast.error('Selecciona una materia con promedios y cédulas disponibles')
      return
    }
    if (!quota.data || blocked) return
    if (newSubject && !window.confirm(
      '¿Activar ' + (selected.subject?.name ?? selected.subjectName) + ' en Educa Ecuador? Usarás el cupo ' +
      (used.length + 1) + ' de ' + limit + ' hasta terminar el año lectivo. Se activa al preparar el envío aunque el conector no esté instalado.'
    )) return
    const portal = window.open('about:blank', '_blank')
    setSending(true)
    try {
      const payload = await apiPost<{ grades: unknown[] }>('reports/educa-export', { courseAssignmentId: assignmentId, periodId })
      await sendToConnector(payload)
      toast.success(`${payload.grades.length} promedios enviados al conector`)
      if (portal) portal.location.href = EDUCAR_ECUADOR_URL
      else window.open(EDUCAR_ECUADOR_URL, '_blank', 'noopener,noreferrer')
    } catch (error) {
      portal?.close()
      toast.error(getErrorMessage(error))
    } finally {
      void quota.refetch()
      setSending(false)
    }
  }

  return <div className="space-y-6">
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Educa Ecuador</h1>
      <p className="mt-1 text-sm text-muted-foreground">Prepara y carga en el portal oficial los promedios de las materias de tu distributivo.</p>
    </div>

    {quota.isError && <p role="alert">No se pudo comprobar tu plan. <button className="underline" onClick={() => void quota.refetch()}>Reintentar</button></p>}
    {!!limit && <div className="rounded-xl bg-blue-50 p-4 text-sm text-blue-950">
      <strong>Starter · {used.length} de {limit} materias activadas este año lectivo</strong>
      <p>{blocked ? 'Selecciona una materia ya activada o pasa a Pro.' : 'Cada materia incluye todos sus paralelos y trimestres. Consultar notas no usa cupos.'}</p>
      {used.length > 0 && <p>Activas · {Array.from(new Set(defaults.assignments.filter(a => used.includes(a.subjectId)).map(a => a.subject?.name ?? a.subjectName))).join(', ')}</p>}
      <a className="font-semibold underline" href="/subscription">Ver Pro sin límite de materias</a>
    </div>}
    <Card>
      <CardHeader><CardTitle>1. Selecciona la materia y el período</CardTitle><CardDescription>Los docentes ven sus propias asignaciones; las autoridades pueden seleccionar cualquiera.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {defaults.assignments.length === 0 ? <EmptyState icon={Send} title="Sin materias asignadas" description="No existen materias en tu distributivo para el año lectivo activo." /> : <div className="grid gap-4 md:grid-cols-2">
          <div><Label>Curso y materia</Label><Select value={assignmentId} onValueChange={setAssignmentId}><SelectTrigger className="mt-1"><SelectValue placeholder="Selecciona una materia" /></SelectTrigger><SelectContent>{defaults.assignments.map((item) => <SelectItem key={item.id} value={item.id}>{item.parallel?.level.name} {item.parallel?.name} · {item.subject?.name ?? item.subjectName}</SelectItem>)}</SelectContent></Select></div>
          <div><Label>Período</Label><Select value={periodId} onValueChange={setPeriodId}><SelectTrigger className="mt-1"><SelectValue placeholder="Selecciona un período" /></SelectTrigger><SelectContent>{defaults.periods.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}{item.isActive ? ' (Activo)' : ''}</SelectItem>)}</SelectContent></Select></div>
        </div>}
        {report.isLoading && <PageLoader />}
        {report.isError && <p className="text-sm text-destructive">{getErrorMessage(report.error)}</p>}
        {report.data && <div className="grid gap-3 sm:grid-cols-3">
          <Dialog>
            <DialogTrigger asChild>
              <button type="button" className="group rounded-md bg-emerald-50 p-3 text-left text-sm text-emerald-800 transition-colors hover:bg-emerald-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2">
                <span className="flex items-start justify-between gap-2"><span><strong className="block text-lg">{ready.length}</strong>listos para cargar</span><Eye className="mt-1 h-4 w-4 opacity-70 transition-opacity group-hover:opacity-100" /></span>
                <span className="mt-1 block text-xs font-medium">Ver notas</span>
              </button>
            </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>Notas listas para cargar</DialogTitle>
                <DialogDescription>Estos son los {ready.length} promedios que se enviarán al conector de Educa Ecuador.</DialogDescription>
              </DialogHeader>
              <div className="overflow-x-auto rounded-md border">
                <table className="w-full text-sm">
                  <thead className="bg-muted text-left">
                    <tr><th className="px-4 py-3 font-medium">Estudiante</th><th className="px-4 py-3 font-medium">Cédula</th><th className="px-4 py-3 text-right font-medium">Nota</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {ready.map((row) => <tr key={row.student.id}>
                      <td className="px-4 py-3">{`${row.student.profile.lastName} ${row.student.profile.firstName}`.trim()}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{row.student.profile.dni}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{row.summary.total!.toFixed(2)}</td>
                    </tr>)}
                  </tbody>
                </table>
              </div>
            </DialogContent>
          </Dialog>
          <div className="rounded-md bg-amber-50 p-3 text-sm text-amber-800"><strong className="block text-lg">{missingDni}</strong>sin cédula</div>
          <div className="rounded-md bg-slate-100 p-3 text-sm text-slate-700"><strong className="block text-lg">{missingGrade}</strong>sin promedio</div>
        </div>}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle>2. Continúa en Educa Ecuador</CardTitle><CardDescription>El conector recibe los promedios y abre el portal. Allí debes abrir la misma materia, grado, paralelo y período.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => void continueToPortal()} disabled={!quota.data || blocked || !report.data || ready.length === 0 || sending}><ExternalLink className="h-4 w-4" />{sending ? 'Enviando…' : 'Enviar y abrir Educa Ecuador'}</Button>
          <Button variant="outline" asChild><a href={EXTENSION_STORE_URL} target="_blank" rel="noreferrer"><Puzzle className="h-4 w-4" />Instalar conector</a></Button>
        </div>
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>En Educa Ecuador abre la misma materia, grado, paralelo y período.</li>
          <li>Abre el Conector AULEKA y pulsa <strong>Previsualizar coincidencias</strong>.</li>
          <li>Revisa encontrados, bloqueados y ausentes.</li>
          <li>Pulsa <strong>Cargar notas confirmadas</strong>, revisa la tabla y guarda en el portal oficial.</li>
        </ol>
        <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">AULEKA no solicita ni almacena tu contraseña de Educa Ecuador. La carga requiere revisión y confirmación del docente.</p>
      </CardContent>
    </Card>
  </div>
}
