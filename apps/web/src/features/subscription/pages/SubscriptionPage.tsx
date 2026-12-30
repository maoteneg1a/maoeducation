import { useAuthStore } from '@/store/auth.store'
import { useState } from 'react'
import { CheckCircle2, Clock, CreditCard, FileText, Lock, Upload, XCircle } from 'lucide-react'
import { Card } from '@/shared/components/ui/card'
import { Button } from '@/shared/components/ui/button'
import { Badge } from '@/shared/components/ui/badge'
import { LoadingSpinner } from '@/shared/components/feedback/loading-spinner'
import { EmptyState } from '@/shared/components/feedback/empty-state'
import { cn } from '@/shared/lib/utils'
import { useSubscriptionDetail } from '../hooks/useSubscription'
import { UploadReceiptDialog } from '../components/UploadReceiptDialog'
import { subscriptionApi, type PersonalOffer, type PaymentStatus, type SubscriptionStatus } from '../api/subscription.api'

function formatDate(iso: string): string {
  return new Date(iso).toLocaleDateString('es-EC', { day: 'numeric', month: 'long', year: 'numeric' })
}

const STATE_LABELS: Record<SubscriptionStatus['state'], string> = {
  trial: 'Prueba gratuita',
  active: 'Activa',
  grace: 'Vencida · en tolerancia',
  readonly: 'Vencida',
  suspended: 'Suspendida',
}

const STATE_STYLES: Record<SubscriptionStatus['state'], string> = {
  trial: 'bg-blue-50 text-blue-700 border-blue-200',
  active: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  grace: 'bg-amber-50 text-amber-700 border-amber-200',
  readonly: 'bg-red-50 text-red-700 border-red-200',
  suspended: 'bg-red-50 text-red-700 border-red-200',
}

const PAYMENT_LABELS: Record<PaymentStatus, string> = {
  pending: 'En revisión',
  approved: 'Aprobado',
  rejected: 'Rechazado',
}

const PAYMENT_ICONS: Record<PaymentStatus, React.ElementType> = {
  pending: Clock,
  approved: CheckCircle2,
  rejected: XCircle,
}

const PAYMENT_STYLES: Record<PaymentStatus, string> = {
  pending: 'text-amber-600',
  approved: 'text-emerald-600',
  rejected: 'text-red-600',
}

