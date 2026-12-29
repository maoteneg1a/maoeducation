import { useQuery } from '@tanstack/react-query'
import { getBoardAccess } from '@/features/course-boards/api/course-boards.api'
import { useDeceContext } from '@/features/dece/api/dece.api'
import { isModuleEnabled, REINFORCEMENT_CASE_MODULES } from '@/shared/lib/modules'
import { NavLink, useLocation } from 'react-router-dom'
import {
  Gamepad2, Home, Users, Settings, BookOpen, GraduationCap,
  ClipboardList, AlertTriangle, MessageSquare, Calendar,
  FileText, ChevronRight, X, UserPlus, ShieldCheck,
  ClipboardCheck, CalendarDays, Palette, Smile, Award, HeartHandshake, FolderOpen, NotebookPen, Puzzle,
  School, CreditCard,
  Megaphone,
  ScrollText,
  Inbox,
  LifeBuoy,
  MessageSquareQuote,
  Send,
} from 'lucide-react'
import { cn } from '@/shared/lib/utils'
import { usePermissions } from '@/shared/hooks/usePermissions'
import { useUIStore } from '@/store/ui.store'
import { useAuthStore } from '@/store/auth.store'
import { useEffect, useState } from 'react'
import { useGradingConfig } from '@/features/settings/hooks/useSettings'

export interface NavItem {
  label: string
  icon: React.ElementType
  path: string
  permission?: string
  anyPermissions?: string[]
  module?: string | readonly string[]
  hideForPersonal?: boolean
  showOnlyForPersonal?: boolean
  /** Visible solo para estos roles (además del permiso). */
  roles?: string[]
  children?: Array<{ label: string; path: string; module?: string; hideForPersonal?: boolean; showOnlyForPersonal?: boolean }>
}

export interface NavSection {
  id: string
  /** Sin label = sin encabezado ni separador (el bloque de Inicio). */
  label?: string
  icon?: React.ElementType
  items: NavItem[]
}

const labelCollator = new Intl.Collator('es', { sensitivity: 'base' })

/**
 * Navegación agrupada por flujo de trabajo. Las rutas, permisos y módulos se
 * mantienen independientes del grupo visual para poder reorganizar el menú sin
 * alterar el acceso. Si agregas un ítem con `module`, esa llave tiene que
 * existir en ALL_MODULES o el panel de superadmin no podrá activarla.
 */
