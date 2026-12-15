import { apiClient, apiDelete, apiGet } from '@/shared/lib/api-client'

export interface PlanningContext { id: string; situationId: string; weekNumber: number; weeklyPeriods: number; name: string | null; situation: string; subject: string; grade: string }
export interface LibraryItem { id: string; parentId: string | null; planningWeekId: string | null; kind: 'class' | 'material'; title: string; content: string; metadata: Record<string, unknown>; createdAt: string; updatedAt: string }
export interface GenerateClassInput { planningWeekId?: string; grade: string; subject: string; topic: string; durationMinutes: number; availableMaterials: string; ownContext?: string; customSaberes?: string; request?: string }
export interface GenerateSessionsInput extends GenerateClassInput { sessionsCount: number }

export const teacherLibraryApi = {
  contexts: () => apiGet<PlanningContext[]>('teacher-library/contexts'),
  list: () => apiGet<LibraryItem[]>('teacher-library'),
  generateClass: (data: GenerateClassInput) => apiClient.post('teacher-library/classes/generate', { json: data, timeout: 130_000, headers: { 'Idempotency-Key': crypto.randomUUID() } }).json<LibraryItem>(),
  generateSessions: (data: GenerateSessionsInput) => apiClient.post('teacher-library/classes/generate-sessions', { json: data, timeout: 180_000, headers: { 'Idempotency-Key': crypto.randomUUID() } }).json<LibraryItem[]>(),
  generateMaterial: (classId: string, data: { request: string; type?: string }) => apiClient.post(`teacher-library/${classId}/materials/generate`, { json: data, timeout: 130_000, headers: { 'Idempotency-Key': crypto.randomUUID() } }).json<LibraryItem>(),
  remove: (id: string) => apiDelete(`teacher-library/${id}`),
  downloadPdf: async (item: LibraryItem) => {
    const blob = await apiClient.get(`teacher-library/${item.id}/pdf`).blob()
    const url = URL.createObjectURL(blob); const link = document.createElement('a')
    link.href = url; link.download = `${item.title.replace(/[^a-zA-Z0-9áéíóúÁÉÍÓÚñÑ_-]+/g, '-')}.pdf`; link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}