export function SubscriptionPage() {
  const simple = useAuthStore(s => s.user?.institution?.simpleCountry)
  const { data, isLoading } = useSubscriptionDetail()
  const [selection, select] = useState<PersonalOffer>()
  const [uploadOpen, setUploadOpen] = useState(false)

  const openReceipt = async (paymentId: string) => {
    const url = await subscriptionApi.getReceiptUrl(paymentId)
    window.open(url, '_blank', 'noopener')
    // El blob se libera cuando el navegador ya lo abrió.
    setTimeout(() => URL.revokeObjectURL(url), 60_000)
  }

  if (isLoading) return <LoadingSpinner />

  const status = data?.status ?? null
  const offer = data?.offer
  const money = (amount: number) => 'USD ' + amount.toFixed(2).replace('.', ',')

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-semibold">Suscripción</h1>
        <p className="text-sm text-muted-foreground">
          Estado de tu cuenta y comprobantes de pago enviados.
        </p>
      </div>

      {!status ? (
        <Card className="p-6">
          <EmptyState
            icon={Lock}
            title="Sin suscripción registrada"
            description="Esta cuenta no tiene un período de facturación configurado. Contacta a soporte si necesitas activarla."
          />
        </Card>
      ) : (
        <Card className={cn('border p-6', STATE_STYLES[status.state])}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wide opacity-70">
                  Estado
                </span>
                <Badge variant="outline" className="border bg-white text-slate-900">{STATE_LABELS[status.state]}</Badge>
              </div>

              <p className="text-2xl font-semibold leading-tight">
                {status.state === 'suspended' ? 'Contacta con soporte' : status.readOnly
                  ? 'Renueva para reactivar tu cuenta'
                  : status.daysRemaining > 0
                    ? `${status.daysRemaining} ${status.daysRemaining === 1 ? 'día' : 'días'} restantes`
                    : 'Vence hoy'}
              </p>

              <dl className="space-y-0.5 text-sm opacity-80">
                <div className="flex gap-2">
                  <dt>Vigente hasta:</dt>
                  <dd className="font-medium">{formatDate(status.expiresAt)}</dd>
                </div>
                {status.state === 'grace' && (
                  <div className="flex gap-2">
                    <dt>Pasa a solo lectura el:</dt>
                    <dd className="font-medium">{formatDate(status.graceEndsAt)}</dd>
                  </div>
                )}
              </dl>
            </div>

            {!offer && status.state !== 'suspended' && (
              <Button onClick={() => setUploadOpen(true)}>
                <Upload className="mr-2 h-4 w-4" />
                Enviar comprobante
              </Button>
            )}
          </div>

          {status.state === 'readonly' && (
            <p className="mt-4 rounded-md bg-white/60 px-3 py-2 text-sm">
              Puedes consultar y exportar tus datos. Para volver a editar, envía el
              comprobante de pago para que el superadministrador reactive tu cuenta.
            </p>
          )}
        </Card>
      )}

      {offer && status?.state !== 'suspended' && (
        <Card className="grid gap-6 overflow-hidden border-blue-200 p-5 sm:p-7 lg:grid-cols-[1.2fr_1fr]">
          <div>
            <Badge variant="outline" className="bg-emerald-50 text-emerald-800">Plan anual personal</Badge>
            <h2 className="mt-3 text-2xl font-bold">Auleka Docente</h2>
            <ul className="mt-4 space-y-3 text-sm leading-6">
              {(simple ? [
                'Crea cursos con tus propios períodos y materias.',
                'Pega una lista de nombres sin documentos de identidad.',
                'Registra asistencia y notas, y descarga el resumen de tu curso.',
                'Organiza juegos de preguntas con Auleka Play.',
              ] : [
                'Importa tu lista de Excel y registra notas y asistencia.',
                'Genera boletines y descarga el consolidado con un clic.',
                'Carga promedios de todas tus materias en Educa Ecuador.',
                'Crea bancos sin límite en Play y comparte con Auleka Community.',
              ]).map(item => <li className="flex gap-2" key={item}>
                <CheckCircle2 className="mt-1 h-4 w-4 shrink-0 text-emerald-600" />{item}
              </li>)}
            </ul>
          </div>
          <div className="space-y-3 rounded-xl bg-blue-50 p-5">
            <p className="text-sm font-semibold text-blue-800">{offer.code === 'first_year' ? 'Tu primer año' : 'Renovación anual'}</p>
            <p className="text-3xl font-bold">{money(offer.price)}</p>
            <p className="text-sm">{offer.code === 'first_year' && <>Después, {money(offer.renewalPrice)} al año. </>}Sin renovación automática.</p>
            {data?.payments.some(p => p.status === 'pending') ? (
              <p role="status" className="font-semibold">Estamos revisando tu comprobante. No necesitas pagar otra vez.</p>
            ) : (
              <>
                <Button className="w-full" asChild><a href={offer.paymentUrl} target="_blank" rel="noopener noreferrer">
                  <CreditCard className="mr-2 h-4 w-4" />{offer.code === 'first_year' ? 'Pagar' : 'Renovar'} con PayPhone
                </a></Button>
                <p className="text-sm">Después de pagar, envía tu comprobante y número de transacción. Activamos el año al verificar el pago.</p>
                <Button variant="outline" className="w-full" onClick={() => { select(offer); setUploadOpen(true) }}>Enviar comprobante</Button>
              </>
            )}
          </div>
        </Card>
      )}

      <div className="space-y-3">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          Comprobantes enviados
        </h2>

        {!data?.payments.length ? (
          <Card className="p-6">
            <EmptyState
              icon={FileText}
              title="Todavía no enviaste comprobantes"
              description="Cuando hagas el pago, sube la captura aquí para que activemos tu cuenta."
            />
          </Card>
        ) : (
          <div className="space-y-2">
            {data.payments.map((p) => {
              const Icon = PAYMENT_ICONS[p.status]
              return (
                <Card key={p.id} className="flex flex-wrap items-center gap-4 p-4">
                  <Icon className={cn('h-5 w-5 shrink-0', PAYMENT_STYLES[p.status])} />

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-medium">
                        {p.amount !== null
                          ? `${p.currency} ${p.amount.toFixed(2)}`
                          : 'Monto no especificado'}
                      </span>
                      <Badge variant="outline" className={PAYMENT_STYLES[p.status]}>
                        {PAYMENT_LABELS[p.status]}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {p.personalOfferCode && (p.personalOfferCode === 'renewal' ? 'Renovación · ' : 'Primer año · ')}
                      Enviado el {formatDate(p.createdAt)}
                      {p.reference && ` · ${p.reference}`}
                      {p.uploaderName && ` · ${p.uploaderName}`}
                    </p>
                    {p.reviewNotes && (
                      <p className="mt-1 text-xs text-muted-foreground">
                        <span className="font-medium">Respuesta:</span> {p.reviewNotes}
                      </p>
                    )}
                  </div>

                  <Button variant="outline" size="sm" onClick={() => openReceipt(p.id)}>
                    Ver comprobante
                  </Button>
                </Card>
              )
            })}
          </div>
        )}
      </div>

      {uploadOpen && <UploadReceiptDialog open onClose={() => setUploadOpen(false)} offer={selection} />}
    </div>
  )
}
