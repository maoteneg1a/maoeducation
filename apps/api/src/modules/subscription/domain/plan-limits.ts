import { z } from 'zod'
import { ForbiddenError } from '../../../shared/domain/errors/app.errors'

export const personalPlans = {
  starter: { playBanksPerMonth: 2, educaSubjectsPerYear: 2 },
  pro: { playBanksPerMonth: null, educaSubjectsPerYear: null },
} as const

const usageSchema = z.object({
  play: z.object({ month: z.string(), count: z.number().int().nonnegative() }).optional(),
  subjects: z.record(z.array(z.string())).default({}),
})
export type Action = { kind: 'bank' } | { kind: 'educa'; year: string; subject: string }

export function starterUsage(raw: unknown, now = new Date()) {
  const usage = usageSchema.parse(raw)
  // Ecuador continental (UTC-5), independiente del huso del servidor.
  const month = new Date(now.getTime() - 5 * 3600000).toISOString().slice(0, 7)
  const play = usage.play?.month === month ? usage.play : { month, count: 0 }
  return { play, subjects: usage.subjects }
}

export function consumeStarter(raw: unknown, action: Action, now = new Date()) {
  const usage = starterUsage(raw, now)
  if (action.kind === 'bank') {
    if (usage.play.count >= personalPlans.starter.playBanksPerMonth) {
      throw new ForbiddenError('Ya guardaste dos bancos este mes. Puedes editar los existentes o pasar a Pro.')
    }
    usage.play.count++
  } else {
    const subjects = usage.subjects[action.year] ?? []
    if (!subjects.includes(action.subject)) {
      if (subjects.length >= personalPlans.starter.educaSubjectsPerYear) {
        throw new ForbiddenError('Ya usaste dos materias este año lectivo. Pasa a Pro para enviar otras materias.')
      }
      usage.subjects[action.year] = [...subjects, action.subject]
    }
  }
  return usage
}