export const NAV_SECTIONS: NavSection[] = [
  {
    id: 'inicio',
    items: [
      {
        label: 'Inicio',
        icon: Home,
        path: '/dashboard',
      },
    ],
  },
  {
    id: 'planificacion',
    label: 'Planificación',
    icon: NotebookPen,
    items: [
      {
        label: 'Planificaciones',
        icon: NotebookPen,
        path: '/planning',
        permission: 'planning:read',
        module: 'planning',
      },
      {
        label: 'Proyectos Interdisciplinarios',
        icon: Puzzle,
        path: '/interdisciplinary-projects',
        permission: 'planning:read',
        module: 'interdisciplinary_projects',
      },
      {
        label: 'Adaptaciones y planes anteriores',
        icon: HeartHandshake,
        path: '/refuerzo/planes-anteriores',
        permission: 'grades:write',
        module: 'reinforcement_plans',
      },
    ],
  },
  {
    id: 'academico',
    label: 'Aula y gestión académica',
    icon: GraduationCap,
    items: [
      {
        label: 'Auleka Community',
        icon: Users,
        path: '/aula/community',
        roles: ['teacher', 'admin', 'rector'],
      },
      {
        label: 'Auleka Play',
        icon: Gamepad2,
        path: '/aula/play',
        roles: ['teacher', 'admin', 'rector'],
      },
      {
        label: 'Deberes',
        icon: ClipboardCheck,
        path: '/tasks',
        module: 'tasks',
      },

      {
        label: 'Calificar',
        icon: GraduationCap,
        path: '/grades',
        permission: 'grades:write',
        module: 'grades',
      },
      {
        label: 'Reportes académicos',
        icon: FileText,
        path: '/reports',
        permission: 'reports:read',
        module: 'reports',
      },
      {
        label: 'Educa Ecuador',
        icon: Send,
        path: '/educa-ecuador',
        permission: 'reports:read',
        module: 'reports',
      },
      {
        label: 'Juntas de curso',
        icon: FileText,
        path: '/course-boards',
        permission: 'reports:read',
        module: 'reports',
        hideForPersonal: true,
      },
      {
        label: 'Recuperación',
        icon: BookOpen,
        path: '/pedagogic-recovery',
        permission: 'grades:write',
        module: 'pedagogic_recovery',
      },
      {
        label: 'Recomendaciones',
        icon: MessageSquareQuote,
        path: '/recomendaciones',
        permission: 'grades:write',
      },
      {
        label: 'Promoción',
        icon: Award,
        path: '/promotion',
        permission: 'grades:read',
        module: 'promotion',
      },
      {
        label: 'Asistencia',
        icon: ClipboardList,
        path: '/attendance',
        permission: 'attendance:write',
        module: 'attendance',
        children: [
          { label: 'Registro', path: '/attendance' },
          { label: 'Justificaciones', path: '/attendance/justifications' },
        ],
      },
      {
        label: 'Horario',
        icon: Calendar,
        path: '/schedules',
        module: 'schedules',
      },
      {
        label: 'Matrículas',
        icon: UserPlus,
        path: '/enrollment',
        permission: 'enrollment:read',
        module: 'enrollment',
        hideForPersonal: true,
      },
      {
        label: 'Estudiantes',
        icon: UserPlus,
        path: '/enrollment',
        permission: 'enrollment:read',
        module: 'enrollment',
        showOnlyForPersonal: true,
      },
      {
        label: 'Nóminas',
        icon: Users,
        path: '/rosters',
        permission: 'users:read',
        roles: ['admin', 'rector'],
      },

    ],
  },
  {
    id: 'seguimiento',
    label: 'Seguimiento y convivencia',
    icon: HeartHandshake,
    items: [
      {
        // Inspección y DECE revisan justificaciones (y solicitudes de las familias)
        // aunque no tomen asistencia; el docente las tiene dentro de Asistencia.
        label: 'Justificaciones',
        icon: ClipboardCheck,
        path: '/attendance/justifications',
        roles: ['inspector', 'dece'],
        module: 'attendance',
      },
      {
        label: 'Alertas tempranas',
        icon: AlertTriangle,
        path: '/academic-alerts',
        permission: 'early_alerts:read',
      },
      {
        label: 'Informes y anexos',
        icon: Inbox,
        path: '/informes',
        permission: 'formal_reports:read',
      },
      {
        label: 'Refuerzo pedagógico',
        icon: LifeBuoy,
        path: '/refuerzo/casos',
        permission: 'early_alerts:read',
        module: REINFORCEMENT_CASE_MODULES,
      },
      {
        label: 'Comportamiento',
        icon: Smile,
        path: '/behavior',
        permission: 'grades:write',
        module: 'behavior',
      },
      {
        label: 'Incidentes',
        icon: AlertTriangle,
        path: '/incidents',
        permission: 'incidents:read',
        module: 'incidents',
        children: [
          { label: 'Casos', path: '/incidents' },
          { label: 'Tipos de falta', path: '/incidents/types' },
        ],
      },
      {
        label: 'Rutas y protocolos DECE',
        icon: ShieldCheck,
        path: '/dece',
      },
      {
        label: 'Atención a Padres',
        icon: HeartHandshake,
        path: '/parent-meetings',
        permission: 'parent_meetings:read',
        module: 'parent_meetings',
      },
      {
        label: 'Carpeta del Estudiante',
        icon: FolderOpen,
        path: '/student-folder',
        permission: 'student_folder:read',
        module: 'student_folder',
      },
      {
        label: 'Ficha de anamnesis',
        icon: ClipboardCheck,
        path: '/settings/anamnesis',
        permission: 'anamnesis:manage',
        module: 'anamnesis',
      },
    ],
  },
  {
    id: 'comunicacion',
    label: 'Comunicación',
    icon: MessageSquare,
    items: [
      {
        label: 'Avisos',
        icon: Megaphone,
        path: '/announcements',
      },
      {
        label: 'Mensajes',
        icon: MessageSquare,
        path: '/messages',
        module: 'messages',
      },
      {
        label: 'Calendario',
        icon: CalendarDays,
        path: '/calendar',
        module: 'calendar',
      },
    ],
  },
  {
    id: 'administracion',
    label: 'Administración',
    icon: School,
    items: [
      {
        label: 'Configuración',
        icon: Settings,
        path: '/academic',
        permission: 'academic_config:manage',
        module: 'academic',
        children: [
          // Las cuentas personales administran sus clases en Mis grados y
          // materias; años y períodos siguen disponibles para personalización.
          { label: 'Niveles', path: '/academic/levels', hideForPersonal: true },
          { label: 'Materias', path: '/academic/subjects', hideForPersonal: true },
          { label: 'Años lectivos', path: '/academic/years' },
          { label: 'Paralelos', path: '/academic/parallels', hideForPersonal: true },
          { label: 'Asignaciones', path: '/academic/assignments', hideForPersonal: true },
          { label: 'Insumos por paralelo', path: '/academic/insumo-setup', hideForPersonal: true },
          { label: 'Configuración de calificación', path: '/settings/calificacion' },
          { label: 'Preparatoria', path: '/settings/preparatoria' },
          { label: 'Juntas de curso', path: '/settings/juntas-curso', hideForPersonal: true },
          { label: 'Marco normativo e informes', path: '/settings/normativa', hideForPersonal: true },
          { label: 'Formato de Planificación', path: '/settings/formato-planificacion', module: 'planning' },
          { label: 'Mis clases', path: '/settings/mis-grados', showOnlyForPersonal: true },
        ],
      },
      {
        label: 'Usuarios',
        icon: Users,
        path: '/users',
        permission: 'users:read',
        module: 'users',
      },
      {
        label: 'Roles y Permisos',
        icon: ShieldCheck,
        path: '/roles',
        permission: 'users:manage',
        module: 'roles',
      },
      {
        label: 'Configurar DECE',
        icon: ShieldCheck,
        path: '/settings/dece',
        permission: 'institution_config:manage',
      },
      {
        label: 'Personalización',
        icon: Palette,
        path: '/settings/branding',
        permission: 'institution_config:manage',
        module: 'branding',
      },
      {
        label: 'Auditoría',
        icon: ScrollText,
        path: '/settings/auditoria',
        permission: 'institution_config:manage',
      },
      {
        // Sin `module` a propósito: si se pudiera desactivar, una institución
        // bloqueada por falta de pago se quedaría sin forma de pagar.
        label: 'Suscripción',
        icon: CreditCard,
        path: '/subscription',
        permission: 'institution_config:manage',
      },
    ],
  },
]

