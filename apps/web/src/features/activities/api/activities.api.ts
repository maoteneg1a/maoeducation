import { apiGet, apiPost, apiPut, apiPatch, apiDelete } from '@/shared/lib/api-client'

// ---- Interfaces ----

export interface ActivityType {
  id: string
  name: string
  code: string
  isActive: boolean
  sortOrder: number
}

export interface Insumo {
  id: string
  name: string
  sortOrder: number
  weight: number
  courseAssignmentId: string
  academicPeriodId: string
}

export interface Activity {
  id: string
  name: string
  sortOrder?: number
  description?: string
  maxScore: number
  activityDate: string | null
  isPublished: boolean
  activityTypeId: string
  activityTypeName?: string
  activityType?: { id: string; name: string; code: string }
  insumoId?: string
  taskId?: string
  courseAssignmentId: string
  academicPeriodId: string
  metadata?: Record<string, unknown>
  /** Destreza del banco curricular vinculada a esta actividad — habilita el refuerzo automático por destreza. */
  curriculumSkillId?: string | null
  curriculumSkill?: { id: string; code: string; description: string } | null
  /** Equivalente a curriculumSkillId para el modelo por competencias. */
  competencyId?: string | null
  competency?: { id: string; code: string; text: string } | null
  /** Notas ya registradas para la actividad (lo devuelve el listado). */
  _count?: { grades: number }
}

export type GradeStatus = 'entregado' | 'no_realizado' | 'atrasado' | 'excusado'

export interface StudentGrade {
  closedPlanId?: string | null
  studentId: string
  studentName: string
  activityId: string
  score: number | null
  reinforcementScore: number | null
  effectiveScore: number | null
  /** replace | average (histórico) o agreement_formative | agreement_direct | agreement_with_reinforcement (Acuerdo 2026-00082-A). */
  reinforcementMode: string | null
  status: GradeStatus
  isExcused: boolean
}

interface GradeApiRow {
  closedPlanId?: string | null
  student: { id: string; profile: { firstName: string; lastName: string } }
  enrollmentStatus: string
  grade: {
    id: string
    score: number | null
    baseScore?: number | null
    reinforcementScore?: number | null
    reinforcementMode?: string | null
    status?: string | null
    notes?: string | null
  } | null
}

function nullableNumber(value: number | string | null | undefined): number | null {
  if (value == null) return null
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : null
}

export interface GradeInput {
  studentId: string
  activityId: string
  score?: number | null
  status?: GradeStatus
  notes?: string
  reinforcementScore?: number | null
}

