import { Link, Navigate, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { authApi } from '@/features/auth/api/auth.api'
import { SubscriptionBanner } from '@/features/subscription/components/SubscriptionBanner'
import { ImpersonationBanner } from '@/shared/components/layout/ImpersonationBanner'
import { useAuthStore } from '@/store/auth.store'
import { detachNativePush } from '@/features/mobile/NativePushSetup'
import { detachPushSubscription } from '@/shared/lib/push-subscription'
import { Classroom } from './Classroom'

const links = [
  ['/dashboard', 'Mis cursos'],
  ['/reports', 'Reportes académicos'],
  ['/aula/play', 'Play'],
  ['/subscription', 'Suscripción'],
]

export default function SimpleLayout() {
  const { pathname } = useLocation()
  const navigate = useNavigate()
  const clear = useAuthStore((s) => s.clearAuth)
  async function logout() {
    await Promise.allSettled([detachNativePush(), detachPushSubscription()])
    try {
      await authApi.logout()
    } catch {
      /* Cerrar también sin conexión. */
    }
    clear()
    navigate('/personal/login', { replace: true })
  }
  if (pathname !== '/aula/community' && !links.some(([path]) => path === pathname))
    return <Navigate to="/dashboard" replace />
  return (
    <div className="min-h-screen bg-slate-50 text-slate-950">
      <ImpersonationBanner />
      <header className="border-b bg-white print:hidden">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-4">
          <Link className="flex items-center gap-2 font-bold" to="/dashboard">
            <img src="/isotipo.svg" width="30" alt="Auleka" />
            Aula simple
          </Link>
          <nav className="order-last flex flex-wrap w-full gap-1 text-sm font-semibold sm:order-none sm:w-auto">
            {links.map(([path, label]) => (
              <Link
                key={path}
                to={path}
                aria-current={pathname === path ? 'page' : undefined}
                className="rounded-lg px-3 py-2 hover:bg-slate-100 aria-[current=page]:bg-blue-50 aria-[current=page]:text-blue-700"
              >
                {label}
              </Link>
            ))}
          </nav>
          <button className="text-sm text-slate-600" onClick={logout}>
            Salir
          </button>
        </div>
      </header>
      <div className="print:hidden">
        <SubscriptionBanner />
      </div>
      <main className="mx-auto max-w-5xl px-4 pb-24 pt-7">
        {['/dashboard', '/reports'].includes(pathname) ? (
          <Classroom report={pathname === '/reports'} />
        ) : (
          <Outlet />
        )}
      </main>
    </div>
  )
}
