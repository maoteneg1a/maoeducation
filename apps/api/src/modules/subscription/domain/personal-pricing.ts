import { z } from 'zod'

const price = z.number().positive().max(9999).multipleOf(0.01)
const link = z.string().trim().max(250).regex(/^https:\/\/ppls\.me\/[A-Za-z0-9_-]+$/)

export const pricingSchema = z.object({
  firstPrice: price, renewalPrice: price,
  firstUrl: link, renewalUrl: link,
}).strict().refine(p => p.firstPrice < p.renewalPrice && p.firstUrl !== p.renewalUrl)

export type Pricing = z.infer<typeof pricingSchema>

export function readPricing(value: unknown): Pricing {
  return pricingSchema.parse(value ?? {
    firstPrice: 9.99,
    renewalPrice: 19.99,
    firstUrl: 'https://ppls.me/nKBsJuqrOsCNfErRJlv5ig',
    renewalUrl: 'https://ppls.me/ataBnT0TJEM5FYiXy2kbuQ',
  })
}

export function personalOffer(p: Pricing, renewal: boolean) {
  return {
    code: renewal ? 'renewal' as const : 'first_year' as const,
    price: renewal ? p.renewalPrice : p.firstPrice,
    paymentUrl: renewal ? p.renewalUrl : p.firstUrl,
    renewalPrice: p.renewalPrice,
  }
}
