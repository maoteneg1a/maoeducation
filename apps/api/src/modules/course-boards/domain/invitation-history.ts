import { convocationHash } from './convocation-recipients'
import { readMeeting, type MeetingDetails } from './meeting-details'

export function schedule({ meetingDate, startTime, scheduledEndTime }: MeetingDetails) {
  return { meetingDate, startTime, scheduledEndTime }
}

export function scheduleText(m: ReturnType<typeof schedule>) {
  return m.meetingDate.split('-').reverse().join('/') + ' · ' + m.startTime + (m.scheduledEndTime ? ' – ' + m.scheduledEndTime : '')
}

// Las descargas también crean evidencias CALL, pero solo las publicaciones tienen announcementId.
export function invitationHistory(files: Array<{ kind: string; snapshot: unknown }>, noticeId: string) {
  return files.flatMap(file => {
    const snapshot = file.snapshot as { announcementId?: string; invitationHash?: string; meeting?: unknown } | null
    if (file.kind !== 'CALL' || snapshot?.announcementId !== noticeId) return []
    return [{ hash: snapshot.invitationHash, ...schedule(readMeeting(snapshot.meeting)) }]
  })
}

export function invitationState(files: Parameters<typeof invitationHistory>[0], noticeId: string, meeting: MeetingDetails) {
  const history = invitationHistory(files, noticeId)
  const latest = history[0]
  const current = scheduleText(meeting)
  return {
    needsUpdate: latest?.hash !== convocationHash(meeting),
    publishedSchedule: latest ? scheduleText(latest) : null,
    rescheduling: !!latest && current !== scheduleText(latest),
    rescheduled: history.some(entry => scheduleText(entry) !== scheduleText(latest)),
  }
}
