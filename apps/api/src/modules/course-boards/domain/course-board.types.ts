import type { MinutesApproval } from './minutes-approval'
import type { MeetingDetails } from './meeting-details'
import type { BoardConfig } from './course-board-config'

export interface BoardSnapshot {
  approval?: MinutesApproval | null
  institutionName: string
  logoUrl?: string | null
  meeting?: MeetingDetails
  parallelName: string
  periodName: string
  yearName: string
  chairName?: string
  tutorName: string
  generatedAt: string
  config: BoardConfig
  evaluationMode?: 'numeric' | 'preparatory'
  preparatoryScale?: Array<{ code: string; label: string }>
  preparatoryIndicators?: Array<{ key: string; code: string; text: string; ambitId: string }>
  qualitativeReporting?: {
    subjectScale?: Array<{ min: number; max: number; code: string }>
    enabled: boolean
    scale: Array<{ min: number; max: number; code: string; label: string }>
    notEvaluatedCode: string
    notEvaluatedLabel: string
  }
  subjects: Array<{ id: string; name: string; teacherId: string; teacherName: string; isQualitative: boolean }>
  rows: Array<{
    id: string; name: string; dni: string | null
    grades: Array<{ assignmentId: string; value: number | null; display: string; numericDisplay?: string; qualitativeCode?: string | null; qualitativeCounts?: Record<string, number>; qualitativeDetails?: Array<{ itemKey: string; code: string | null }>; missingCount?: number; partial: boolean }>
    absences: number; late: number; incidents: number; reinforcement: number; behavior: string | null; observation: string | null
  }>
}
export interface BoardReportDocument {
  pdfFormatVersion?: number
  typeKey: string; title: string; authorId: string; authorName: string
  courseAssignmentId: string | null; subjectName: string | null
  situation: string; actions: string; recommendations: string
  labels: { situation: string; actions: string; recommendations: string }
  institutionName: string; parallelName: string; yearName: string; periodName: string; generatedAt: string
}
