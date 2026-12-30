import { useState } from 'react'
import { Send } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Card } from '@/shared/components/ui/card'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Textarea } from '@/shared/components/ui/textarea'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/components/ui/select'
import { confirmDialog } from '@/shared/components/ui/confirm-dialog'
import { useInstitutions, usePlatformRole, usePushRecipients, useSendPlatformPush } from '../hooks/usePlatform'
import type { PushAudience } from '../api/platform.api'

const AUDIENCE_LABELS: Record<PushAudience, string> = {
  all: 'Todos los usuarios',
  staff: 'Personal',
  teachers: 'Docentes',
  families: 'Estudiantes y familias',
}

const ALL_INSTITUTIONS = 'all'

export function PlatformPushPage() {
  const { isOwner } = usePlatformRole()
  if (!isOwner) {
    return <p className="text-sm text-slate-500">Solo el superadministrador puede enviar notificaciones.</p>
  }
  return <PushForm />
}

function PushForm() {
  const { data: institutions = [] } = useInstitutions()
  const [institution, setInstitution] = useState(ALL_INSTITUTIONS)
  const [audience, setAudience] = useState<PushAudience>('all')
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const send = useSendPlatformPush()

  const target = { institutionId: institution === ALL_INSTITUTIONS ? undefined : institution, audience }
  const { data: reach, isError } = usePushRecipients(target)
  const institutionName = institutions.find((i) => i.id === institution)?.name ?? 'todas las instituciones'

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!reach?.recipients) return
    const ok = await confirmDialog({
      title: `¿Enviar a ${reach.recipients} usuario(s)?`,
      description: `"${title.trim()}" se enviará ahora a ${AUDIENCE_LABELS[audience].toLowerCase()} de ${institutionName}. No se puede deshacer.`,
      confirmText: 'Enviar ahora',
    })
    if (!ok) return
    send.mutate(
      { ...target, title: title.trim(), body: body.trim() },
      {
        onSuccess: () => {
          setTitle('')
          setBody('')
        },
      },
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">Enviar notificación</h1>
        <p className="text-sm text-slate-500">Llega al dispositivo y a la campana de cada usuario. No se publica en Avisos.</p>
      </div>

      <Card className="max-w-2xl p-5">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="push-institution">Institución</Label>
              <Select value={institution} onValueChange={setInstitution}>
                <SelectTrigger id="push-institution"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_INSTITUTIONS}>Todas las instituciones</SelectItem>
                  {institutions.filter((i) => i.isActive).map((i) => (
                    <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="push-audience">Destinatarios</Label>
              <Select value={audience} onValueChange={(v) => setAudience(v as PushAudience)}>
                <SelectTrigger id="push-audience"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {(Object.keys(AUDIENCE_LABELS) as PushAudience[]).map((a) => (
                    <SelectItem key={a} value={a}>{AUDIENCE_LABELS[a]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="push-title">Título</Label>
            <Input id="push-title" value={title} maxLength={100} placeholder="Ej. ¡Feliz Año Nuevo! 🎉" onChange={(e) => setTitle(e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="push-body">Mensaje</Label>
            <Textarea id="push-body" rows={3} value={body} maxLength={300} onChange={(e) => setBody(e.target.value)} />
            <p className="text-right text-xs text-slate-400">{body.length}/300</p>
          </div>

          <div className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">
            {isError ? 'No se pudo calcular el alcance.' : !reach ? 'Calculando alcance…' : (
              <>
                <strong>{reach.recipients}</strong> usuario(s) la verán en su campana; <strong>{reach.withWebPush}</strong> tienen activadas las notificaciones web.
                {!reach.webPushEnabled && (
                  <p className="mt-1 text-amber-700">El push web no está configurado en el servidor (claves VAPID): no llegará a los navegadores.</p>
                )}
              </>
            )}
            <p className="mt-1 text-xs text-slate-500">En la app Android el push muestra un texto genérico; el mensaje se lee en la campana.</p>
          </div>

          <div className="flex justify-end">
            <Button type="submit" loading={send.isPending} disabled={!title.trim() || !body.trim() || !reach?.recipients}>
              <Send className="mr-2 h-4 w-4" />
              Enviar notificación
            </Button>
          </div>
        </form>
      </Card>
    </div>
  )
}
