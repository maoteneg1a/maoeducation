import type { PrepReport } from '@/features/preparatoria/preparatoria.api'
import { apiClient, apiGet, apiPut } from '@/shared/lib/api-client'
import type { BoardData } from '@/features/course-boards/api/course-boards.api'

export interface GradesReportData {
  assignment: {
    id: string
    examWeight: number
    projectWeight?: number | null
    subject: { name: string }
    parallel: { name: string; level: { name: string } }
    teacher: { id: string; profile: { firstName: string; lastName: string } }
    academicYear: { id: string; name: string }
  }
  insumos: Array<{
    id: string
    name: string
    weight: number | null
    activities: Array<{ id: string; activityTypeId: string; name: string; sortOrder: number; maxScore: number; activityDate: string | null; activityType: { code: string; name: string }; task?: { id: string; title: string } | null }>
  }>
  students: Array<{
    closedPlanId?: string | null
    student: { id: string; profile: { firstName: string; lastName: string; dni?: string } }
    grades: Record<string, number | null>
    summary: GradeSummary
    manualInsumoAverages: Record<string, number>
  }>
}

/** Resumen canónico calculado en el backend (única fuente de verdad). */
export interface GradeSummary {
  weightedContributions?: { formative: number | null; summative: number | null }
  formativeReinforcement?: { mode: 'activity_set' | 'period_formative'; initial: number; result: number; adjusted: number; weight: number; cap: number }
  insumoAvgs: Array<{ id: string; name: string; avg: number | null }>
  insumosBase: number | null
  examenAvg: number | null
  proyectoAvg: number | null
  summativeAvg: number | null
  hasSummative: boolean
  total: number | null
  examWeight: number
}

export interface AttendanceReportData {
  assignment: {
    id: string
    subject: { name: string }
    parallel: { name: string; level: { name: string } }
    academicYear: { id: string; name: string }
  }
  dates: string[]
  students: Array<{
    student: { id: string; profile: { firstName: string; lastName: string } }
    records: Record<string, string>
  }>
}

export interface AttendanceConsolidatedPeriod {
  id: string
  name: string
  startDate: string
  endDate: string
  isActive: boolean
  isClosed: boolean
}

export interface AttendanceConsolidatedYear {
  id: string
  name: string
  isActive: boolean
  academicPeriods: AttendanceConsolidatedPeriod[]
  grades: Array<{ id: string; name: string }>
}

export interface AttendanceConsolidatedTotals {
  attended: number
  excused: number
  absent: number
  late: number
}

export interface AttendanceConsolidatedData {
  institutionName: string
  period: AttendanceConsolidatedPeriod & { academicYear: { id: string; name: string } }
  grades: Array<{
    id: string
    name: string
    totals: AttendanceConsolidatedTotals
    parallels: Array<{
      id: string
      name: string
      students: Array<AttendanceConsolidatedTotals & { id: string; name: string }>
    }>
  }>
}

export interface EnrollmentReportData {
  year: { id: string; name: string }
  totalEnrollments: number
  parallels: Array<{
    parallel: { id: string; name: string; level: { name: string } }
    enrollments: Array<{
      id: string
      status: string
      student: { id: string; profile: { firstName: string; lastName: string; dni?: string; birthDate?: string } }
    }>
  }>
}

export interface MyGradesSubject {
  assignmentId: string
  subjectName: string
  teacherName: string
  examWeight: number
  projectWeight?: number | null
  insumoColumns: Array<{ name: string; avg: number | null; isManual?: boolean }>
  activityGrades: Array<{
    activityId: string
    activityName: string
    insumoName: string
    previousScore: number | null
    reinforcementScore: number | null
    finalScore: number | null
    maxScore: number
    category: 'formative' | 'exam' | 'project'
  }>
  regularAvg: number | null
  examenAvg?: number | null
  proyectoAvg?: number | null
  hasSummative?: boolean
  total: number | null
}

export interface BulletinBranding {
  enabled?: boolean
  institutionName?: string
  title?: string
  subtitle?: string
  logoUrl?: string
  directorName?: string
  directorRole?: string
  teacherLabel?: string
  behaviorLabel?: string
  behaviorText?: string
  observationsLabel?: string
}

export interface BulletinBrandingResponse {
  global: BulletinBranding
  own: BulletinBranding | null
  effective: BulletinBranding
}

export interface BulletinOptionsData {
  years: Array<{ id: string; name: string; isActive: boolean }>
  parallels: Array<{ id: string; name: string; academicYearId: string; level: { name: string } }>
  students: Array<{ id: string; profile: { firstName: string; lastName: string; dni?: string } }>
}

export interface BulletinGradeColumn {
  key: 'regularAvg' | 'examenAvg' | 'proyectoAvg' | 'total'
  label: string
  weight: number | null
}

export interface BulletinSubject {
  examWeight?: number
  projectWeight?: number | null
  assignmentId: string
  subjectName: string
  isQualitative?: boolean
  teacherName: string
  finalAverage: number | null
  finalCode?: string | null
  supletorio?: number | null
  promFinal?: number | null
  periodGrades: Array<{
    periodId: string
    periodName: string
    regularAvg: number | null
    examenAvg: number | null
    proyectoAvg: number | null
    total: number | null
    code?: string | null
  }>
}

