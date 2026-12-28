import { randomBytes } from 'node:crypto'
import type { FastifyInstance } from 'fastify'
import { z } from 'zod'

// The display receives a single public frame, never the teacher's question bank.
const frame = z
  .object({
    title: z.string().max(90),
    game: z.enum(['race', 'boxes', 'corners']),
    teams: z
      .array(z.object({ name: z.string().max(22), score: z.number().int().min(0).max(10000) }).strict())
      .min(1)
      .max(300),
    total: z.number().int().min(1).max(30),
    used: z.array(z.number().int().min(0).max(29)).max(30),
    phase: z.enum(['choose', 'question', 'answer', 'end']),
    wrongOptions: z.array(z.number().int().min(0).max(3)).max(3).optional(),
    badgeCounts: z.array(z.number().int().nonnegative()).length(4).optional(),
    points: z.number().int().min(0).max(300),
    question: z
      .object({
        text: z.string().max(300),
        options: z.array(z.string().max(150)).length(4),
        answer: z.number().int().min(0).max(3).optional(),
        note: z.string().max(300).optional(),
      })
      .strict()
      .optional(),
  })
  .strict()
  .refine(
    (f) =>
      !f.wrongOptions ||
      (f.phase === 'answer' &&
        f.question?.answer !== undefined &&
        !f.wrongOptions.includes(f.question.answer) &&
        new Set(f.wrongOptions).size === f.wrongOptions.length),
  )
  .refine((f) => !f.badgeCounts || f.phase === 'end')
  .refine((f) => f.phase === 'answer' || (f.question?.answer === undefined && f.question?.note === undefined))

type Room = { secret: string; expires: number; revision: number; view: z.infer<typeof frame> }
const ttl = 3 * 60 * 60 * 1000
export default async function playRoutes(app: FastifyInstance) {
  const rooms = new Map<string, Room>()
  const cleanup = setInterval(() => {
    for (const [id, room] of rooms) if (room.expires <= Date.now()) rooms.delete(id)
  }, 60000)
  cleanup.unref()
  app.addHook('onClose', async () => {
    clearInterval(cleanup)
  })
  const limits = (max: number) => ({
    bodyLimit: 65536,
    config: { rateLimit: { max, timeWindow: '1 minute' } },
  })
  app.post('/play', limits(12), async (req, reply) => {
    const result = frame.safeParse(req.body)
    if (!result.success) return reply.code(400).send()
    if (rooms.size >= 2000) return reply.code(503).send()
    let code: string
    do {
      code = randomBytes(4).toString('hex').toUpperCase()
    } while (rooms.has(code))
    const secret = randomBytes(32).toString('hex')
    rooms.set(code, { secret, expires: Date.now() + ttl, revision: 0, view: result.data })
    return reply.header('Cache-Control', 'no-store').send({ code, secret })
  })
  app.get<{ Params: { code: string } }>('/play/:code', limits(1200), async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room || room.expires <= Date.now()) return reply.code(404).send()
    return reply.header('Cache-Control', 'no-store').send(room.view)
  })
  app.post<{ Params: { code: string } }>('/play/:code', limits(300), async (req, reply) => {
    const room = rooms.get(req.params.code)
    if (!room || room.expires <= Date.now()) return reply.code(404).send()
    if (req.headers.authorization !== 'Bearer ' + room.secret) return reply.code(403).send()
    const result = z
      .object({ revision: z.number().int().positive(), view: frame.nullable() })
      .strict()
      .safeParse(req.body)
    if (!result.success) return reply.code(400).send()
    if (result.data.revision > room.revision) {
      if (result.data.view === null) rooms.delete(req.params.code)
      else Object.assign(room, result.data)
    }
    return reply.code(204).send()
  })
}
