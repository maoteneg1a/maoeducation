import { z } from 'zod'

const price = z.number().positive().max(9999).multipleOf(0.01)
const link = z.string().trim().max(250).regex(/^https:\/\/ppls\.me\/[A-Za-z0-9_-]+$/)
export const pricingSchema = z.object({
  starterPrice: price, founderPrice: price, regularPrice: price,
  starterUrl: link, founderUrl: link, regularUrl: link,
  founderLimit: z.number().int().min(0).max(100000),
}).strict().refine(p => p.starterPrice < p.founderPrice && p.founderPrice < p.regularPrice &&
  new Set([p.starterUrl, p.founderUrl, p.regularUrl]).size === 3)

export type Pricing = z.infer<typeof pricingSchema>

export function readPricing(value: unknown): Pricing {
  return pricingSchema.parse({
    starterPrice: 9.99, founderPrice: 19.99, regularPrice: 29.99,
    starterUrl: 'https://ppls.me/nKBsJuqrOsCNfErRJlv5ig', founderUrl: process.env.PERSONAL_FOUNDER_PAYMENT_URL || 'https://ppls.me/ataBnT0TJEM5FYiXy2kbuQ',
    regularUrl: process.env.PERSONAL_REGULAR_PAYMENT_URL || 'https://ppls.me/5gMngoCJi3nZguzplGvmfQ',
    founderLimit: Number(process.env.PERSONAL_FOUNDER_LIMIT ?? 100),
    ...(value && typeof value === 'object' ? value : {}),
  })
}

export function personalOffers(p: Pricing, sold: number, isFounder = false) {
  const remaining = Math.max(0, p.founderLimit - sold)
  const promo = isFounder || remaining > 0
  return {
    starter: { code: 'starter' as const, price: p.starterPrice, paymentUrl: p.starterUrl },
    pro: {
      code: promo ? 'founder' as const : 'regular' as const,
      price: promo ? p.founderPrice : p.regularPrice,
      paymentUrl: promo ? p.founderUrl : p.regularUrl,
      regularPrice: p.regularPrice, isFounder, remaining, limit: p.founderLimit,
    },
  }
}