export interface StudentBulletinData {
  recommendations?: Array<{ periodId: string; scope: string; text: string }>
  preparatoria?: PrepReport | null
  institution: { id: string; name: string }
  academicYear: { id: string; name: string }
  parallel: {
    id: string
    name: string
    level: { name: string }
    tutor?: { id: string; profile: { firstName: string; lastName: string } } | null
  }
  student: { id: string; profile: { firstName: string; lastName: string; dni?: string } }
  periods: Array<{ id: string; name: string; periodNumber: number }>
  gradingColumns?: BulletinGradeColumn[]
  subjects: BulletinSubject[]
  qualitativeSubjects?: BulletinSubject[]
  qualitativeReporting?: { scale: Array<{ min: number; max: number; code: string; label: string }> } | null
  qualitativeValueScale?: Array<{ min: number; max: number; code: string }>
  attendanceByPeriod: Array<{
    periodId: string
    periodName: string
    justifiedAbsences: number
    unjustifiedAbsences: number
    attendedDays: number
    lateCount: number
  }>
  behaviorByPeriod: Array<{
    periodId: string
    periodName: string
    code: string | null
    notes: string | null
  }>
  overallAverage: number | null
  branding: BulletinBranding
  gradingConfig?: {
    qualitativeScale: Array<{ min: number; max: number; code: string; label: string }>
    behaviorScale?: Array<{ code: string; label: string }>
  }
}

export function getMyGrades(params: { periodId: string; studentId?: string | null }) {
  const p: Record<string, string> = { periodId: params.periodId }
  if (params.studentId) p.studentId = params.studentId
  return apiGet<MyGradesSubject[]>('reports/my-grades', p)
}

export function getGradesReport(params: { courseAssignmentId: string; periodId: string }) {
  return apiGet<GradesReportData>('reports/grades', params)
}

export interface ConsolidatedOptionsData {
  years: Array<{ id: string; name: string; isActive: boolean }>
  yearId: string
  parallels: Array<{ id: string; name: string }>
  periods: Array<{ id: string; name: string; isActive: boolean }>
}
export const getConsolidatedOptions = (yearId?: string) => apiGet<ConsolidatedOptionsData>('reports/consolidated-options', yearId ? { yearId } : undefined)
export const getAcademicConsolidated = (parallelId: string, periodId: string) => apiGet<BoardData['matrix']>('reports/consolidated', { parallelId, periodId })
export async function downloadAcademicConsolidatedPdf(parallelId: string, periodId: string) {
  const blob = await apiClient.get('reports/consolidated/pdf', { searchParams: { parallelId, periodId }, timeout: 120_000 }).blob()
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = 'consolidado-calificaciones.pdf'
  anchor.click()
  URL.revokeObjectURL(url)
}

export function getAttendanceConsolidatedOptions() {
  return apiGet<AttendanceConsolidatedYear[]>('reports/attendance/consolidated/options')
}

export function getAttendanceConsolidated(params: { periodId: string; levelId?: string }) {
  return apiGet<AttendanceConsolidatedData>('reports/attendance/consolidated', params)
}

export function getAttendanceConsolidatedPdf(params: { periodId: string; levelId?: string }) {
  return apiClient.get('reports/attendance/consolidated/pdf', {
    searchParams: { periodId: params.periodId, ...(params.levelId && { levelId: params.levelId }) },
    timeout: 120_000,
  }).blob()
}

export function getAttendanceReport(params: { courseAssignmentId?: string; parallelId?: string; startDate: string; endDate: string }) {
  return apiGet<AttendanceReportData>('reports/attendance', params)
}

export function getEnrollmentReport(params: { yearId: string; parallelId?: string }) {
  const p: Record<string, string> = { yearId: params.yearId }
  if (params.parallelId) p.parallelId = params.parallelId
  return apiGet<EnrollmentReportData>('reports/enrollment', p)
}

export function getBulletinBranding() {
  return apiGet<BulletinBrandingResponse>('reports/bulletin-branding')
}

export function saveGlobalBulletinBranding(data: BulletinBranding) {
  return apiPut('reports/bulletin-branding/global', data)
}

export function saveOwnBulletinBranding(data: BulletinBranding) {
  return apiPut('reports/bulletin-branding/own', data)
}

export async function uploadBulletinLogo(scope: 'global' | 'own', file: File) {
  const form = new FormData()
  form.append('file', file)
  return apiClient.post(`reports/bulletin-branding/${scope}/logo`, { body: form }).json<{ url: string }>()
}

/** Todas las libretas de un paralelo en un solo PDF. Puede tardar con paralelos grandes. */
export async function downloadParallelBulletinsPdf(params: { yearId: string; parallelId: string }) {
  const blob = await apiClient.get('reports/bulletin/parallel/pdf', { searchParams: params, timeout: 180_000 }).blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'libretas-paralelo.pdf'
  a.click()
  URL.revokeObjectURL(url)
}

export async function downloadBulletinPdf(params: { yearId: string; parallelId: string; studentId: string }) {
  const blob = await apiClient.get('reports/bulletin/pdf', { searchParams: params }).blob()
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = 'boletin.pdf'
  a.click()
  URL.revokeObjectURL(url)
}

export function getBulletinOptions(params?: { yearId?: string; parallelId?: string }) {
  return apiGet<BulletinOptionsData>('reports/bulletin-options', params)
}

export function getStudentBulletin(params: { yearId: string; parallelId: string; studentId: string }) {
  return apiGet<StudentBulletinData>('reports/bulletin', params)
}
