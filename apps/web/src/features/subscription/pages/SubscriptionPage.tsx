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
  const offers = data?.offers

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

            {!offers && status.state !== 'suspended' && (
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

      {offers && status?.state !== 'suspended' && (
        <section className="space-y-4">
          <h2 className="text-lg font-semibold">Planes personales · Pago anual sin renovación automática</h2>
          {data?.payments.some(p => p.status === 'pending') ? (
            <Card className="p-5">Estamos revisando tu comprobante. No necesitas pagar otra vez.</Card>
          ) : (
            <div className="grid gap-4 lg:grid-cols-2">
              {[offers.starter, offers.pro].map(offer => {
                const starter = offer.code === 'starter'
                const current = status?.state === 'active' && data?.personalTier === (starter ? 'starter' : 'pro')
                const downgrade = starter && status?.state === 'active' && data?.personalTier === 'pro'
                return (
                  <Card key={offer.code} className={cn('flex flex-col gap-3 p-6', !starter && 'border-blue-300 bg-blue-50')}>
                    <h3 className="text-xl font-bold">{starter ? 'Starter' : 'Pro'} {current && <Badge>Plan actual</Badge>}</h3>
                    <p className="text-3xl font-bold">USD {offer.price.toFixed(2)} <span className="text-base font-normal">/ año</span></p>
                    <p>{starter ? 'Notas, asistencia y boletines. Educa Ecuador para 2 materias por año lectivo y 2 bancos nuevos de Play al mes.' : 'Todo Starter, sin límite de materias en Educa Ecuador ni de bancos nuevos en Play.'}</p>
                    {offer.code === 'founder' && <p className="text-sm font-semibold text-blue-800">
                      {offers.pro.isFounder ? 'Conservas tu tarifa fundadora al renovar.' :
                        <>Precio fundador para las primeras {offers.pro.limit} aulas Pro aprobadas. Quedan {offers.pro.remaining} cupos. Luego USD {offers.pro.regularPrice.toFixed(2)} al año.</>}
                    </p>}
                    {downgrade ? <p>Disponible al vencer Pro.</p> : (
                      <div className="mt-auto flex flex-wrap gap-2 pt-3">
                        <Button asChild><a href={offer.paymentUrl} target="_blank" rel="noopener noreferrer">
                          <CreditCard className="mr-2 h-4 w-4" />{current ? 'Renovar' : 'Pagar'} con PayPhone
                        </a></Button>
                        <Button variant="outline" onClick={() => { select(offer); setUploadOpen(true) }}>Enviar comprobante</Button>
                      </div>
                    )}
                  </Card>
                )
              })}
            </div>
          )}
          <p className="text-sm text-muted-foreground">Después de pagar, envía el comprobante y el número de transacción del plan elegido. Activamos el año cuando verificamos el pago.</p>
        </section>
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
                      {p.personalOfferCode && (p.personalOfferCode === 'starter' ? 'Starter · ' : p.personalOfferCode === 'founder' ? 'Pro fundador · ' : 'Pro · ')}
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
