import { Input } from '@/shared/components/ui/input'
import { Textarea } from '@/shared/components/ui/textarea'
import type { MinutesApproval } from '../api/course-boards.api'

export function incompleteApproval(value: MinutesApproval | null) {
  return !!value && (!value.date || !value.time || !value.text.trim())
}

export function ApprovalFields({
  value,
  onChange,
  disabled,
  later = false,
}: {
  value: MinutesApproval | null
  onChange: (value: MinutesApproval | null) => void
  disabled: boolean
  later?: boolean
}) {
  return (
    <fieldset disabled={disabled} className="space-y-3 rounded-lg border p-4 text-sm">
      <label className="flex items-center gap-2 font-semibold">
        <input
          type="checkbox"
          checked={!!value}
          onChange={(e) => onChange(e.target.checked ? { date: '', time: '', text: '' } : null)}
        />
        Registrar aprobación del acta
      </label>
      {value ? (
        <>
          <p className="text-muted-foreground">
            Registra lo que decidió la junta. Se imprimirá después de Aceptación y antes de las firmas.
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1">
              Fecha de aprobación
              <Input
                type="date"
                required
                value={value.date}
                onChange={(e) => onChange({ ...value, date: e.target.value })}
              />
            </label>
            <label className="space-y-1">
              Hora de aprobación
              <Input
                type="time"
                required
                value={value.time}
                onChange={(e) => onChange({ ...value, time: e.target.value })}
              />
            </label>
          </div>
          <label className="block space-y-1">
            Texto de aprobación
            <Textarea
              rows={3}
              required
              maxLength={4000}
              placeholder="Ejemplo: Tras la lectura del acta, la junta la aprueba sin observaciones."
              value={value.text}
              onChange={(e) => onChange({ ...value, text: e.target.value })}
            />
          </label>
          <p className="text-xs text-muted-foreground">
            Completa los tres campos.{' '}
            {later ? 'Se guardarán al emitir la nueva versión.' : 'Se guardarán al cerrar la junta.'}
          </p>
        </>
      ) : (
        <p className="text-muted-foreground">
          {later
            ? 'Marca esta opción si la junta aprobó el acta en una reunión posterior.'
            : 'Si se aprueba en la próxima reunión, puedes cerrar sin este apartado. Luego solicita autorización para añadirlo a esta acta.'}
        </p>
      )}
    </fieldset>
  )
}
