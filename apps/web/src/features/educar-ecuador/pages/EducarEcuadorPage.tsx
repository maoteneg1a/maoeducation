import { apiPost } from '@/shared/lib/api-client'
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
import { prepApi, type PrepOption } from '@/features/preparatoria/preparatoria.api'
import { useTeacherDefaults } from '@/features/academic/hooks/useTeacherDefaults'
import { getGradesReport } from '@/features/reports/api/reports.api'
import { useAuthStore } from '@/store/auth.store'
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
  const user = useAuthStore((state) => state.user)
  const authority = !!user?.roles.some((role) => role === 'admin' || role === 'rector')
  const preparatory = useQuery({ queryKey: ['preparatoria-options', user?.institutionId, user?.id], queryFn: prepApi.options, enabled: !!user })
  // Preparatoria se envía por ámbitos; sus materias no tienen promedio que cargar.
  const preparatoryIds = React.useMemo(() => new Set(preparatory.data?.parallels.filter((item) => item.enabled).map((item) => item.id)), [preparatory.data])
  const defaults = useTeacherDefaults(preparatoryIds)
  const [assignmentId, setAssignmentId] = React.useState('')
  const [periodId, setPeriodId] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [batchProgress, setBatchProgress] = React.useState('')
  const userId = user?.id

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

  // Se muestra exactamente lo que se enviará: con recuperación y decimales del consolidado.
  const prepared = useQuery({
    queryKey: ['educar-ecuador-export', assignmentId, periodId],
    queryFn: () => apiPost<{ qualitative: boolean; grades: Array<{ dni: string; name: string; grade: number }> }>('reports/educa-export', { courseAssignmentId: assignmentId, periodId }),
    enabled: !!assignmentId && !!periodId && (config.data?.educarEcuadorExportEnabled ?? false),
    retry: false,
    staleTime: 0,
  })

  if (config.isLoading || defaults.assignmentsPending || preparatory.isLoading) return <PageLoader />
  if (config.data?.educaRequiresRenewal) {
    return <div className="space-y-4">
      <h1 className="text-2xl font-bold">Renueva para usar Educa Ecuador</h1>
      <p>Prepara los promedios del trimestre y revisa las coincidencias antes de cargar tus notas.</p>
      <a className="inline-block font-semibold text-blue-700 underline" href="/subscription">Ver suscripción</a>
    </div>
  }
  if (!(config.data?.educarEcuadorExportEnabled ?? true)) {
    return <EmptyState icon={ShieldCheck} title="Integración deshabilitada" description="La regla general de la institución no permite la carga a Educa Ecuador." />
  }

  const selected = defaults.assignments.find((item) => item.id === assignmentId)
  const ready = prepared.data?.grades ?? []
  const missingDni = report.data?.students.filter((row) => !row.student.profile.dni && row.summary.total != null).length ?? 0
  const missingGrade = report.data?.students.filter((row) => row.student.profile.dni && row.summary.total == null).length ?? 0

  async function continueToPortal() {
    if (!selected || !report.data || ready.length === 0) {
      toast.error('Selecciona una materia con promedios y cédulas disponibles')
      return
    }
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
      setSending(false)
    }
  }

  // El portal solo lista las materias de quien inicia sesión, también para una autoridad.
  const ownAssignments = defaults.assignments.filter((item) => item.teacherId === userId)

  const preparatoryParallels = (preparatory.data?.parallels ?? []).filter((item) => item.enabled && item.isActiveYear)
  const ownPreparatory = authority ? [] : preparatoryParallels
  const ownTotal = ownAssignments.length + ownPreparatory.length
  const parallelLabel = (item: PrepOption) => `${item.levelName} ${item.name}`

  async function sendPreparatory(item: PrepOption) {
    const portal = window.open('about:blank', '_blank')
    setSending(true)
    try {
      const payload = await prepApi.educaExport(item.id, periodId)
      await sendToConnector(payload)
      const letters = payload.students.reduce((sum, student) => sum + Object.keys(student.letters).length, 0)
      toast.success(`${letters} letras de ${parallelLabel(item)} enviadas al conector`)
      if (portal) portal.location.href = EDUCAR_ECUADOR_URL
      else window.open(EDUCAR_ECUADOR_URL, '_blank', 'noopener,noreferrer')
    } catch (error) {
      portal?.close()
      toast.error(getErrorMessage(error))
    } finally {
      setSending(false)
    }
  }

  async function sendAll() {
    const portal = window.open('about:blank', '_blank')
    setSending(true)
    try {
      const items: object[] = []
      const failed: string[] = []
      for (const [index, item] of ownAssignments.entries()) {
        setBatchProgress(`Preparando ${index + 1} de ${ownTotal}…`)
        try {
          items.push(await apiPost<object>('reports/educa-export', { courseAssignmentId: item.id, periodId }))
        } catch (error) {
          failed.push(`${item.subject?.name ?? item.subjectName} ${item.parallel?.level.name ?? ''} ${item.parallel?.name ?? ''}: ${getErrorMessage(error)}`)
        }
      }
      for (const [index, item] of ownPreparatory.entries()) {
        setBatchProgress(`Preparando ${ownAssignments.length + index + 1} de ${ownTotal}…`)
        try {
          items.push(await prepApi.educaExport(item.id, periodId))
        } catch (error) {
          failed.push(`Preparatoria ${parallelLabel(item)}: ${getErrorMessage(error)}`)
        }
      }
      if (!items.length) throw new Error(failed[0] ?? 'No hay materias con promedios para enviar')
      await sendToConnector({ format: 'auleka-educarecuador-batch', version: 1, exportedAt: new Date().toISOString(), items })
      if (failed.length) toast.warning(`${items.length} materias enviadas. No se incluyeron: ${failed.join(' · ')}`, { duration: 15000 })
      else toast.success(`${items.length} materias enviadas al conector`)
      if (portal) portal.location.href = EDUCAR_ECUADOR_URL
      else window.open(EDUCAR_ECUADOR_URL, '_blank', 'noopener,noreferrer')
    } catch (error) {
      portal?.close()
      toast.error(getErrorMessage(error))
    } finally {
      setSending(false)
      setBatchProgress('')
    }
  }

  return <div className="space-y-6">
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Educa Ecuador</h1>
      <p className="mt-1 text-sm text-muted-foreground">Prepara y carga en el portal oficial los promedios de las materias de tu distributivo.</p>
    </div>

    <Card>
      <CardHeader><CardTitle>1. Selecciona la materia y el período</CardTitle><CardDescription>Los docentes ven sus propias asignaciones; las autoridades pueden seleccionar cualquiera.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        {defaults.assignments.length === 0 && preparatoryParallels.length === 0 ? <EmptyState icon={Send} title="Sin materias asignadas" description="No existen materias en tu distributivo para el año lectivo activo." /> : <div className="grid gap-4 md:grid-cols-2">
          {defaults.assignments.length > 0 && <div><Label>Curso y materia</Label><Select value={assignmentId} onValueChange={setAssignmentId}><SelectTrigger className="mt-1"><SelectValue placeholder="Selecciona una materia" /></SelectTrigger><SelectContent>{defaults.assignments.map((item) => <SelectItem key={item.id} value={item.id}>{item.parallel?.level.name} {item.parallel?.name} · {item.subject?.name ?? item.subjectName}</SelectItem>)}</SelectContent></Select></div>}
          <div><Label>Período</Label><Select value={periodId} onValueChange={setPeriodId}><SelectTrigger className="mt-1"><SelectValue placeholder="Selecciona un período" /></SelectTrigger><SelectContent>{defaults.periods.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}{item.isActive ? ' (Activo)' : ''}</SelectItem>)}</SelectContent></Select></div>
        </div>}
        {report.isLoading && <PageLoader />}
        {report.isError && <p className="text-sm text-destructive">{getErrorMessage(report.error)}</p>}
        {report.data && prepared.isError && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">{getErrorMessage(prepared.error)}</p>}
        {prepared.data?.qualitative && <p className="rounded-md bg-amber-50 p-3 text-sm text-amber-800">Materia cualitativa: si el portal pide letras, el conector no la carga. Si acepta números y aún no hay ninguna nota, guarda a mano la primera.</p>}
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
                    {ready.map((row) => <tr key={row.dni}>
                      <td className="px-4 py-3">{row.name}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{row.dni}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums">{row.grade.toFixed(2)}</td>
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
      <CardHeader><CardTitle>2. Continúa en Educa Ecuador</CardTitle><CardDescription>El conector recibe los promedios y abre el portal. Tú inicias sesión; él busca la materia y compara.</CardDescription></CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2">
          {defaults.assignments.length > 0 && <Button onClick={() => void continueToPortal()} disabled={!report.data || ready.length === 0 || sending}><ExternalLink className="h-4 w-4" />{sending && !batchProgress ? 'Enviando…' : 'Enviar y abrir Educa Ecuador'}</Button>}
          {preparatoryParallels.map((item) => <Button key={item.id} variant={defaults.assignments.length ? 'secondary' : 'default'} onClick={() => void sendPreparatory(item)} disabled={!periodId || sending}><Send className="h-4 w-4" />Enviar Preparatoria {parallelLabel(item)}</Button>)}
          {ownTotal > 1 && <Button variant="secondary" onClick={() => void sendAll()} disabled={!periodId || sending}><Send className="h-4 w-4" />{batchProgress || `Enviar todas mis materias (${ownTotal})`}</Button>}
          <Button variant="outline" asChild><a href={EXTENSION_STORE_URL} target="_blank" rel="noreferrer"><Puzzle className="h-4 w-4" />Instalar conector</a></Button>
        </div>
        {preparatoryParallels.length > 0 && <p className="text-sm text-muted-foreground">En Preparatoria se cargan las letras de los indicadores que existen con el mismo texto en Educa Ecuador. El conector enumera los demás. «NE» y lo pendiente no se envían.</p>}
        <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground">
          <li>Inicia sesión en Educa Ecuador. La comparación empieza sola y no escribe nada.</li>
          <li>Revisa el resumen que aparece en la misma página y pulsa <strong>Cargar</strong>.</li>
          <li>Deja la pestaña a la vista. Al terminar verás qué notas quedaron guardadas y cuáles faltan.</li>
        </ol>
        <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">Si no aparece el panel de Auleka en el portal, actualiza el conector. AULEKA no solicita ni almacena tu contraseña de Educa Ecuador. La carga requiere revisión y confirmación del docente.</p>
      </CardContent>
    </Card>
  </div>
}
