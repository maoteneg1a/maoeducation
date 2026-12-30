import { ApprovalFields, incompleteApproval } from './MinutesApproval'
import { useEffect, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Button } from '@/shared/components/ui/button'
import { Textarea } from '@/shared/components/ui/textarea'
import { getErrorMessage } from '@/shared/lib/utils'
import * as api from '../api/course-boards.api'

type Action = 'reopen' | 'authorize-correction'
export function ClosedMinutes({
  board,
  onSaved,
}: {
  board: api.BoardData
  onSaved: (file?: string) => void
}) {
  const [action, setAction] = useState<Action>()
  const [reason, setReason] = useState('')
  const [development, setDevelopment] = useState(board.meeting.development)
  const originalApproval = board.matrix.approval ?? null
  const [approval, setApproval] = useState(originalApproval)
  const [conclusions, setConclusions] = useState(board.conclusions)
  const grant = board.authorization
  const expiry = grant ? Date.parse(grant.expiresAt) : 0
  const [expired, setExpired] = useState(expiry <= Date.now())
  useEffect(() => {
    if (!expiry) return
    const timer = setTimeout(() => setExpired(true), Math.max(0, expiry - Date.now()))
    return () => clearTimeout(timer)
  }, [expiry])
  const save = useMutation({
    mutationFn: async (operation: Action | 'correct') => {
      if (operation === 'correct') {
        return (await api.correctMinutes(board.id, board.revision, development, conclusions, approval)).id
      }
      await api.manageMinutes(board.id, operation, reason.trim(), board.revision)
    },
    onSuccess: (file, operation) => {
      toast.success(
        operation === 'correct'
          ? 'Nueva versión guardada en Documentos'
          : operation === 'reopen'
            ? 'Junta reabierta. El tutor debe volver a confirmar las notas.'
            : 'Corrección autorizada por 24 horas',
      )
      onSaved(file)
    },
    onError: (error) => toast.error(getErrorMessage(error)),
  })
  const busy = save.isPending || save.isSuccess
  const unchanged =
    development.trim() === board.meeting.development.trim() &&
    conclusions.trim() === board.conclusions.trim() &&
    approval?.date === originalApproval?.date &&
    approval?.time === originalApproval?.time &&
    approval?.text.trim() === originalApproval?.text.trim()
  const summary = originalApproval && (
    <section className="rounded-lg border p-4 text-sm">
      <h3 className="font-semibold">Aprobación del acta</h3>
      <p>
        {originalApproval.date.split('-').reverse().join('/')} · {originalApproval.time}
      </p>
      <p className="mt-2 whitespace-pre-wrap break-words">{originalApproval.text}</p>
    </section>
  )
  if (!board.canReopen && !board.isSecretary) return summary
  return (
    <section className="space-y-3 rounded-lg border p-4 text-sm">
      {summary}
      <h3 className="font-semibold">Corrección o aprobación del acta cerrada</h3>
      {grant && !expired ? (
        <>
          <p>
            {grant.authorizedName} autorizó una corrección hasta el {new Date(expiry).toLocaleString('es-EC')}
            . Motivo registrado — {grant.reason}
          </p>
          {board.isSecretary && !action && (
            <>
              <label className="block">
                Desarrollo de la sesión
                <Textarea
                  rows={6}
                  maxLength={12000}
                  disabled={busy}
                  value={development}
                  onChange={(e) => setDevelopment(e.target.value)}
                />
              </label>
              <label className="block">
                Acuerdos y conclusiones
                <Textarea
                  rows={5}
                  maxLength={12000}
                  disabled={busy}
                  value={conclusions}
                  onChange={(e) => setConclusions(e.target.value)}
                />
              </label>
              <ApprovalFields value={approval} onChange={setApproval} disabled={busy} later />
              {originalApproval && !approval && (
                <p role="alert">La nueva versión se emitirá sin la aprobación registrada.</p>
              )}
              <p>
                Al guardar se consume la autorización. Se conserva el original y se genera un PDF nuevo para
                firmar.
              </p>
              <Button
                type="button"
                disabled={
                  busy ||
                  unchanged ||
                  incompleteApproval(approval) ||
                  conclusions.trim().length < 5 ||
                  (!!board.meeting.development.trim() && !development.trim())
                }
                onClick={() => save.mutate('correct')}
              >
                Guardar nueva versión
              </Button>
            </>
          )}
        </>
      ) : (
        <p>
          Administración o Rectorado puede autorizar a Secretaría a registrar la aprobación o corregir el
          texto una vez en 24 horas. Las notas permanecen cerradas.
        </p>
      )}
      {board.canReopen &&
        (!action ? (
          <div className="flex flex-wrap gap-2">
            {expired && (
              <Button
                type="button"
                disabled={busy || !board.secretaryId}
                onClick={() => setAction('authorize-correction')}
              >
                Autorizar edición del acta
              </Button>
            )}
            {!board.secretaryId && <p>Asigna una secretaría para autorizar la corrección.</p>}
            <Button type="button" variant="outline" disabled={busy} onClick={() => setAction('reopen')}>
              Reabrir junta completa
            </Button>
          </div>
        ) : (
          <>
            <p>
              {action === 'reopen'
                ? 'Se actualizará el consolidado y se cancelará cualquier permiso de corrección. El tutor deberá volver a confirmar las notas antes del nuevo cierre.'
                : 'Se habilitará la edición del desarrollo, los acuerdos y la aprobación para ' +
                  board.secretaryName +
                  '.'}
            </p>
            <label className="block">
              Motivo obligatorio (5 a 500 caracteres)
              <Textarea
                value={reason}
                maxLength={500}
                disabled={busy}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={busy || reason.trim().length < 5}
                onClick={() => save.mutate(action)}
              >
                {action === 'reopen' ? 'Confirmar reapertura' : 'Autorizar por 24 horas'}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => {
                  setAction(undefined)
                  setReason('')
                }}
              >
                Cancelar
              </Button>
            </div>
          </>
        ))}
    </section>
  )
}

const actions: Record<string, string> = {
  'course_board.authorize_correction': 'Corrección autorizada',
  'course_board.record_approval': 'Aprobación registrada',
  'course_board.correct_minutes': 'Acta corregida',
  'course_board.close': 'Junta cerrada',
  'course_board.reopen': 'Junta reabierta',
}
export function MinutesHistory({ board }: { board: api.BoardData }) {
  if (!board.history?.length) return null
  return (
    <details className="rounded-lg border p-4 text-sm">
      <summary className="cursor-pointer font-medium">Historial del acta</summary>
      {board.history.map((h) => (
        <div key={h.id} className="mt-3">
          <strong>{actions[h.action]}</strong> · {h.author} · {new Date(h.createdAt).toLocaleString('es-EC')}
          {h.reason && <p className="break-words">{h.reason}</p>}
        </div>
      ))}
    </details>
  )
}