/**
 * Secciones de navegación visibles para el usuario actual: aplica permisos,
 * módulos habilitados de la institución, visibilidad DECE y los filtros de
 * cuentas personales. Lo comparten el Sidebar y la paleta de comandos.
 */
export function useVisibleNavSections(): NavSection[] {
  const { hasPermission, hasAnyRole } = usePermissions()
  const institution = useAuthStore((s) => s.user?.institution ?? null)
  const gradingConfig = useGradingConfig()

  const userId = useAuthStore((s) => s.user?.id)
  const boardAccess = useQuery({ queryKey: ['course-boards', 'access', institution?.id, userId], queryFn: getBoardAccess, enabled: !!userId && hasPermission('reports:read'), staleTime: 60_000 })
  const deceContext = useDeceContext()
  const enabledModules = institution?.modules ?? null
  const isPersonalAccount = institution?.accountType === 'personal'
  const isStudentOrGuardian = hasAnyRole('student', 'guardian')
  const personalEssentialModules = new Set(['tasks', 'schedules', 'calendar'])
  const moduleIsVisible = (required: string | readonly string[] | undefined) => {
    if (!required) return true
    const requiredModules = typeof required === 'string' ? [required] : required
    if (isPersonalAccount && requiredModules.some((module) => personalEssentialModules.has(module))) return true
    return isModuleEnabled(enabledModules, required)
  }

  const isVisible = (item: NavItem) =>
    (!isPersonalAccount || !item.hideForPersonal) &&
    (isPersonalAccount || !item.showOnlyForPersonal) &&
    (item.path !== '/course-boards' || boardAccess.data?.canAccess === true) &&
    (item.path !== '/dece' || deceContext.data?.visible === true) &&
    (item.path !== '/educa-ecuador' || gradingConfig.data?.educaRequiresRenewal || gradingConfig.data?.educarEcuadorExportEnabled === true) &&
    (!item.permission || hasPermission(item.permission)) &&
    (!item.anyPermissions || item.anyPermissions.some(hasPermission)) &&
    (!item.roles || hasAnyRole(...item.roles)) &&
    moduleIsVisible(item.module)

  if (isStudentOrGuardian) {
    const familyItems: NavItem[] = [
      { label: 'Inicio', icon: Home, path: '/dashboard' },
      { label: 'Calificaciones', icon: GraduationCap, path: '/grades/consulta', permission: 'grades:read', module: 'grades' },
      { label: 'Asistencia', icon: ClipboardList, path: '/attendance', module: 'attendance' },
      { label: 'Deberes', icon: ClipboardCheck, path: '/tasks', module: 'tasks' },
      { label: 'Mensajes', icon: MessageSquare, path: '/messages', module: 'messages' },
      { label: 'Avisos', icon: Megaphone, path: '/announcements' },
    ]
    return [{ id: 'familia', items: familyItems.filter(isVisible) }]
  }

  // Una sección sin ítems visibles desaparece con su encabezado — así una cuenta
  // personal sin módulos institucionales no muestra un título vacío. Los hijos
  // de estructura académica se filtran para cuentas personales: las clases
  // se configuran en Mis grados y materias; años y períodos siguen visibles.
  return NAV_SECTIONS
    .map((section) => ({
      ...section,
      items: section.items
        .filter(isVisible)
        .map((item) => ({
          ...item,
          children: item.children?.filter(
            (c) =>
              (!isPersonalAccount || !c.hideForPersonal)
              && (isPersonalAccount || !c.showOnlyForPersonal)
              && moduleIsVisible(c.module),
          ).sort((a, b) => labelCollator.compare(a.label, b.label)),
        }))
        .sort((a, b) => labelCollator.compare(a.label, b.label)),
    }))
    .filter((section) => section.items.length > 0)
    .sort((a, b) => {
      if (!a.label) return -1
      if (!b.label) return 1
      return labelCollator.compare(a.label, b.label)
    })
}

