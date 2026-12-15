import { TransferEnrollmentsDialog } from '../components/TransferEnrollmentsDialog'
import { comparePersonNames } from '@/shared/lib/person-name'
import React, { useState, useEffect, useRef } from 'react'
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import { type ColumnDef } from '@tanstack/react-table'
import { toast } from 'sonner'
import { UserPlus, Users, Edit2, FileText, Upload, Download } from 'lucide-react'
import * as XLSX from 'xlsx'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { Label } from '@/shared/components/ui/label'
import { Badge } from '@/shared/components/ui/badge'
import { DataTable } from '@/shared/components/ui/data-table'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/components/ui/select'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/shared/components/ui/dialog'
import { getErrorMessage } from '@/shared/lib/utils'
import { formatDate } from '@/shared/lib/utils'
import { apiPost } from '@/shared/lib/api-client'
import { BulkImportDialog, normalizeDni, pick } from '@/shared/components/import/BulkImportDialog'
import { normalizeStudentDocument, isValidStudentDocument, STUDENT_DOCUMENT_ERROR } from '@/shared/lib/student-document'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { usePermissions } from '@/shared/hooks/usePermissions'
import { useAuthStore } from '@/store/auth.store'
import { PersonalParallelsDialog } from '@/features/personal/components/PersonalParallelsDialog'
import { analyzeSpreadsheet } from '@/shared/lib/smart-spreadsheet-import'
import {
  listEnrollments,
  createEnrollment,
  createStudentEnrollment,
  bulkEnroll,
  updateEnrollmentStatus,
  updateEnrollmentAdaptation,
  getYears,
  getParallels,
  getStudents,
  importStudents,
  type Enrollment,
  type AcademicYear,
  type Parallel,
  type StudentOption,
  type StudentImportRow,
  type StudentImportResult,
} from '../api/enrollment.api'

// ---- Constants ----

const STATUS_LABEL: Record<string, string> = {
  active: 'Activo',
  withdrawn: 'Retirado',
  transferred: 'Trasladado',
}

const STATUS_VARIANT: Record<string, 'success' | 'destructive' | 'warning'> = {
  active: 'success',
  withdrawn: 'destructive',
  transferred: 'warning',
}

const ALL_STATUSES = ['active', 'withdrawn', 'transferred'] as const

// ---- Inline hooks ----

function useYears() {
  return useQuery({
    queryKey: ['years'],
    queryFn: getYears,
  })
}

function useParallels(yearId?: string) {
  return useQuery({
    queryKey: ['parallels', yearId],
    queryFn: () => getParallels(yearId),
    enabled: !!yearId,
  })
}

function useStudents(search: string) {
  return useQuery({
    queryKey: ['students', search],
    queryFn: () => getStudents(search || undefined),
  })
}

function useEnrollments(yearId: string, parallelId: string) {
  return useQuery({
    queryKey: ['enrollments', yearId, parallelId],
    queryFn: () =>
      listEnrollments({
        includeInactive: 'true',
        ...(yearId ? { yearId } : {}),
        ...(parallelId ? { parallelId } : {}),
      }),
    enabled: !!yearId && !!parallelId,
  })
}

function useCreateEnrollment(yearId: string, parallelId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { studentId: string; parallelId: string; academicYearId: string }) =>
      createEnrollment(data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enrollments', yearId, parallelId] })
      toast.success('Estudiante matriculado correctamente')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
}

function useBulkEnroll(yearId: string, parallelId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (data: { studentIds: string[]; parallelId: string; academicYearId: string }) =>
      bulkEnroll(data),
    onSuccess: (result) => {
      qc.invalidateQueries({ queryKey: ['enrollments', yearId, parallelId] })
      toast.success(
        `${result.created} matriculados, ${result.skipped} omitidos (ya matriculados)`,
      )
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
}

function useUpdateStatus(yearId: string, parallelId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) =>
      updateEnrollmentStatus(id, status),
    onSuccess: () => {
      qc.invalidateQueries()
      toast.success('Estado actualizado correctamente')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
}

function useUpdateAdaptation(yearId: string, parallelId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({
      id,
      ...data
    }: { id: string; hasAdaptation: boolean; adaptationType?: 'temporal' | 'permanente' | null; adaptationNotes?: string | null }) =>
      updateEnrollmentAdaptation(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['enrollments', yearId, parallelId] })
      toast.success('Adaptación curricular actualizada')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
}

// ---- AdaptationDialog sub-component ----
// Marca la adaptación curricular NEE (temporal/permanente) del estudiante en esta
// matrícula. Si está marcada, el PUD la muestra automáticamente en la sección DUA.

