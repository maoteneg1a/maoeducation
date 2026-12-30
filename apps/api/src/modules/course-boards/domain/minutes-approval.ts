import { z } from 'zod'
import { BadRequestError } from '../../../shared/domain/errors/app.errors'
import type { MeetingDetails } from './meeting-details'

const schema = z.object({
  date: z.string().date(),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  text: z.string().trim().min(1).max(4000),
})

export type MinutesApproval = z.infer<typeof schema>

export function validateApproval(input: MinutesApproval, meeting?: MeetingDetails): MinutesApproval {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new BadRequestError('Completa el texto, la fecha y la hora de aprobación.')
  const { date, time } = parsed.data
  if (meeting?.meetingDate && date + time < meeting.meetingDate + meeting.startTime) {
    throw new BadRequestError('La aprobación no puede ser anterior al inicio de la junta.')
  }
  return parsed.data
}

export function approvalText({ date, time, text }: MinutesApproval) {
  return `Fecha de aprobación: ${date.split('-').reverse().join('/')}     Hora: ${time}\n${text}`
}