interface SidebarProps {
  mobileOpen: boolean
  onMobileClose: () => void
}

export function Sidebar({ mobileOpen, onMobileClose }: SidebarProps) {
  const collapsed  = useUIStore((s) => s.sidebarCollapsed)
  const location   = useLocation()
  const [expanded, setExpanded] = useState<string | null>(null)
  const [expandedSections, setExpandedSections] = useState<Set<string>>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('auleka.sidebar.sections') ?? '[]')
      const savedSections = Array.isArray(saved) ? saved : []
      const lastSaved = savedSections[savedSections.length - 1]
      const lastOpen = ['institucional', 'docencia'].includes(lastSaved) ? 'academico' : lastSaved
      return new Set<string>(lastOpen ? [lastOpen] : ['academico'])
    } catch {
      return new Set(['academico'])
    }
  })
  const visibleSections = useVisibleNavSections()

  const matchesRoute = (path: string) =>
    location.pathname === path || location.pathname.startsWith(`${path}/`)

  const isItemActive = (item: NavItem) =>
    matchesRoute(item.path) || Boolean(item.children?.some((child) => matchesRoute(child.path)))

  useEffect(() => {
    const activeSection = visibleSections.find((section) =>
      section.items.some(isItemActive),
    )
    if (activeSection?.label) {
      setExpandedSections((current) => {
        if (current.size === 1 && current.has(activeSection.id)) return current
        const next = new Set([activeSection.id])
        localStorage.setItem('auleka.sidebar.sections', JSON.stringify([...next]))
        return next
      })
    }

    const activeParent = visibleSections
      .flatMap((section) => section.items)
      .find((item) => item.children?.some((child) => matchesRoute(child.path)))
    if (activeParent) setExpanded(activeParent.path)
  }, [location.pathname])

  const toggleSection = (sectionId: string) => {
    setExpandedSections((current) => {
      const next = current.has(sectionId) ? new Set<string>() : new Set([sectionId])
      localStorage.setItem('auleka.sidebar.sections', JSON.stringify([...next]))
      return next
    })
  }

  const renderItem = (item: NavItem) => {
    const isActive = isItemActive(item)
    const isExpanded = expanded === item.path

    if (item.children && !collapsed) {
      return (
        <div key={item.path}>
          <button
            onClick={() => setExpanded(isExpanded ? null : item.path)}
            aria-expanded={isExpanded}
            className={cn(
              'w-full flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar',
              isActive
                ? 'bg-sidebar-accent text-sidebar-foreground font-medium'
                : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
            )}
          >
            <item.icon className="h-4 w-4 shrink-0" />
            <span className="flex-1 text-left">{item.label}</span>
            <ChevronRight
              className={cn('h-3.5 w-3.5 transition-transform', isExpanded && 'rotate-90')}
            />
          </button>
          {isExpanded && (
            <div className="ml-5 mt-1 space-y-0.5 border-l border-sidebar-foreground/25 py-0.5 pl-3">
              {item.children.map((child) => (
                <NavLink
                  key={child.path}
                  to={child.path}
                  onClick={onMobileClose}
                  className={({ isActive }) =>
                    cn(
                      'relative block rounded-md px-3 py-1.5 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar before:absolute before:-left-[15px] before:top-1/2 before:h-1.5 before:w-1.5 before:-translate-y-1/2 before:rounded-full before:bg-sidebar-foreground/35',
                      isActive
                        ? 'bg-sidebar-accent text-sidebar-foreground font-medium before:bg-primary before:ring-2 before:ring-primary/25'
                        : 'text-sidebar-foreground/60 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
                    )
                  }
                >
                  {child.label}
                </NavLink>
              ))}
            </div>
          )}
        </div>
      )
    }

    return (
      <NavLink
        key={item.path}
        to={item.path}
        onClick={onMobileClose}
        title={collapsed ? item.label : undefined}
        aria-label={collapsed ? item.label : undefined}
        className={({ isActive }) =>
          cn(
            'flex items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar',
            collapsed && 'justify-center px-0',
            isActive
              ? 'bg-sidebar-accent text-sidebar-foreground font-medium'
              : 'text-sidebar-foreground/70 hover:bg-sidebar-accent/50 hover:text-sidebar-foreground',
          )
        }
      >
        <item.icon className="h-4 w-4 shrink-0" />
        {!collapsed && <span>{item.label}</span>}
      </NavLink>
    )
  }

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Logo */}
      <div className={cn(
        'flex items-center h-14 px-3 border-b border-sidebar-border shrink-0',
        collapsed ? 'justify-center' : 'gap-2.5',
      )}>
        <img src="/isotipo.svg" alt="Auleka" className="h-8 w-8 shrink-0" />
        {!collapsed && (
          <div className="flex flex-col min-w-0">
            <span className="text-2xl font-semibold tracking-tight text-sidebar-foreground leading-none">
              auleka
            </span>
            <span className="mt-1 text-[10px] text-sidebar-foreground/60">Plataforma educativa</span>
          </div>
        )}
      </div>

      {/* Nav items, agrupados por sección */}
      <nav className="flex-1 px-2 py-3 overflow-y-auto">
        {visibleSections.map((section, index) => {
          const sectionIsOpen = expandedSections.has(section.id)
          const sectionIsActive = section.items.some(isItemActive)
          return (
          <div
            key={section.id}
            className={cn(
              section.label && 'mt-2 rounded-lg border border-transparent transition-colors',
              section.label && sectionIsOpen && 'border-sidebar-border bg-sidebar-accent/20',
              section.label && sectionIsActive && 'border-primary/35 bg-sidebar-accent/40',
            )}
          >
            {/* Encabezado: etiqueta + regla horizontal. Colapsado no cabe texto,
                así que la separación es solo un guion centrado. */}
            {section.label && !collapsed && (
              <button
                type="button"
                onClick={() => toggleSection(section.id)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-sidebar-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-1 focus-visible:ring-offset-sidebar',
                  sectionIsActive && 'text-primary',
                )}
                aria-expanded={sectionIsOpen}
              >
                {section.icon && (
                  <section.icon
                    className={cn(
                      'h-3.5 w-3.5 shrink-0',
                      sectionIsActive ? 'text-primary' : 'text-sidebar-foreground/55',
                    )}
                  />
                )}
                <span
                  className={cn(
                    'text-[10px] font-semibold uppercase tracking-wider leading-none',
                    sectionIsActive ? 'text-primary' : 'text-sidebar-foreground/60',
                  )}
                >
                  {section.label}
                </span>
                <span className="h-px flex-1 bg-sidebar-border" />
                <ChevronRight
                  className={cn(
                    'h-3.5 w-3.5 shrink-0 text-sidebar-foreground/60 transition-transform',
                    sectionIsOpen && 'rotate-90',
                  )}
                />
              </button>
            )}
            {section.label && collapsed && index > 0 && (
              <div className="my-2 mx-auto h-px w-6 bg-sidebar-border" />
            )}

            {(!section.label || collapsed || sectionIsOpen) && (
              <div className={cn('space-y-0.5', section.label && !collapsed && 'mx-2 mb-2 ml-3 border-l border-sidebar-foreground/20 pl-3')}>
                {section.items.map(renderItem)}
              </div>
            )}
          </div>
          )
        })}
      </nav>
    </div>
  )

  return (
    <>
      {/* Desktop sidebar */}
      <aside
        aria-label="Navegación principal"
        className={cn(
          'hidden md:flex flex-col bg-sidebar border-r border-sidebar-border transition-all duration-200 shrink-0',
          collapsed ? 'w-14' : 'w-60',
        )}
      >
        {sidebarContent}
      </aside>

      {/* Mobile overlay drawer */}
      {mobileOpen && (
        <div className="md:hidden fixed inset-0 z-50 flex">
          <div className="absolute inset-0 bg-black/50" onClick={onMobileClose} aria-hidden="true" />
          <aside aria-label="Navegación principal" className="relative z-10 flex flex-col w-72 bg-sidebar h-full shadow-xl">
            <button
              onClick={onMobileClose}
              aria-label="Cerrar menú"
              className="absolute top-3.5 right-3 rounded-md text-sidebar-foreground/60 hover:text-sidebar-foreground p-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}
    </>
  )
}
