import { z } from 'zod'
import { BadRequestError } from '../../shared/domain/errors/app.errors'

export function useSimpleClassroom(input: { country?: string; classroomMode?: string }) {
  return input.classroomMode === 'simple' || input.country === 'OTHER' || input.country === 'CO'
}

export function isSimple(settings: unknown) {
  const s = settings as Record<string, unknown> | null
  return s?.accountType === 'personal' && s.classroomMode === 'simple'
}

const text = z.string().trim().min(1).max(120)
const names = z
  .array(text)
  .min(1)
  .refine(
    (items) => new Set(items.map((name) => name.toLowerCase())).size === items.length,
    'Hay nombres repetidos. Añade un apellido o una inicial para distinguirlos.',
  )
export const configSchema = z
  .object({
    name: text,
    subjects: names,
    periods: names,
    students: names,
    scale: z.union([z.literal(5), z.literal(10), z.literal(100)]),
  })
  .strict()
type Config = z.infer<typeof configSchema>

export const updateSchema = z.object({ revision: z.number().int().positive(), config: configSchema }).strict()
export const entrySchema = z
  .object({
    revision: z.number().int().positive(),
    period: z.number().int().nonnegative(),
    subject: z.number().int().nonnegative(),
    day: z.string().date(),
    // Una actividad vacía identifica la asistencia diaria de la materia.
    activity: z.string().trim().max(120),
    marks: z.array(z.union([z.number().finite(), z.enum(['P', 'A', 'T']), z.null()])),
  })
  .strict()

export function checkEntry(config: Config, entry: z.infer<typeof entrySchema>) {
  if (
    !config.periods[entry.period] ||
    !config.subjects[entry.subject] ||
    entry.marks.length !== config.students.length
  )
    throw new BadRequestError('Revisa la materia, el período y la lista del curso.')
  for (const mark of entry.marks) {
    if (mark === null) continue
    if (
      entry.activity ? typeof mark !== 'number' || mark < 0 || mark > config.scale : typeof mark !== 'string'
    )
      throw new BadRequestError('La asistencia o la nota no corresponde a la escala del curso.')
  }
}

// Una posición ya usada sigue designando al mismo estudiante, materia o período.
export function checkExtension(current: Config, next: Config) {
  for (const key of ['periods', 'subjects', 'students'] as const) {
    if (current[key].some((value, i) => next[key][i] !== value))
      throw new BadRequestError(
        'Con registros guardados solo puedes agregar elementos al final de las listas.',
      )
  }
  if (current.scale !== next.scale) throw new BadRequestError('El curso ya tiene registros con otra escala.')
}
