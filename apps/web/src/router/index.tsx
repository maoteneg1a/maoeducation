import { createBrowserRouter, Navigate } from 'react-router-dom'
import { AppLayout } from '@/shared/components/layout/AppLayout'
import { PrivateRoute } from './PrivateRoute'
import { PermissionGuard } from './PermissionGuard'
import { PersonalStructureGuard } from './PersonalStructureGuard'
import { LoginPage } from '@/features/auth/pages/LoginPage'
import { PersonalRegisterPage } from '@/features/personal/pages/PersonalRegisterPage'
import { PersonalLoginPage } from '@/features/personal/pages/PersonalLoginPage'
import PersonalCheckEmailPage from '@/features/personal/pages/PersonalCheckEmailPage'
import PersonalVerifyEmailPage from '@/features/personal/pages/PersonalVerifyEmailPage'
import { DashboardPage } from '@/features/dashboard/pages/DashboardPage'
import { PlatformPrivateRoute } from './PlatformPrivateRoute'
import { PlatformLayout } from '@/shared/components/layout/PlatformLayout'
import { PlatformLoginPage } from '@/features/platform/pages/PlatformLoginPage'
import { RouteErrorBoundary } from '@/shared/components/feedback/RouteErrorBoundary'
import { PersonalSubscriptionGuard } from './PersonalSubscriptionGuard'
import { ModuleGuard } from './ModuleGuard'
import { REINFORCEMENT_CASE_MODULES } from '@/shared/lib/modules'

