import type { Prisma } from '@prisma/client'
import { SubscriptionInactiveError } from '../../../shared/domain/errors/app.errors'
import { computeSubscriptionStatus } from '../domain/subscription-state'
import { consumeStarter, personalPlans, starterUsage, type Action } from '../domain/plan-limits'

async function starterSubscription(db: Prisma.TransactionClient, institutionId: string, writing: boolean) {
  const sub = await db.subscription.findUnique({
    where: { institutionId },
    select: {
      plan: true, personalTier: true, personalUsage: true, expiresAt: true, startsAt: true,
      graceDays: true, suspendedAt: true, institution: { select: { settings: true } },
    },
  })
  if (!sub || (sub.institution.settings as { accountType?: string } | null)?.accountType !== 'personal') return null
  if (computeSubscriptionStatus(sub).readOnly) {
    if (writing) throw new SubscriptionInactiveError()
    return null
  }
  return sub.plan === 'paid' && sub.personalTier === 'starter' ? sub : null
}

export async function planUsage(db: Prisma.TransactionClient, institutionId: string) {
  const sub = await starterSubscription(db, institutionId, false)
  return sub && { ...personalPlans.starter, ...starterUsage(sub.personalUsage) }
}

// Mantener la reserva y la creación en la misma transacción. Dos dispositivos
// no pueden consumir el último cupo simultáneamente.
export async function consumePlan(tx: Prisma.TransactionClient, institutionId: string, action: Action) {
  await tx.$queryRaw`SELECT id FROM subscriptions WHERE institution_id = ${institutionId} FOR UPDATE`
  const sub = await starterSubscription(tx, institutionId, true)
  if (!sub) return null
  const usage = consumeStarter(sub.personalUsage, action)
  await tx.subscription.update({ where: { institutionId }, data: { personalUsage: usage } })
  return { ...personalPlans.starter, ...usage }
}
