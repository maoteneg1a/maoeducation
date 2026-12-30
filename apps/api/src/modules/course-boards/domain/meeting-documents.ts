import { isDeepStrictEqual } from 'node:util'
import { meetingDetailsSchema, type MeetingDetails } from './meeting-details'
import type { BoardSnapshot } from './course-board.types'

type Kind = 'CALL' | 'ATTENDANCE'

// El historial completo sigue disponible para detectar reprogramaciones y auditar Avisos.
export function finalDocuments<T extends { kind: string }>(newestFirst: T[]): T[] {
  const seen = new Set<string>()
  return newestFirst.filter(file => {
    if (file.kind !== 'CALL' && file.kind !== 'ATTENDANCE') return true
    if (seen.has(file.kind)) return false
    seen.add(file.kind)
    return true
  })
}

// Solo los datos impresos en meeting-pdf. Las firmas quedan en blanco en ambos formatos.
function printedFields(kind: Kind, m: MeetingDetails) {
  const { number, shift, meetingDate, location, startTime, agenda } = m
  const participants = m.participants.map(({ name, role }) => ({ name, role }))
  const common = { number, shift, meetingDate, location, startTime, agenda, participants }
  if (kind === 'ATTENDANCE') return common
  const { invitationDate, scheduledEndTime, responsible, phone, email, background } = m
  return { ...common, invitationDate, scheduledEndTime, responsible, phone, email, background }
}

export function meetingArchive(matrix: BoardSnapshot) {
  const { meeting, institutionName, parallelName, yearName, logoUrl, config } = matrix
  return { meeting, institutionName, parallelName, yearName, logoUrl: logoUrl ?? null, title: config.title }
}

export function matchesDocument(kind: Kind, snapshot: unknown, matrix: BoardSnapshot) {
  const previous = snapshot as Partial<ReturnType<typeof meetingArchive>> | null
  const meeting = meetingDetailsSchema.safeParse(previous?.meeting)
  if (!previous || !meeting.success || !matrix.meeting) return false
  const current = meetingArchive(matrix)
  // Las primeras versiones solo guardaban el paralelo y la ficha.
  for (const key of ['institutionName', 'parallelName', 'yearName', 'logoUrl', 'title'] as const) {
    if (key in previous && previous[key] !== current[key]) return false
  }
  return isDeepStrictEqual(printedFields(kind, meeting.data), printedFields(kind, matrix.meeting))
}
