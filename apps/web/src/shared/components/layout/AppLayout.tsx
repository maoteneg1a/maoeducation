import { lazy, Suspense } from 'react'
import { useAuthStore } from '@/store/auth.store'
import { Outlet } from 'react-router-dom'
import { useState } from 'react'
import { Sidebar } from './Sidebar'
import { Topbar } from './Topbar'
import { SubscriptionBanner } from '@/features/subscription/components/SubscriptionBanner'
import { ImpersonationBanner } from './ImpersonationBanner'
import { PlatformAnnouncementBanner } from './PlatformAnnouncementBanner'
import { CommandPalette } from './CommandPalette'

const SimpleLayout = lazy(() => import('@/features/simple/SimpleLayout'))

export function AppLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const simple = useAuthStore(s => s.user?.institution?.simpleCountry)
  if (simple) return <Suspense fallback={<p className="p-6">Cargando aula…</p>}><SimpleLayout /></Suspense>

  return (
    <div className="flex min-h-[calc(100dvh-var(--auleka-top-inset,0px)-var(--auleka-bottom-inset,0px))] bg-background overflow-hidden">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[100] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2"
      >
        Saltar al contenido
      </a>
      <Sidebar
        mobileOpen={mobileOpen}
        onMobileClose={() => setMobileOpen(false)}
      />

      <div className="flex flex-col flex-1 min-w-0">
        <ImpersonationBanner />
        <Topbar onMobileMenuClick={() => setMobileOpen((v) => !v)} />

        <PlatformAnnouncementBanner />
        <SubscriptionBanner />

        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto px-4 py-4 focus:outline-none md:px-6 md:py-6">
          <Outlet />
        </main>
      </div>

      <CommandPalette />
    </div>
  )
}
