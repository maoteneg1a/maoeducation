import { useQuery } from '@tanstack/react-query'
import { apiGet, apiPost, apiPut } from '@/shared/lib/api-client'
import { useAuthStore } from '@/store/auth.store'
import type { Bank } from './content'

type Quota = { month: string; count: number; limit: number } | null
export type Resource = { quota?: Quota; id: string; content: Bank; revision: number; publishedAt: string | null }
export type Profile = { publicId: string | null; displayName: string; subject: string; bio: string }
export type Library = Profile & { quota?: Quota; visible: boolean; sound: boolean; banks: Resource[] }
export function useLibrary() {
  const user = useAuthStore((s) => s.user)
  return useQuery({
    queryKey: ['community', user?.institutionId, user?.id],
    queryFn: () => apiGet<Library>('community/me'),
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
    retry: false,
  })
}
export function saveResource(content: Bank, existing?: Resource) {
  return existing
    ? apiPut<Resource>('community/banks/' + existing.id, { content, revision: existing.revision })
    : apiPost<Resource>('community/banks', content)
}