export const router = createBrowserRouter([
  { path: '/community/:id', lazy: () => import('@/features/play/CommunityPage').then(m => ({ Component: m.PublicProfile })), errorElement: <RouteErrorBoundary /> },
  { path: '/play/:screen?', lazy: () => import('@/features/play/PlayPage').then(m => ({ Component: m.PlayPage })), errorElement: <RouteErrorBoundary /> },
  { path: '/juegos/parame-la-mano/:code?', lazy: () => import('@/features/stop-game/StopGamePage').then(m => ({ Component: m.StopGamePage })), errorElement: <RouteErrorBoundary /> },
  {
    path: '/login',
    element: <LoginPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/personal/register',
    element: <PersonalRegisterPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/personal/login',
    element: <PersonalLoginPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/personal/check-email',
    element: <PersonalCheckEmailPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/personal/verify-email',
    element: <PersonalVerifyEmailPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/',
    element: (
      <PrivateRoute>
        <PersonalSubscriptionGuard>
          <AppLayout />
        </PersonalSubscriptionGuard>
      </PrivateRoute>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: 'dece', lazy: () => import('@/features/dece/pages/DecePage').then((m) => ({ Component: m.DecePage })) },
      { path: 'dece/cases/:id', lazy: () => import('@/features/dece/pages/DeceCasePage').then((m) => ({ Component: m.DeceCasePage })) },
      { path: 'settings/dece', element: <PermissionGuard permission="institution_config:manage" />, children: [{ index: true, lazy: () => import('@/features/dece/pages/DeceSettingsPage').then((m) => ({ Component: m.DeceSettingsPage })) }] },
      {
        index: true,
        element: <Navigate to="/dashboard" replace />,
      },
      {
        path: 'dashboard',
        element: <DashboardPage />,
      },
      { path: 'aula/community', lazy: () => import('@/features/play/CommunityPage').then(m => ({ Component: m.CommunityPage })) },
      { path: 'aula/play', lazy: () => import('@/features/play/PlayPage').then(m => ({ Component: m.ClassPlayPage })) },
      // ---- Users ----
      {
        path: 'rosters',
        element: <PermissionGuard permission="users:read" />,
        children: [{
          index: true,
          lazy: () => import('@/features/rosters/pages/RostersPage').then((m) => ({ Component: m.RostersPage })),
        }],
      },
      {
        path: 'users',
        element: <PermissionGuard permission="users:read" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/users/pages/UsersPage').then((m) => ({
                Component: m.UsersPage,
              })),
          },
        ],
      },
      // ---- Roles ----
      {
        path: 'roles',
        element: <PermissionGuard permission="users:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/users/pages/RolesPage').then((m) => ({
                Component: m.RolesPage,
              })),
          },
        ],
      },
      // ---- Academic Config ----
      // Estructura académica (niveles, materias, paralelos, asignaciones,
      // insumos): para cuentas personales de profesor nace de bootstrapInstitution
      // al registrarse — PersonalStructureGuard bloquea el acceso directo a estas
      // pantallas de administración (usan "Mis grados y materias" en su lugar).
      // No afecta a instituciones normales (accountType !== 'personal').
      {
        path: 'academic',
        element: <PermissionGuard permission="academic_config:manage" />,
        children: [
          // Años y períodos personalizables también para cuentas personales.
          {
            path: 'years',
            lazy: () =>
              import('@/features/academic/pages/AcademicYearsPage').then((m) => ({
                Component: m.AcademicYearsPage,
              })),
          },
          {
            element: <PersonalStructureGuard />,
            children: [
              {
                index: true,
                lazy: () =>
                  import('@/features/academic/pages/AcademicPage').then((m) => ({
                    Component: m.AcademicPage,
                  })),
              },
              {
                path: 'levels',
                lazy: () =>
                  import('@/features/academic/pages/LevelsPage').then((m) => ({
                    Component: m.LevelsPage,
                  })),
              },
              {
                path: 'subjects',
                lazy: () =>
                  import('@/features/academic/pages/SubjectsPage').then((m) => ({
                    Component: m.SubjectsPage,
                  })),
              },
              {
                path: 'parallels',
                lazy: () =>
                  import('@/features/academic/pages/ParallelsPage').then((m) => ({
                    Component: m.ParallelsPage,
                  })),
              },
              {
                path: 'assignments',
                lazy: () =>
                  import('@/features/academic/pages/CourseAssignmentsPage').then((m) => ({
                    Component: m.CourseAssignmentsPage,
                  })),
              },
              {
                path: 'insumo-setup',
                lazy: () =>
                  import('@/features/academic/pages/ParallelInsumoSetupPage').then((m) => ({
                    Component: m.ParallelInsumoSetupPage,
                  })),
              },
            ],
          },
        ],
      },
      // ---- Activities ----
      {
        path: 'activities',
        element: <PermissionGuard permission="activities:write" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/activities/pages/ActivitiesPage').then((m) => ({
                Component: m.ActivitiesPage,
              })),
          },
        ],
      },
      // ---- Grades ----
      {
        path: 'grades',
        element: <PermissionGuard permission="grades:write" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/grades/pages/GradeEntryPage').then((m) => ({
                Component: m.GradeEntryPage,
              })),
          },
        ],
      },
      {
        path: 'grades/consulta',
        element: <PermissionGuard permission="grades:read" />,
        children: [{
          index: true,
          lazy: () =>
            import('@/features/grades/pages/GradeEntryPage').then((m) => ({
              Component: m.GradeConsultationPage,
            })),
        }],
      },
      // ---- Behavior (comportamiento) ----
      {
        path: 'academic-alerts',
        element: <PermissionGuard permission="early_alerts:read" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/early-alerts/pages/EarlyAlertsPage').then((m) => ({
                Component: m.EarlyAlertsPage,
              })),
          },
        ],
      },
      // ---- Informes formales entre instancias (Acuerdo 2026-00082-A) ----
      {
        path: 'informes',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/formal-reports/pages/ReportsHubPage').then((m) => ({
                Component: m.ReportsHubPage,
              })),
          },
          {
            path: ':id',
            element: <PermissionGuard permission="formal_reports:read" />,
            children: [{
              index: true,
              lazy: () => import('@/features/formal-reports/pages/ReportDetailPage').then((m) => ({
                Component: m.ReportDetailPage,
              })),
            }],
          },
        ],
      },
      // ---- Consulta de casos de refuerzo (sesiones, asistencia, archivos) ----
      {
        path: 'refuerzo/casos',
        element: <ModuleGuard module={REINFORCEMENT_CASE_MODULES}><PermissionGuard permission="early_alerts:read" /></ModuleGuard>,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/reinforcement-desk/pages/ReinforcementCasesPage').then((m) => ({
                Component: m.ReinforcementCasesPage,
              })),
          },
          {
            path: ':id',
            lazy: () =>
              import('@/features/reinforcement-desk/pages/ReinforcementCaseDetailPage').then((m) => ({
                Component: m.ReinforcementCaseDetailPage,
              })),
          },
        ],
      },
      // ---- Recomendaciones del informe de aprendizajes (art. 39) ----
      {
        path: 'recomendaciones',
        element: <PermissionGuard permission="grades:write" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/bulletin-recommendations/pages/RecommendationsPage').then((m) => ({
                Component: m.RecommendationsPage,
              })),
          },
        ],
      },
      {
        path: 'behavior',
        element: <PermissionGuard permission="grades:write" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/behavior/pages/BehaviorEntryPage').then((m) => ({
                Component: m.BehaviorEntryPage,
              })),
          },
        ],
      },
      // ---- Pedagogic Recovery (recuperación pedagógica) ----
      {
        path: 'pedagogic-recovery',
        element: <PermissionGuard permission="grades:write" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/pedagogic-recovery/pages/PedagogicRecoveryPage').then((m) => ({
                Component: m.PedagogicRecoveryPage,
              })),
          },
        ],
      },
      { path: 'reinforcement-plans', element: <Navigate to="/refuerzo/casos" replace /> },
      // ---- Reinforcement Plans (refuerzo y adaptaciones NEE) ----
      {
        path: 'refuerzo/planes-anteriores',
        element: <ModuleGuard module="reinforcement_plans"><PermissionGuard permission="grades:write" /></ModuleGuard>,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/pedagogic-recovery/pages/ReinforcementPlansPage').then((m) => ({
                Component: m.ReinforcementPlansPage,
              })),
          },
        ],
      },
      // ---- Interdisciplinary Projects ----
      {
        path: 'interdisciplinary-projects',
        element: <ModuleGuard module="interdisciplinary_projects"><PermissionGuard permission="planning:read" /></ModuleGuard>,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/interdisciplinary-projects/pages/InterdisciplinaryProjectsPage').then((m) => ({
                Component: m.InterdisciplinaryProjectsPage,
              })),
          },
          {
            path: ':id',
            lazy: () =>
              import('@/features/interdisciplinary-projects/pages/InterdisciplinaryProjectDetailPage').then((m) => ({
                Component: m.InterdisciplinaryProjectDetailPage,
              })),
          },
        ],
      },
      // ---- Promotion (promoción y recuperaciones) ----
      {
        path: 'promotion',
        element: <PermissionGuard permission="grades:read" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/promotion/pages/PromotionPage').then((m) => ({
                Component: m.PromotionPage,
              })),
          },
        ],
      },
      // ---- Planning (PCA / Planificación Microcurricular) ----
      {
        path: 'planning',
        element: <ModuleGuard module="planning"><PermissionGuard permission="planning:read" /></ModuleGuard>,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/planning/pages/PlanningListPage').then((m) => ({
                Component: m.PlanningListPage,
              })),
          },
          {
            path: 'situations/:id',
            lazy: () =>
              import('@/features/planning/pages/PlanningSituationPage').then((m) => ({
                Component: m.PlanningSituationPage,
              })),
          },
          {
            path: 'multigrade/:groupId',
            lazy: () =>
              import('@/features/planning/pages/MultigradeGroupPage').then((m) => ({
                Component: m.MultigradeGroupPage,
              })),
          },
          {
            path: ':id',
            lazy: () =>
              import('@/features/planning/pages/PlanningDetailPage').then((m) => ({
                Component: m.PlanningDetailPage,
              })),
          },
        ],
      },
      // ---- Enrollment ----
      {
        path: 'enrollment',
        element: <PermissionGuard permission="enrollment:read" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/enrollment/pages/EnrollmentPage').then((m) => ({
                Component: m.EnrollmentPage,
              })),
          },
        ],
      },
      // ---- Attendance ----
      {
        path: 'attendance',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/attendance/pages/AttendancePage').then((m) => ({
                Component: m.AttendancePage,
              })),
          },
        ],
      },
      {
        path: 'attendance/justifications',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/attendance/pages/JustificationsPage').then((m) => ({
                Component: m.JustificationsPage,
              })),
          },
        ],
      },
      // ---- Boletines y reportes académicos ----
      {
        path: 'reports',
        element: <PermissionGuard permission="reports:read" />,
        children: [{
          index: true,
          lazy: () => import('@/features/reports/pages/ReportsPage').then((m) => ({
            Component: m.ReportsPage,
          })),
        }],
      },
      {
        path: 'educa-ecuador',
        element: <PermissionGuard permission="reports:read" />,
        children: [{
          index: true,
          lazy: () => import('@/features/educar-ecuador/pages/EducarEcuadorPage').then((m) => ({
            Component: m.EducarEcuadorPage,
          })),
        }],
      },
      {
        path: 'course-boards',
        element: <PermissionGuard permission="reports:read" />,
        children: [
          { index: true, lazy: () => import('@/features/course-boards/pages/CourseBoardsPage').then((m) => ({ Component: m.CourseBoardsPage })) },
          { path: ':id', lazy: () => import('@/features/course-boards/pages/CourseBoardsPage').then((m) => ({ Component: m.CourseBoardDetailPage })) },
        ],
      },
      // ---- Incidents ----
      {
        path: 'incidents',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/incidents/pages/IncidentsPage').then((m) => ({
                Component: m.IncidentsPage,
              })),
          },
          {
            path: 'types',
            element: <PermissionGuard permission="incident_types:manage" />,
            children: [
              {
                index: true,
                lazy: () =>
                  import('@/features/incidents/pages/IncidentTypesPage').then((m) => ({
                    Component: m.IncidentTypesPage,
                  })),
              },
            ],
          },
          {
            path: ':id',
            lazy: () =>
              import('@/features/incidents/pages/IncidentDetailPage').then((m) => ({
                Component: m.IncidentDetailPage,
              })),
          },
        ],
      },
      // ---- Parent meetings (atención a padres) ----
      {
        path: 'parent-meetings',
        element: <PermissionGuard permission="parent_meetings:read" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/parent-meetings/pages/ParentMeetingsPage').then((m) => ({
                Component: m.ParentMeetingsPage,
              })),
          },
          {
            path: ':id',
            lazy: () =>
              import('@/features/parent-meetings/pages/ParentMeetingDetailPage').then((m) => ({
                Component: m.ParentMeetingDetailPage,
              })),
          },
        ],
      },
      // ---- Carpeta del estudiante ----
      {
        path: 'student-folder',
        element: <PermissionGuard permission="student_folder:read" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/student-folder/pages/StudentFolderListPage').then((m) => ({
                Component: m.StudentFolderListPage,
              })),
          },
          {
            path: ':id',
            lazy: () =>
              import('@/features/student-folder/pages/StudentFolderPage').then((m) => ({
                Component: m.StudentFolderPage,
              })),
          },
        ],
      },
      // ---- Schedules ----
      {
        path: 'schedules',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/schedules/pages/SchedulePage').then((m) => ({
                Component: m.SchedulePage,
              })),
          },
        ],
      },
      // ---- Messaging ----
      {
        path: 'announcements',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/announcements/pages/AnnouncementsPage').then((m) => ({
                Component: m.AnnouncementsPage,
              })),
          },
        ],
      },
      {
        path: 'messages',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/messaging/pages/MessagingPage').then((m) => ({
                Component: m.MessagingPage,
              })),
          },
        ],
      },
      // ---- Tasks ----
      {
        path: 'tasks',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/tasks/pages/TasksPage').then((m) => ({
                Component: m.TasksPage,
              })),
          },
        ],
      },
      // ---- Calendar ----
      {
        path: 'calendar',
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/calendar/pages/CalendarPage').then((m) => ({
                Component: m.CalendarPage,
              })),
          },
        ],
      },
      // ---- Settings / Branding ----
      {
        path: 'settings/branding',
        element: <PermissionGuard permission="institution_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/settings/pages/BrandingPage').then((m) => ({
                Component: m.BrandingPage,
              })),
          },
        ],
      },
      {
        path: 'settings/auditoria',
        element: <PermissionGuard permission="institution_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/settings/pages/AuditLogPage').then((m) => ({
                Component: m.AuditLogPage,
              })),
          },
        ],
      },
      // ---- Suscripción ----
      // Va por permiso, NO por módulo: un módulo desactivable dejaría a una
      // institución bloqueada por falta de pago sin forma de pagar.
      {
        path: 'subscription',
        element: <PermissionGuard permission="institution_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/subscription/pages/SubscriptionPage').then((m) => ({
                Component: m.SubscriptionPage,
              })),
          },
        ],
      },
      // ---- Settings / Grading config ----
      {
        path: 'settings/calificacion',
        element: <PermissionGuard permission="academic_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/settings/pages/GradingConfigPage').then((m) => ({
                Component: m.GradingConfigPage,
              })),
          },
        ],
      },
      {
        path: 'settings/preparatoria',
        element: <PermissionGuard permission="academic_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/settings/pages/PreparatorySettingsPage').then((m) => ({
                Component: m.PreparatorySettingsPage,
              })),
          },
        ],
      },
      // ---- Settings / Juntas de curso ----
      {
        path: 'settings/juntas-curso',
        element: <PermissionGuard permission="academic_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/course-boards/pages/CourseBoardSettingsPage').then((m) => ({
                Component: m.CourseBoardSettingsPage,
              })),
          },
        ],
      },
      // ---- Settings / Marco normativo, reglas e informes (multi-escuela) ----
      {
        path: 'settings/normativa',
        element: <PermissionGuard permission="academic_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/normative/pages/NormativeSettingsPage').then((m) => ({
                Component: m.NormativeSettingsPage,
              })),
          },
        ],
      },
      // ---- Settings / Microcurricular document template ----
      {
        path: 'settings/formato-planificacion',
        element: <ModuleGuard module="planning"><PermissionGuard permission="academic_config:manage" /></ModuleGuard>,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/settings/pages/MicrocurricularTemplatePage').then((m) => ({
                Component: m.MicrocurricularTemplatePage,
              })),
          },
        ],
      },
      // ---- Settings / Mis grados y materias (solo cuentas personales) ----
      // Único punto de edición de grado+materia para cuentas personales —
      // PersonalStructureGuard sigue bloqueando las pantallas normales de
      // estructura académica (niveles/materias/paralelos/asignaciones), esta
      // es la vía dedicada para cuentas personales en su lugar.
      {
        path: 'settings/mis-grados',
        element: <PermissionGuard permission="academic_config:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/settings/pages/PersonalClassesPage').then((m) => ({
                Component: m.PersonalClassesPage,
              })),
          },
        ],
      },
      // ---- Settings / Anamnesis template ----
      {
        path: 'settings/anamnesis',
        element: <PermissionGuard permission="anamnesis:manage" />,
        children: [
          {
            index: true,
            lazy: () =>
              import('@/features/students/pages/AnamnesisTemplatePage').then((m) => ({
                Component: m.AnamnesisTemplatePage,
              })),
          },
        ],
      },
      // ---- Student detail (ficha) ----
      {
        path: 'students/:id',
        lazy: () =>
          import('@/features/students/pages/StudentDetailPage').then((m) => ({
            Component: m.StudentDetailPage,
          })),
      },
    ],
  },
  // ---- Plataforma (superadmin global, fuera del tenant) ----
  {
    path: '/platform/login',
    element: <PlatformLoginPage />,
    errorElement: <RouteErrorBoundary />,
  },
  {
    path: '/platform',
    element: (
      <PlatformPrivateRoute>
        <PlatformLayout />
      </PlatformPrivateRoute>
    ),
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        index: true,
        lazy: () =>
          import('@/features/platform/pages/InstitutionsPage').then((m) => ({
            Component: m.InstitutionsPage,
          })),
      },
      {
        path: 'institutions/:id/admins',
        lazy: () =>
          import('@/features/platform/pages/InstitutionAdminsPage').then((m) => ({
            Component: m.InstitutionAdminsPage,
          })),
      },
      {
        path: 'institutions/:id',
        lazy: () =>
          import('@/features/platform/pages/InstitutionDetailPage').then((m) => ({
            Component: m.InstitutionDetailPage,
          })),
      },
      {
        path: 'documentation',
        lazy: () =>
          import('@/features/platform/pages/PlatformDocumentationPage').then((m) => ({
            Component: m.PlatformDocumentationPage,
          })),
      },
      {
        path: 'team',
        lazy: () =>
          import('@/features/platform/pages/TeamPage').then((m) => ({
            Component: m.TeamPage,
          })),
      },
      {
        path: 'announcements',
        lazy: () =>
          import('@/features/platform/pages/PlatformAnnouncementsPage').then((m) => ({
            Component: m.PlatformAnnouncementsPage,
          })),
      },
      {
        path: 'push',
        lazy: () =>
          import('@/features/platform/pages/PlatformPushPage').then((m) => ({
            Component: m.PlatformPushPage,
          })),
      },
      {
        path: 'audit',
        lazy: () =>
          import('@/features/platform/pages/PlatformAuditPage').then((m) => ({
            Component: m.PlatformAuditPage,
          })),
      },
      {
        path: 'subscriptions',
        lazy: () =>
          import('@/features/platform/pages/SubscriptionsPage').then((m) => ({
            Component: m.SubscriptionsPage,
          })),
      },
      {
        path: 'leads',
        lazy: () =>
          import('@/features/platform/pages/LeadsPage').then((m) => ({
            Component: m.LeadsPage,
          })),
      },
      {
        path: 'stats',
        lazy: () =>
          import('@/features/platform/pages/StatsPage').then((m) => ({
            Component: m.StatsPage,
          })),
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
])