export interface GradeCompletion {
  courseAssignmentId: string
  subject: string
  teacher: string
  activities: number
  graded: number
  expected: number
  missing: number
  status: 'no_activities' | 'no_grades' | 'incomplete' | 'complete'
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type StudentGradesSummary = any

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type GradesSummary = any

// ---- API ----

export const activitiesApi = {
  // Activity types
  getTypes: () => apiGet<ActivityType[]>('activity-types'),
  createType: (data: Omit<ActivityType, 'id'>) => apiPost<ActivityType>('activity-types', data),
  updateType: (id: string, data: Partial<Omit<ActivityType, 'id'>>) =>
    apiPut<ActivityType>(`activity-types/${id}`, data),
  toggleType: (id: string) => apiPatch<ActivityType>(`activity-types/${id}/toggle`),

  // Insumos
  getInsumos: (courseAssignmentId: string, periodId: string) =>
    apiGet<Insumo[]>('insumos', { courseAssignmentId, periodId }),
  createInsumo: (data: Omit<Insumo, 'id'>) => apiPost<Insumo>('insumos', data),
  updateInsumo: (id: string, data: Partial<Omit<Insumo, 'id'>>) =>
    apiPut<Insumo>(`insumos/${id}`, data),
  reorderInsumo: (id: string, order: number) => apiPut<Insumo>(`insumos/${id}`, { order }),
  deleteInsumo: (id: string) => apiDelete(`insumos/${id}`),
  getParallelTemplate: (parallelId: string, academicYearId: string, periodId: string) =>
    apiGet<Array<{ name: string; weight: number | null; sortOrder: number }>>('insumos/parallel-template', { parallelId, academicYearId, periodId }),
  createOwnInsumos: (data: { periodId: string; courseAssignmentIds: string[]; names: string[] }) => apiPost<{ assignments: number; created: number; skipped: number }>('insumos/my-assignments', data),
  setupParallelInsumos: (data: {
    parallelId: string
    academicYearId: string
    periodId: string
    insumos: Array<{ name: string; weight?: number; sortOrder: number }>
  }) => apiPost<{ message: string; assignments: number }>('insumos/parallel-setup', data),

  // Activities
  getActivities: (params: {
    courseAssignmentId: string
    periodId: string
    insumoId?: string
  }) => apiGet<Activity[]>('activities', params),

  createActivity: (data: Omit<Activity, 'id' | 'isPublished' | 'activityTypeName'>) =>
    apiPost<Activity>('activities', data),
  updateActivity: (id: string, data: Partial<Omit<Activity, 'id' | 'activityTypeName'>>) =>
    apiPut<Activity>(`activities/${id}`, data),
  reorderActivity: (id: string, order: number) => apiPut<Activity>(`activities/${id}`, { order }),
  publishActivity: (id: string, isPublished = true) =>
    apiPatch<Activity>(`activities/${id}/publish`, { isPublished }),
  assignInsumo: (id: string, insumoId: string) =>
    apiPatch<Activity>(`activities/${id}/insumo`, { insumoId }),
  deleteActivity: (id: string) => apiDelete(`activities/${id}`),
  ensurePeriodProject: (courseAssignmentId: string, periodId: string) => apiPost<Activity>('activities/period-project', { courseAssignmentId, periodId }),
  addPeriodProjectComponent: (courseAssignmentId: string, periodId: string, name: string) => apiPost<Activity>('activities/period-project/components', { courseAssignmentId, periodId, name }),
  getProjectSharing: (activityId: string) => apiGet<{ options: Array<{ courseAssignmentId: string; subjectName: string; selected: boolean }> }>(`activities/${activityId}/project-sharing`),
  updateProjectSharing: (activityId: string, courseAssignmentIds: string[]) => apiPut<{ options: Array<{ courseAssignmentId: string; subjectName: string; selected: boolean }> }>(`activities/${activityId}/project-sharing`, { courseAssignmentIds }),

  // Grades
  getGradesByActivity: (activityId: string) =>
    apiGet<GradeApiRow[]>('grades', { activityId }).then((rows) =>
      rows.map((r): StudentGrade => ({
        closedPlanId: r.closedPlanId,
        studentId: r.student.id,
        studentName: `${r.student.profile.lastName} ${r.student.profile.firstName}`,
        activityId,
        score: nullableNumber(r.grade?.baseScore ?? r.grade?.score),
        reinforcementScore: nullableNumber(r.grade?.reinforcementScore),
        effectiveScore: nullableNumber(r.grade?.score),
        reinforcementMode: r.grade?.reinforcementMode ?? null,
        status: (r.grade?.status as GradeStatus) ?? 'entregado',
        isExcused: false,
      })),
    ),
  bulkSaveGrades: (grades: GradeInput[]) => apiPut<void>('grades/bulk', { grades }),
  bulkSaveManualInsumoAverages: (items: Array<{
    studentId: string
    insumoId: string
    score: number | null
    reason?: string
  }>) => apiPut<void>('grades/manual-insumo-averages/bulk', { items }),
  getStudentGrades: (studentId: string, params?: object) =>
    apiGet<StudentGradesSummary>(`grades/student/${studentId}`, params as Record<string, string>),
  getGradesSummary: (courseAssignmentId: string, periodId: string) =>
    apiGet<GradesSummary>('grades/summary', { courseAssignmentId, periodId }),
  getGradeCompletion: (periodId: string) =>
    apiGet<GradeCompletion[]>('grades/completion', { periodId }),
}
