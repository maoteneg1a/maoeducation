import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { useSubscriptionStatus } from '@/features/subscription/hooks/useSubscription'
import { useAuthStore } from '@/store/auth.store'

export function PersonalSubscriptionGuard({ children }: { children: React.ReactNode }) {
  const isPersonal = useAuthStore((s) => s.user?.institution?.accountType === 'personal')
  const subscription = useSubscriptionStatus()

  if (!isPersonal) return <>{children}</>
  if (subscription.isLoading) return <PageLoader />

  // El servidor bloquea únicamente escrituras al vencer. La navegación queda
  // disponible para consultar y exportar los datos del docente.
  return <>{children}</>
}