interface AdaptationDialogProps {
  enrollment: Enrollment
  onUpdate: (data: { id: string; hasAdaptation: boolean; adaptationType?: 'temporal' | 'permanente' | null; adaptationNotes?: string | null }) => void
  isPending: boolean
}

function AdaptationDialog({ enrollment, onUpdate, isPending }: AdaptationDialogProps) {
  const [open, setOpen] = useState(false)
  const [hasAdaptation, setHasAdaptation] = useState(enrollment.hasAdaptation ?? false)
  const [adaptationType, setAdaptationType] = useState<'temporal' | 'permanente'>(
    enrollment.adaptationType ?? 'temporal',
  )
  const [notes, setNotes] = useState(enrollment.adaptationNotes ?? '')

  useEffect(() => {
    if (open) {
      setHasAdaptation(enrollment.hasAdaptation ?? false)
      setAdaptationType(enrollment.adaptationType ?? 'temporal')
      setNotes(enrollment.adaptationNotes ?? '')
    }
  }, [open, enrollment])

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button
        type="button"
        variant={enrollment.hasAdaptation ? 'default' : 'outline'}
        size="sm"
        onClick={() => setOpen(true)}
      >
        {enrollment.hasAdaptation ? `NEE: ${enrollment.adaptationType}` : 'Marcar NEE'}
      </Button>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Adaptación curricular</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={hasAdaptation}
              onChange={(e) => setHasAdaptation(e.target.checked)}
            />
            Este estudiante tiene una adaptación curricular (NEE)
          </label>
          {hasAdaptation && (
            <>
              <div className="space-y-1.5">
                <Label>Tipo</Label>
                <div className="flex gap-4">
                  <label className="flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      checked={adaptationType === 'temporal'}
                      onChange={() => setAdaptationType('temporal')}
                    />
                    Temporal
                  </label>
                  <label className="flex items-center gap-1.5 text-sm">
                    <input
                      type="radio"
                      checked={adaptationType === 'permanente'}
                      onChange={() => setAdaptationType('permanente')}
                    />
                    Permanente
                  </label>
                </div>
              </div>
              <div className="space-y-1.5">
                <Label>Observaciones (opcional)</Label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className="flex w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring resize-none"
                />
              </div>
            </>
          )}
        </div>
        <DialogFooter>
          <Button
            onClick={() => {
              onUpdate({
                id: enrollment.id,
                hasAdaptation,
                adaptationType: hasAdaptation ? adaptationType : null,
                adaptationNotes: hasAdaptation ? notes.trim() || null : null,
              })
              setOpen(false)
            }}
            loading={isPending}
          >
            Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

// ---- StatusDropdown sub-component ----

interface StatusDropdownProps {
  enrollment: Enrollment
  onUpdate: (id: string, status: string) => void
  isPending: boolean
}

function StatusDropdown({ enrollment, onUpdate, isPending }: StatusDropdownProps) {
  return (
    <Select
      value={enrollment.status}
      onValueChange={(val) => onUpdate(enrollment.id, val)}
      disabled={isPending}
    >
      <SelectTrigger className="h-7 text-xs w-36">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {ALL_STATUSES.map((s) => (
          <SelectItem key={s} value={s} className="text-xs">
            {STATUS_LABEL[s]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

// ---- Student picker sub-component ----

interface StudentPickerProps {
  students: StudentOption[]
  selected: string[]
  onToggle: (id: string) => void
  search: string
  onSearchChange: (v: string) => void
  multi?: boolean
}

function StudentPicker({
  students,
  selected,
  onToggle,
  search,
  onSearchChange,
  multi = false,
}: StudentPickerProps) {
  const filtered = students.filter(
    (s) =>
      s.fullName.toLowerCase().includes(search.toLowerCase()) ||
      s.email.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="space-y-2">
      <Input
        placeholder="Buscar estudiante..."
        value={search}
        onChange={(e) => onSearchChange(e.target.value)}
      />
      <div className="border rounded-md max-h-52 overflow-y-auto divide-y">
        {filtered.length === 0 && (
          <p className="text-sm text-muted-foreground text-center py-4">
            No se encontraron estudiantes
          </p>
        )}
        {filtered.map((s) => {
          const isSelected = selected.includes(s.id)
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => onToggle(s.id)}
              className={`w-full flex items-center gap-3 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/50 ${
                isSelected ? 'bg-primary/10' : ''
              }`}
            >
              <input
                type={multi ? 'checkbox' : 'radio'}
                readOnly
                checked={isSelected}
                className="h-4 w-4 accent-primary shrink-0"
              />
              <div className="min-w-0">
                <p className="font-medium truncate">{s.fullName}</p>
                <p className="text-xs text-muted-foreground truncate">{s.email}</p>
              </div>
            </button>
          )
        })}
      </div>
      {multi && selected.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {selected.length} estudiante{selected.length !== 1 ? 's' : ''} seleccionado
          {selected.length !== 1 ? 's' : ''}
        </p>
      )}
    </div>
  )
}

// ---- Main Page ----

interface GuardianImportRow {
  studentDni: string
  dni: string
  firstName: string
  lastName: string
  email?: string
  phone?: string
  relationship?: string
  isPrimary: boolean
}

export function EnrollmentPage() {
  const isPersonalAccount = useAuthStore((s) => s.user?.institution?.accountType === 'personal')
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()
  const openedExcelFromUrl = useRef(false)
  const qcRoot = useQueryClient()
  // Filter state
  const [yearId, setYearId] = useState('')
  const [parallelId, setParallelId] = useState('')
  const [statusFilter, setStatusFilter] = useState('active')

  // Dialog state
  const [singleOpen, setSingleOpen] = useState(false)
  const [bulkOpen, setBulkOpen] = useState(false)

  // Nuevo estudiante (crear + matricular)
  const [newStudentOpen, setNewStudentOpen] = useState(false)
  const [nsFirstName, setNsFirstName] = useState('')
  const [nsLastName, setNsLastName] = useState('')
  const [nsDni, setNsDni] = useState('')

  // Importación Excel: puede crear solamente o crear/reutilizar y matricular.
  const importFileRef = useRef<HTMLInputElement>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [guardianImportOpen, setGuardianImportOpen] = useState(false)
  const [importRows, setImportRows] = useState<StudentImportRow[]>([])
  const [importEnroll, setImportEnroll] = useState(true)
  const [importYearId, setImportYearId] = useState('')
  const [importParallelId, setImportParallelId] = useState('')
  const [importResult, setImportResult] = useState<StudentImportResult | null>(null)
  const [importInsight, setImportInsight] = useState<string | null>(null)
  const [importFormatError, setImportFormatError] = useState<string | null>(null)

  // Single enrollment form state
  const [singleYearId, setSingleYearId] = useState('')
  const [singleParallelId, setSingleParallelId] = useState('')
  const [singleStudentId, setSingleStudentId] = useState('')
  const [singleSearch, setSingleSearch] = useState('')

  // Bulk enrollment form state
  const [bulkYearId, setBulkYearId] = useState('')
  const [bulkParallelId, setBulkParallelId] = useState('')
  const [bulkStudentIds, setBulkStudentIds] = useState<string[]>([])
  const [bulkSearch, setBulkSearch] = useState('')

  // Queries
  const { data: years = [], isLoading: yearsLoading } = useYears()
  const { data: parallels = [] } = useParallels(yearId)
  const { data: singleParallels = [] } = useParallels(singleYearId)
  const { data: bulkParallels = [] } = useParallels(bulkYearId)
  const { data: importParallels = [] } = useParallels(importYearId)
  const { data: enrollments = [], isLoading: enrollmentsLoading } = useEnrollments(yearId, parallelId)
  const { data: students = [] } = useStudents('')

  const { hasPermission } = usePermissions()
  const canManageParallels = hasPermission('academic_config:manage')
  const canCreateEnrollment = hasPermission('enrollment:manage')
  // /academic/parallels aplica en servidor el alcance del actor: materias propias
  // y tutorías para docentes, institución completa para personal autorizado.
  // No usar my-course-assignments: ese endpoint resuelve matrículas del alumno.
  const visibleParallels = parallels
  const visibleSingleParallels = singleParallels
  const visibleBulkParallels = bulkParallels
  const visibleImportParallels = importParallels

  // Mutations
  const createMutation = useCreateEnrollment(yearId, parallelId)
  const bulkMutation = useBulkEnroll(yearId, parallelId)
  const statusMutation = useUpdateStatus(yearId, parallelId)
  const adaptationMutation = useUpdateAdaptation(yearId, parallelId)
  const createStudentMutation = useMutation({
    mutationFn: (data: {
      firstName: string; lastName: string; dni: string; parallelId: string; academicYearId: string
    }) => createStudentEnrollment(data),
    onSuccess: () => {
      qcRoot.invalidateQueries({ queryKey: ['enrollments', yearId, parallelId] })
      toast.success('Estudiante creado y matriculado')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
  const importMutation = useMutation({
    mutationFn: importStudents,
    onSuccess: (result) => {
      setImportResult(result)
      qcRoot.invalidateQueries({ queryKey: ['students'] })
      qcRoot.invalidateQueries({ queryKey: ['enrollments'] })
      toast.success(
        importEnroll
          ? `${result.created} cuentas creadas y ${result.enrolled} estudiantes matriculados`
          : `${result.created} estudiantes creados`,
      )
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })

  // Reset parallel when year changes
  useEffect(() => {
    setParallelId('')
  }, [yearId])

  useEffect(() => {
    setSingleParallelId('')
  }, [singleYearId])

  useEffect(() => {
    setBulkParallelId('')
    setBulkStudentIds([])
  }, [bulkYearId])

  useEffect(() => setImportParallelId(''), [importYearId])

  function openImportDialog() {
    setImportRows([])
    setImportResult(null)
    setImportInsight(null)
    setImportFormatError(null)
    setImportEnroll(true)
    setImportYearId(yearId)
    setImportParallelId(parallelId)
    setImportOpen(true)
  }

  useEffect(() => {
    if (searchParams.get('import') !== 'excel' || openedExcelFromUrl.current) return
    openedExcelFromUrl.current = true
    openImportDialog()
    const next = new URLSearchParams(searchParams)
    next.delete('import')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  function downloadImportTemplate() {
    const sheet = XLSX.utils.json_to_sheet([
      { cedula: '0123456789', nombres: 'Ana María', apellidos: 'Pérez López', fecha_nacimiento: '2014-05-20' },
    ])
    sheet['!cols'] = [{ wch: 14 }, { wch: 24 }, { wch: 24 }, { wch: 20 }]
    const workbook = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(workbook, sheet, 'Estudiantes')
    XLSX.writeFile(workbook, 'plantilla_importacion_estudiantes.xlsx')
  }

  async function handleImportFile(file?: File) {
    if (!file) return
    try {
      setImportRows([])
      setImportResult(null)
      setImportInsight(null)
      setImportFormatError(null)
      const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: true })
      const mapping = await analyzeSpreadsheet(workbook)
      if (
        mapping.columns.firstName === null ||
        mapping.columns.lastName === null ||
        mapping.columns.firstName === mapping.columns.lastName
      ) {
        throw new Error(
          'Este formato no permite identificar con seguridad las columnas de nombres y apellidos. Descarga la plantilla y copia allí tus estudiantes.',
        )
      }
      const sheet = workbook.Sheets[mapping.sheetName]
      const matrix = XLSX.utils.sheet_to_json<unknown[]>(sheet, { header: 1, defval: '', raw: true })
      const get = (row: unknown[], index: number | null) => index === null ? '' : row[index]
      const normalized = matrix.slice(mapping.headerRow + 1).map((row) => {
        const dateValue = get(row, mapping.columns.birthDate)
        const birthDate = dateValue instanceof Date
          ? dateValue.toISOString().slice(0, 10)
          : String(dateValue ?? '').trim()
        const rawDni = get(row, mapping.columns.dni)
        const dni = normalizeStudentDocument(rawDni)
        return {
          dni,
          firstName: String(get(row, mapping.columns.firstName)).trim(),
          lastName: String(get(row, mapping.columns.lastName)).trim(),
          ...(birthDate ? { birthDate } : {}),
        }
      }).filter((row) => row.firstName && row.lastName)
      if (normalized.length === 0) throw new Error('El archivo no contiene estudiantes')
      if (normalized.length > 500) throw new Error('El archivo supera el máximo de 500 estudiantes')
      setImportRows(normalized)
      setImportResult(null)
      setImportInsight(`${mapping.source === 'ai' ? 'IA' : 'Reconocimiento automático'} · hoja “${mapping.sheetName}” · ${Math.round(mapping.confidence * 100)}% de confianza${mapping.warnings.length ? ` · ${mapping.warnings.join(' · ')}` : ''}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo leer el archivo'
      setImportFormatError(message)
      toast.error(message)
    } finally {
      if (importFileRef.current) importFileRef.current.value = ''
    }
  }

  function submitImport() {
    if (importRows.length === 0) return
    if (importEnroll && (!importYearId || !importParallelId)) {
      toast.error('Selecciona año lectivo y paralelo')
      return
    }
    importMutation.mutate({
      students: importRows,
      enroll: importEnroll,
      ...(importEnroll ? { academicYearId: importYearId, parallelId: importParallelId } : {}),
    })
  }

  function openSingleDialog() {
    setSingleYearId(yearId)
    setSingleParallelId(parallelId)
    setSingleStudentId('')
    setSingleSearch('')
    setSingleOpen(true)
  }

  function openBulkDialog() {
    setBulkYearId(yearId)
    setBulkParallelId(parallelId)
    setBulkStudentIds([])
    setBulkSearch('')
    setBulkOpen(true)
  }

  function handleSingleSubmit() {
    if (!singleYearId || !singleParallelId || !singleStudentId) return
    createMutation.mutate(
      { studentId: singleStudentId, parallelId: singleParallelId, academicYearId: singleYearId },
      { onSuccess: () => setSingleOpen(false) },
    )
  }

  function handleBulkSubmit() {
    if (!bulkYearId || !bulkParallelId || bulkStudentIds.length === 0) return
    bulkMutation.mutate(
      { studentIds: bulkStudentIds, parallelId: bulkParallelId, academicYearId: bulkYearId },
      { onSuccess: () => setBulkOpen(false) },
    )
  }

  function openNewStudentDialog() {
    setNsFirstName('')
    setNsLastName('')
    setNsDni('')
    setNewStudentOpen(true)
  }

  function handleCreateStudent() {
    if (!yearId || !parallelId) {
      toast.error('Selecciona año y paralelo arriba para matricular al nuevo estudiante')
      return
    }
    if (!nsFirstName.trim() || !nsLastName.trim()) {
      toast.error('Nombres y apellidos son obligatorios')
      return
    }
    if (!isValidStudentDocument(normalizeStudentDocument(nsDni))) {
      toast.error(STUDENT_DOCUMENT_ERROR)
      return
    }
    createStudentMutation.mutate(
      {
        firstName: nsFirstName.trim(),
        lastName: nsLastName.trim(),
        dni: normalizeStudentDocument(nsDni),
        parallelId,
        academicYearId: yearId,
      },
      { onSuccess: () => setNewStudentOpen(false) },
    )
  }

  function toggleSingleStudent(id: string) {
    setSingleStudentId((prev) => (prev === id ? '' : id))
  }

  function toggleBulkStudent(id: string) {
    setBulkStudentIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id],
    )
  }

  // Table columns
  const columns: ColumnDef<Enrollment, unknown>[] = [
    {
      id: 'estudiante',
      header: 'Estudiante',
      cell: ({ row }) => {
        const { profile } = row.original.student
        const fullName = `${profile.lastName} ${profile.firstName}`
        return (
          <div>
            <p className="font-medium text-sm leading-none">{fullName}</p>
            {profile.dni && (
              <p className="text-xs text-muted-foreground mt-0.5">CI: {profile.dni}</p>
            )}
          </div>
        )
      },
    },
    {
      id: 'paralelo',
      header: 'Paralelo',
      cell: ({ row }) => {
        const { parallel } = row.original
        return (
          <span className="text-sm">
            {parallel.level.name} - {parallel.name}
          </span>
        )
      },
    },
    {
      id: 'año',
      header: 'Año',
      cell: ({ row }) => {
        const { academicYear } = row.original
        return (
          <div className="flex items-center gap-1.5">
            <span className="text-sm">{academicYear.name}</span>
            {academicYear.isActive && (
              <Badge variant="success" className="text-xs py-0">
                Activo
              </Badge>
            )}
          </div>
        )
      },
    },
    {
      id: 'fecha',
      header: 'Fecha matrícula',
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {formatDate(row.original.enrolledAt)}
        </span>
      ),
    },
    {
      id: 'estado',
      header: 'Estado',
      cell: ({ row }) => (
        <Badge variant={STATUS_VARIANT[row.original.status] ?? 'secondary'}>
          {STATUS_LABEL[row.original.status] ?? row.original.status}
        </Badge>
      ),
    },
    {
      id: 'nee',
      header: 'NEE',
      cell: ({ row }) => (
        <AdaptationDialog
          enrollment={row.original}
          onUpdate={(data) => adaptationMutation.mutate(data)}
          isPending={adaptationMutation.isPending}
        />
      ),
    },
    {
      id: 'acciones',
      header: 'Acciones',
      cell: ({ row }) => (
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            title="Ficha del estudiante"
            onClick={() => navigate(`/students/${row.original.student.id}`)}
          >
            <FileText className="h-4 w-4" />
          </Button>
          <StatusDropdown
            enrollment={row.original}
            onUpdate={(id, status) => statusMutation.mutate({ id, status })}
            isPending={statusMutation.isPending}
          />
        </div>
      ),
    },
  ]

  if (yearsLoading) return <PageLoader />

  return (
    <div className="space-y-6 p-6">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Matrículas</h1>
          <p className="text-muted-foreground text-sm mt-1">
            Gestiona la matriculación de estudiantes en paralelos
          </p>
        </div>
        {canCreateEnrollment && (
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Button variant="outline" onClick={openBulkDialog} className="w-full sm:w-auto">
              <Users className="h-4 w-4" />
              Matrícula Masiva
            </Button>
            <Button variant="outline" onClick={openImportDialog} className="w-full sm:w-auto">
              <Upload className="h-4 w-4" />
              Importar Excel
            </Button>
            <Button variant="outline" onClick={() => setGuardianImportOpen(true)} className="w-full sm:w-auto">
              <Users className="h-4 w-4" />
              Importar representantes
            </Button>
            <Button onClick={openSingleDialog} className="w-full sm:w-auto">
              <UserPlus className="h-4 w-4" />
              Nueva Matrícula
            </Button>
            <Button variant="secondary" onClick={openNewStudentDialog} className="w-full sm:w-auto">
              <UserPlus className="h-4 w-4" />
              Nuevo estudiante
            </Button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4">
        <div className="w-full sm:w-52">
          <Select value={yearId} onValueChange={setYearId}>
            <SelectTrigger>
              <SelectValue placeholder="Seleccionar año..." />
            </SelectTrigger>
            <SelectContent>
              {years.map((y: AcademicYear) => (
                <SelectItem key={y.id} value={y.id}>
                  {y.name}
                  {y.isActive ? ' (Activo)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full sm:w-52">
          <Select value={parallelId} onValueChange={setParallelId} disabled={!yearId}>
            <SelectTrigger>
              <SelectValue placeholder="Seleccionar paralelo..." />
            </SelectTrigger>
            <SelectContent>
              {visibleParallels.map((p: Parallel) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.level.name} - {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="w-full sm:w-52">
          <Select value={statusFilter} onValueChange={setStatusFilter}>
            <SelectTrigger aria-label="Filtrar por estado"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Activos</SelectItem>
              <SelectItem value="withdrawn">Retirados</SelectItem>
              <SelectItem value="transferred">Trasladados</SelectItem>
              <SelectItem value="all">Todos los estados</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {canCreateEnrollment && visibleParallels.find((p) => p.id === parallelId) && (
          <TransferEnrollmentsDialog
            key={parallelId}
            source={visibleParallels.find((p) => p.id === parallelId)!}
            parallels={visibleParallels}
            enrollments={enrollments}
          />
        )}
        {isPersonalAccount && canManageParallels && (
          <PersonalParallelsDialog
            parallels={visibleParallels}
            yearName={years.find((year) => year.id === yearId)?.name}
            disabled={!yearId}
            onDeleted={(id) => {
              if (parallelId === id) setParallelId('')
              if (singleParallelId === id) setSingleParallelId('')
              if (bulkParallelId === id) setBulkParallelId('')
              if (importParallelId === id) setImportParallelId('')
            }}
          />
        )}
      </div>

      {/* Table */}
      <DataTable
        columns={columns}
        data={enrollments.filter((enrollment) => statusFilter === 'all' || enrollment.status === statusFilter)}
        isLoading={enrollmentsLoading}
        emptyMessage={
          !yearId || !parallelId
            ? 'Selecciona un año y paralelo para ver las matrículas'
            : 'No hay matrículas para el estado seleccionado'
        }
        emptyDescription={
          yearId && parallelId
            ? 'Para recuperar a un estudiante, selecciona Retirados y cambia su estado a Activo.'
            : undefined
        }
      />

      {/* ---- Single Enrollment Dialog ---- */}
      <Dialog open={singleOpen} onOpenChange={setSingleOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nueva Matrícula</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Año lectivo *</Label>
              <Select value={singleYearId} onValueChange={setSingleYearId}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar año..." />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y: AcademicYear) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.name}
                      {y.isActive ? ' (Activo)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Paralelo *</Label>
              <Select
                value={singleParallelId}
                onValueChange={setSingleParallelId}
                disabled={!singleYearId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar paralelo..." />
                </SelectTrigger>
                <SelectContent>
                  {visibleSingleParallels.map((p: Parallel) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.level.name} - {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Estudiante *</Label>
              <StudentPicker
                students={students}
                selected={singleStudentId ? [singleStudentId] : []}
                onToggle={toggleSingleStudent}
                search={singleSearch}
                onSearchChange={setSingleSearch}
                multi={false}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSingleOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleSingleSubmit}
              disabled={!singleYearId || !singleParallelId || !singleStudentId}
              loading={createMutation.isPending}
            >
              Matricular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <BulkImportDialog<GuardianImportRow>
        open={guardianImportOpen}
        onOpenChange={setGuardianImportOpen}
        title="Importar representantes desde Excel"
        description="Una fila por vínculo representante–estudiante. Si el representante ya existe (misma cédula) solo se vincula. Contraseña inicial: su cédula."
        templateRow={{
          cedula_estudiante: '0102030405',
          cedula_representante: '0911223344',
          nombres: 'Carlos',
          apellidos: 'Pérez',
          correo: 'carlos.perez@gmail.com',
          telefono: '0991234567',
          parentesco: 'padre',
          principal: 'si',
        }}
        templateFileName="plantilla_importacion_representantes.xlsx"
        maxRows={1000}
        mapRow={(e) => ({
          studentDni: normalizeStudentDocument(pick(e, 'cedula_estudiante', 'estudiante')),
          dni: normalizeDni(pick(e, 'cedula_representante', 'cedula', 'dni')),
          firstName: String(pick(e, 'nombres', 'nombre')),
          lastName: String(pick(e, 'apellidos', 'apellido')),
          email: String(pick(e, 'correo', 'email')) || undefined,
          phone: String(pick(e, 'telefono', 'celular')) || undefined,
          relationship: String(pick(e, 'parentesco', 'relacion')).toLowerCase() || undefined,
          isPrimary: /^(si|sí|s|1|true|x)$/i.test(String(pick(e, 'principal'))),
        })}
        previewLabel={(r) => `Estudiante ${r.studentDni} ← ${r.lastName} ${r.firstName} (${r.dni})${r.relationship ? ` · ${r.relationship}` : ''}`}
        onSubmit={async (rows) => {
          const res = await apiPost<{
            created: number
            linked: number
            existing: number
            skipped: number
            results: Array<{ studentDni: string; dni: string; fullName: string; status: string; reason?: string }>
          }>('guardians/bulk', { rows }, { timeout: 300_000 })
          return {
            summary: `${res.created} creados · ${res.linked} vinculados · ${res.existing} ya existían · ${res.skipped} omitidos`,
            results: res.results.map((r) => ({ label: `${r.fullName} (${r.dni}) → estudiante ${r.studentDni}`, status: r.status, reason: r.reason })),
          }
        }}
      />

      {/* Importar estudiantes y opcionalmente matricularlos */}
      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent className="max-h-[90vh] max-w-4xl overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Sube tu Excel y deja lista tu aula</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground">
              AULEKA busca columnas separadas de <strong>nombres</strong>, <strong>apellidos</strong> y <strong>cédula</strong>.
              Cada estudiante puede tener uno o varios nombres y apellidos. La IA puede sugerir dónde están las columnas,
              pero nunca dividirá ni modificará nombres por su cuenta: tú revisarás la vista previa antes de confirmar.
            </div>
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                ref={importFileRef}
                type="file"
                accept=".xlsx,.xls,.csv"
                className="hidden"
                onChange={(event) => handleImportFile(event.target.files?.[0])}
              />
              <Button type="button" onClick={() => importFileRef.current?.click()}>
                <Upload className="h-4 w-4" /> Seleccionar Excel o CSV
              </Button>
              <Button type="button" variant="outline" onClick={downloadImportTemplate}>
                <Download className="h-4 w-4" /> Descargar plantilla
              </Button>
            </div>
            {importFormatError && (
              <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                <strong>El formato no es el indicado.</strong> {importFormatError}
              </div>
            )}
            <label className="flex items-start gap-3 rounded-md border p-3 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4"
                checked={importEnroll}
                onChange={(event) => setImportEnroll(event.target.checked)}
              />
              <span>
                <strong>Matricular después de importar</strong>
                <span className="block text-muted-foreground">Desmarca esta opción para crear únicamente las cuentas.</span>
              </span>
            </label>
            {importEnroll && (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Año lectivo *</Label>
                  <Select value={importYearId} onValueChange={setImportYearId}>
                    <SelectTrigger><SelectValue placeholder="Seleccionar año..." /></SelectTrigger>
                    <SelectContent>
                      {years.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-1.5">
                  <Label>Grado y paralelo *</Label>
                  <Select value={importParallelId} onValueChange={setImportParallelId} disabled={!importYearId}>
                    <SelectTrigger><SelectValue placeholder="Seleccionar paralelo..." /></SelectTrigger>
                    <SelectContent>
                      {visibleImportParallels.map((item) => (
                        <SelectItem key={item.id} value={item.id}>{item.level.name} - {item.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
            {importRows.length > 0 && (
              <div className="space-y-2">
                {importInsight && <p className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-800">{importInsight}. El archivo permaneció en tu dispositivo; solo analizamos una estructura anonimizada.</p>}
                <p className="text-sm font-medium">Verifica antes de confirmar: {importRows.length} estudiante(s)</p>
                <div className="max-h-64 overflow-auto rounded-md border">
                  <table className="w-full min-w-[640px] text-sm">
                    <thead className="sticky top-0 bg-muted"><tr><th className="p-2 text-left">Cédula</th><th className="p-2 text-left">Apellidos</th><th className="p-2 text-left">Nombres</th><th className="p-2 text-left">Validación</th></tr></thead>
                    <tbody>
                      {[...importRows].sort(comparePersonNames).map((row, index) => {
                        const valid = isValidStudentDocument(row.dni) && !!row.firstName && !!row.lastName
                        return <tr key={`${row.dni}-${index}`} className="border-t"><td className="p-2">{row.dni || '—'}</td><td className="p-2">{row.lastName || '—'}</td><td className="p-2">{row.firstName || '—'}</td><td className={`p-2 ${valid ? 'text-emerald-700' : 'text-destructive'}`}>{valid ? 'Lista' : 'Revisar datos'}</td></tr>
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            {importResult && (
              <div className="space-y-2 rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
                <p>Resultado: {importResult.created} creados, {importResult.enrolled} matriculados, {importResult.existing} existentes y {importResult.skipped} omitidos.</p>
                {importResult.results.some((row) => row.status === 'skipped') && (
                  <ul className="list-disc pl-5 text-xs">
                    {importResult.results.filter((row) => row.status === 'skipped').slice(0, 10).map((row, index) => (
                      <li key={`${row.dni}-${index}`}>{row.dni || 'Sin cédula'}: {row.reason}</li>
                    ))}
                  </ul>
                )}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImportOpen(false)}>Cerrar</Button>
            <Button
              onClick={submitImport}
              loading={importMutation.isPending}
              disabled={importRows.length === 0 || (importEnroll && (!importYearId || !importParallelId))}
            >
              {importEnroll ? 'Importar y matricular' : 'Importar estudiantes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ---- Bulk Enrollment Dialog ---- */}
      <Dialog open={bulkOpen} onOpenChange={setBulkOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Matrícula Masiva</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label>Año lectivo *</Label>
              <Select value={bulkYearId} onValueChange={setBulkYearId}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar año..." />
                </SelectTrigger>
                <SelectContent>
                  {years.map((y: AcademicYear) => (
                    <SelectItem key={y.id} value={y.id}>
                      {y.name}
                      {y.isActive ? ' (Activo)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Paralelo *</Label>
              <Select
                value={bulkParallelId}
                onValueChange={setBulkParallelId}
                disabled={!bulkYearId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Seleccionar paralelo..." />
                </SelectTrigger>
                <SelectContent>
                  {visibleBulkParallels.map((p: Parallel) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.level.name} - {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-2">
              <Label>Estudiantes *</Label>
              <StudentPicker
                students={students}
                selected={bulkStudentIds}
                onToggle={toggleBulkStudent}
                search={bulkSearch}
                onSearchChange={setBulkSearch}
                multi={true}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setBulkOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleBulkSubmit}
              disabled={!bulkYearId || !bulkParallelId || bulkStudentIds.length === 0}
              loading={bulkMutation.isPending}
            >
              Matricular {bulkStudentIds.length > 0 ? `${bulkStudentIds.length} estudiantes` : ''}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Nuevo estudiante (crear + matricular en el paralelo del filtro) */}
      <Dialog open={newStudentOpen} onOpenChange={setNewStudentOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Nuevo estudiante</DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-sm text-muted-foreground">
              Se creará el estudiante y se matriculará en el paralelo seleccionado en el filtro
              de arriba. La contraseña inicial será la <strong>cédula</strong>. Para uno que ya
              existe, usa <strong>Nueva Matrícula</strong>.
            </p>
            {(!yearId || !parallelId) && (
              <p className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                Selecciona año y paralelo en el filtro de arriba antes de crear.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Nombres *</Label>
                <Input value={nsFirstName} onChange={(e) => setNsFirstName(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Apellidos *</Label>
                <Input value={nsLastName} onChange={(e) => setNsLastName(e.target.value)} />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Cédula o código de extranjero *</Label>
              <Input
                value={nsDni}
                onChange={(e) => setNsDni(e.target.value)}
                maxLength={20}
                placeholder="Cédula o código alfanumérico"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewStudentOpen(false)}>
              Cancelar
            </Button>
            <Button
              onClick={handleCreateStudent}
              disabled={!yearId || !parallelId || !nsFirstName.trim() || !nsLastName.trim() || !isValidStudentDocument(normalizeStudentDocument(nsDni))}
              loading={createStudentMutation.isPending}
            >
              Crear y matricular
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}
