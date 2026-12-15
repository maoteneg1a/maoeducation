import { useEffect, useState } from 'react'
import { Link, Navigate } from 'react-router-dom'
import { Input } from '@/shared/components/ui/input'
import { toast } from 'sonner'
import { Plus, Trash2, AlertTriangle, ArrowRight, CheckCircle2, Users, ClipboardCheck, Library, FileSpreadsheet, Sparkles } from 'lucide-react'
import { Button } from '@/shared/components/ui/button'
import { Label } from '@/shared/components/ui/label'
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/shared/components/ui/card'
import { PageLoader } from '@/shared/components/feedback/loading-spinner'
import { confirmDialog } from '@/shared/components/ui/confirm-dialog'
import { getErrorMessage } from '@/shared/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { useCurriculumAreas } from '@/features/curriculum/hooks/useCurriculum'
import { useCompetencyAreas } from '@/features/competency-curriculum/hooks/useCompetencyCurriculum'
import { GRADE_OPTIONS, MULTIGRADE_GRADE_OPTIONS } from '@/features/personal/lib/grade-options'
import { useDeletePersonalClass, usePersonalClasses, useSavePersonalClasses, useUpdatePlanningModel } from '@/features/personal/hooks/usePersonalClasses'
import type { PersonalClassSelection } from '@/features/personal/api/personal.api'

interface EditableRow {
  key: string
  gradeCode: string
  parallelName: string
  attendanceMode: 'daily' | 'per_subject'
  subjectAreaId: string
  subjectId?: string
  subjectName?: string
  isQualitative: boolean
  customSubjectName?: string
  customGradeName?: string
  courseAssignmentId?: string
  hasDependentData?: boolean
  weeklyPeriodsOverride: number | null
  needsWeeklyPeriodsOverride: boolean
}

let rowSeq = 0
function newRowKey() {
  return `new-${++rowSeq}`
}

export function PersonalClassesPage() {
  const isPersonalAccount = useAuthStore((s) => s.user?.institution?.accountType === 'personal')
  const { data, isLoading } = usePersonalClasses()
  const save = useSavePersonalClasses()
  const deleteClass = useDeletePersonalClass()
  const updatePlanningModel = useUpdatePlanningModel()
  const setInstitution = useAuthStore((s) => s.setInstitution)

  const [rows, setRows] = useState<EditableRow[]>([])
  const [multigradeEnabled, setMultigradeEnabled] = useState(false)
  const [allowSuperiorExtension, setAllowSuperiorExtension] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)
  const [justSaved, setJustSaved] = useState(false)

  useEffect(() => {
    if (!data) return
    setRows(
      data.rows.map((r) => ({
        key: r.courseAssignmentId,
        gradeCode: r.gradeCode,
        parallelName: r.parallelName,
        attendanceMode: r.attendanceMode,
        subjectAreaId: r.subjectAreaId ?? (r.isCustomSubject ? '__custom__' : `existing-${r.subjectId}`),
        subjectId: r.subjectId,
        subjectName: r.subjectName,
        isQualitative: r.isQualitative,
        customSubjectName: r.isCustomSubject ? r.subjectName : undefined,
        courseAssignmentId: r.courseAssignmentId,
        hasDependentData: r.hasDependentData,
        weeklyPeriodsOverride: r.weeklyPeriodsOverride,
        needsWeeklyPeriodsOverride: r.needsWeeklyPeriodsOverride,
      })),
    )
    setMultigradeEnabled(data.multigradeEnabled)
    setAllowSuperiorExtension(data.allowSuperiorExtension)
  }, [data])

  const { data: curriculumAreas = [] } = useCurriculumAreas()
  const { data: competencyAreas = [] } = useCompetencyAreas()
  const catalogAreas = data?.planningModel === 'competencias' ? competencyAreas : curriculumAreas

  if (!isPersonalAccount) return <Navigate to="/dashboard" replace />
  if (isLoading || !data) return <PageLoader />

  const egbRows = rows.filter((r) => MULTIGRADE_GRADE_OPTIONS.some((g) => g.value === r.gradeCode))
  const hasSuperiorGradeSelected = egbRows.some(
    (r) => MULTIGRADE_GRADE_OPTIONS.find((g) => g.value === r.gradeCode)?.superior,
  )
  const multigradeReady = !multigradeEnabled || egbRows.length >= 2
  const classGroups = rows.reduce<Array<{ key: string; rows: EditableRow[] }>>((groups, row) => {
    const lastGroup = groups[groups.length - 1]
    if (lastGroup && sameGroup(row, lastGroup.rows[0])) {
      lastGroup.rows.push(row)
    } else {
      groups.push({ key: row.key, rows: [row] })
    }
    return groups
  }, [])

  function setRow(key: string, patch: Partial<EditableRow>) {
    setRows((rs) => rs.map((r) => (r.key === key ? { ...r, ...patch } : r)))
  }

  function addRow() {
    setRows((rs) => [
      ...rs,
      { key: newRowKey(), gradeCode: '', parallelName: 'A', attendanceMode: 'per_subject', subjectAreaId: '', isQualitative: false, weeklyPeriodsOverride: null, needsWeeklyPeriodsOverride: false },
    ])
  }

  function removeRow(key: string) {
    setRows((rs) => rs.filter((r) => r.key !== key))
  }

  async function handleRemoveRow(row: EditableRow) {
    if (!row.courseAssignmentId) {
      removeRow(row.key)
      return
    }
    const confirmed = await confirmDialog({
      title: `¿Eliminar ${row.subjectName ?? 'esta materia'}?`,
      description: 'Se quitará inmediatamente de este grado. Si ya tiene información académica registrada, AULEKA no permitirá eliminarla.',
      confirmText: 'Eliminar materia',
      destructive: true,
    })
    if (!confirmed) return
    try {
      await deleteClass.mutateAsync(row.courseAssignmentId)
      removeRow(row.key)
      toast.success('Materia eliminada')
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  function sameGroup(a: EditableRow, b?: EditableRow) {
    return !!b && a.gradeCode === b.gradeCode && a.customGradeName === b.customGradeName && a.parallelName.trim().toUpperCase() === b.parallelName.trim().toUpperCase()
  }

  function addSubject(row: EditableRow) {
    setRows((current) => {
      const index = current.map((item) => item.key).lastIndexOf(row.key)
      const next = { ...row, key: newRowKey(), subjectAreaId: '', subjectId: undefined, subjectName: undefined, customSubjectName: undefined, isQualitative: false, hasDependentData: false, weeklyPeriodsOverride: null, needsWeeklyPeriodsOverride: false }
      return [...current.slice(0, index + 1), next, ...current.slice(index + 1)]
    })
  }

  async function handleSave() {
    if (rows.some((r) => !r.gradeCode || !r.parallelName.trim() || (r.gradeCode === '__custom__' && !r.customGradeName?.trim()) ||
      (!r.subjectId && (r.subjectAreaId === '__custom__' ? !r.customSubjectName?.trim() : !r.subjectAreaId)))) {
      toast.error('Completa el grado y la materia de cada fila antes de guardar')
      return
    }
    const selections: PersonalClassSelection[] = rows.map((r) => ({
      gradeCode: r.gradeCode,
      parallelName: r.parallelName,
      attendanceMode: r.attendanceMode,
      customGradeName: r.gradeCode === '__custom__' ? r.customGradeName?.trim() : undefined,
      isQualitative: r.isQualitative,
      subjectId: r.subjectId,
      subjectAreaId: r.subjectAreaId !== '__custom__' ? r.subjectAreaId : undefined,
      customSubjectName: !r.subjectId && r.subjectAreaId === '__custom__' ? r.customSubjectName?.trim() : undefined,
      weeklyPeriodsOverride: r.weeklyPeriodsOverride,
    }))

    if (selections.length === 0) {
      toast.error('Agrega al menos un grado con materia')
      return
    }
    if (multigradeEnabled) {
      const egbSelections = selections.filter((s) => MULTIGRADE_GRADE_OPTIONS.some((g) => g.value === s.gradeCode))
      if (egbSelections.length < 2) {
        toast.error('El modo multigrado necesita al menos 2 grados de Básica (BGU se planifica por separado)')
        return
      }
      const hasSuperior = egbSelections.some(
        (s) => MULTIGRADE_GRADE_OPTIONS.find((g) => g.value === s.gradeCode)?.superior,
      )
      if (hasSuperior && !allowSuperiorExtension) {
        toast.error('Confirma la extensión superior para incluir grados de 8vo a 10mo de Básica')
        return
      }
    }

    try {
      const result = await save.mutateAsync({ selections, multigradeEnabled, allowSuperiorExtension })
      if (result.blocked.length > 0) {
        toast.warning(
          `No se pudo quitar: ${result.blocked.map((b) => `${b.gradeCode} - ${b.subjectName}`).join(', ')} (ya tiene datos registrados)`,
        )
      } else {
        toast.success('Grados y materias actualizados')
      }
      const institution = useAuthStore.getState().user?.institution
      if (institution) setInstitution({ ...institution, multigradeEnabled })
      setJustSaved(true)
    } catch (error) {
      toast.error(getErrorMessage(error))
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 sm:p-6">
      <div>
        <h1 className="text-2xl font-bold">Mis clases</h1>
        <p className="text-sm text-muted-foreground">
          Configura únicamente lo necesario. AULEKA crea internamente los cursos, materias y asignaciones.
        </p>
      </div>

      <Card className="overflow-hidden border-blue-200 bg-gradient-to-r from-blue-50 to-indigo-50">
        <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-600 text-white shadow-sm">
              <FileSpreadsheet className="h-6 w-6" />
            </span>
            <div>
              <p className="flex items-center gap-1.5 font-semibold text-blue-950">
                Sube el Excel que ya utilizas <Sparkles className="h-4 w-4 text-blue-600" />
              </p>
              <p className="mt-1 max-w-xl text-sm text-blue-900/75">
                AULEKA reconoce columnas separadas de nombres, apellidos y cédula. Si el formato no es compatible te lo
                indicará; nunca dividirá nombres por su cuenta y siempre podrás verificar antes de matricular.
              </p>
            </div>
          </div>
          {data.rows.length > 0 ? (
            <Button asChild className="shrink-0 bg-blue-600 hover:bg-blue-700">
              <Link to="/enrollment?import=excel">
                <FileSpreadsheet className="h-4 w-4" /> Subir mi Excel <ArrowRight className="h-4 w-4" />
              </Link>
            </Button>
          ) : (
            <Button type="button" className="shrink-0" onClick={handleSave} disabled={save.isPending}>
              Guardar clases y subir Excel <ArrowRight className="h-4 w-4" />
            </Button>
          )}
        </CardContent>
      </Card>

      <Card className={showAdvanced ? '' : 'hidden'}>
        <CardHeader>
          <CardTitle>Modelo de planificación</CardTitle>
          <CardDescription>
            Define qué banco curricular usas: por Destrezas (currículo tradicional) o por Competencias (CNC). Cambiarlo
            afecta el catálogo de materias disponible abajo — si ya tienes grados/materias configurados con el modelo
            anterior, revísalos después de cambiar.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <select
            value={data?.planningModel ?? 'competencias'}
            onChange={(e) => updatePlanningModel.mutate(e.target.value as 'destrezas' | 'competencias')}
            disabled={updatePlanningModel.isPending}
            className="h-9 rounded-md border border-gray-200 px-2 text-sm text-gray-700"
          >
            <option value="competencias">Por Competencias (CNC)</option>
            <option value="destrezas">Por Destrezas</option>
          </select>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Tus clases</CardTitle>
          <CardDescription>
            Organiza tus grupos y las materias que impartes.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {classGroups.map((group) => {
            const groupRow = group.rows[0]
            return (
            <div key={group.key} className="space-y-3 rounded-lg border p-3">
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={groupRow.attendanceMode === 'daily'} onChange={(e) => { const mode = e.target.checked ? 'daily' : 'per_subject'; setRows((current) => current.map((item) => sameGroup(item, groupRow) ? { ...item, attendanceMode: mode } : item)) }} />
                <span className="font-medium">Soy tutor</span>
                <span className="text-xs text-muted-foreground">· asistencia diaria</span>
              </label>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_7rem]">
                <select
                  aria-label="Grado"
                  value={groupRow.gradeCode}
                  onChange={(e) => { const value = e.target.value; setRows((current) => current.map((item) => sameGroup(item, groupRow) ? { ...item, gradeCode: value } : item)) }}
                  className="flex-1 min-w-0 h-9 rounded-md border border-gray-200 px-2 text-sm text-gray-700"
                >
                  <option value="">Grado…</option>
                  <option value="__custom__">Grado personalizado…</option>
                  {data.rows.filter((r, i, all) => !GRADE_OPTIONS.some((g) => g.value === r.gradeCode) && all.findIndex((a) => a.gradeCode === r.gradeCode) === i).map((r) => (
                    <option key={r.gradeCode} value={r.gradeCode}>{r.gradeName}</option>
                  ))}
                  {GRADE_OPTIONS.map((g) => (
                    <option key={g.value} value={g.value}>
                      {g.label}
                    </option>
                  ))}
                </select>
                <Input aria-label="Paralelo o grupo" title="Paralelo o grupo" maxLength={10} placeholder="A, B…" value={groupRow.parallelName} onChange={(e) => { const value = e.target.value; setRows((current) => current.map((item) => sameGroup(item, groupRow) ? { ...item, parallelName: value } : item)) }} />
              </div>
              {groupRow.gradeCode === '__custom__' && (
                <Input aria-label="Nombre del grado personalizado" maxLength={100} placeholder="Ej: Séptimo de primaria, Grade 8" value={groupRow.customGradeName ?? ''}
                  onChange={(e) => { const value = e.target.value; setRows((current) => current.map((item) => sameGroup(item, groupRow) ? { ...item, customGradeName: value } : item)) }} />
              )}
              <div className="space-y-2 border-t pt-3">
                <p className="text-xs font-medium text-muted-foreground">Materias</p>
                {group.rows.map((row) => (
                  <div key={row.key} className="space-y-2">
                    <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-start">
                      <select aria-label="Materia" value={row.subjectAreaId} onChange={(e) => setRow(row.key, { subjectAreaId: e.target.value, subjectId: undefined, needsWeeklyPeriodsOverride: false })} className="h-9 min-w-0 flex-1 rounded-md border border-gray-200 px-2 text-sm text-gray-700">
                        <option value="">Materia…</option>
                        <option value="__custom__">Materia personalizada (fuera de la malla)…</option>
                        {row.subjectId && row.subjectAreaId && row.subjectAreaId !== '__custom__' && !catalogAreas.some((a) => a.id === row.subjectAreaId) && <option value={row.subjectAreaId}>{row.subjectName}</option>}
                        {catalogAreas.map((area) => <option key={area.id} value={area.id}>{area.name}</option>)}
                      </select>
                      <div className="flex gap-2">
                        <select aria-label="Tipo de calificación" value={row.isQualitative ? 'qualitative' : 'quantitative'} onChange={(e) => setRow(row.key, { isQualitative: e.target.value === 'qualitative' })} className="h-9 min-w-36 flex-1 rounded-md border border-gray-200 px-2 text-sm text-gray-700 sm:flex-none">
                          <option value="quantitative">Numérica</option>
                          <option value="qualitative">Cualitativa</option>
                        </select>
                        <Button type="button" variant="ghost" size="icon" className="shrink-0 text-gray-400" disabled={deleteClass.isPending} onClick={() => void handleRemoveRow(row)} title={row.hasDependentData ? 'Ya tiene información registrada; se comprobará antes de eliminar' : 'Eliminar materia'}>
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>
                    {row.subjectAreaId === '__custom__' && (
                      <div className="space-y-1">
                        <Input aria-label="Nombre de la materia personalizada" maxLength={150} placeholder="Ej: Robótica, Historia de Colombia" value={row.customSubjectName ?? ''} onChange={(e) => setRow(row.key, { customSubjectName: e.target.value, subjectId: undefined })} />
                        <p className="text-xs text-muted-foreground">Fuera de la malla curricular. Puedes registrar actividades y calificaciones sin un área oficial.</p>
                      </div>
                    )}
                    {showAdvanced && row.needsWeeklyPeriodsOverride && (
                      <div className="flex flex-wrap items-center gap-2 pl-1">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-500" />
                        <span className="text-xs text-gray-500">Clases semanales:</span>
                        <input type="number" min={1} max={20} value={row.weeklyPeriodsOverride ?? ''} onChange={(e) => setRow(row.key, { weeklyPeriodsOverride: e.target.value ? Number(e.target.value) : null })} className="h-8 w-16 rounded-md border border-gray-200 px-2 text-sm text-gray-700" placeholder="ej. 3" />
                      </div>
                    )}
                  </div>
                ))}
                <Button type="button" variant="ghost" size="sm" className="px-0 text-primary" onClick={() => addSubject(group.rows[group.rows.length - 1])}><Plus className="mr-1 h-4 w-4" />Agregar materia</Button>
              </div>
            </div>
            )
          })}
          <Button type="button" variant="ghost" size="sm" className="text-blue-600 hover:text-blue-700 px-0" onClick={addRow}>
            <Plus className="w-4 h-4 mr-1" /> Agregar otro grupo
          </Button>
        </CardContent>
      </Card>

      <Card className={showAdvanced ? '' : 'hidden'}>
        <CardHeader>
          <CardTitle>Modo multigrado</CardTitle>
          <CardDescription>
            Actívalo si dictas varios grados de Básica a la vez (unidocente/pluridocente). BGU siempre se planifica
            por separado, aunque el modo esté activo. Los grados personalizados quedan fuera del grupo multigrado oficial.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <label className="flex items-center gap-3 cursor-pointer">
            <input
              type="checkbox"
              className="h-4 w-4"
              checked={multigradeEnabled}
              onChange={(e) => setMultigradeEnabled(e.target.checked)}
            />
            <span className="text-sm font-medium text-gray-900">Planifico en modo multigrado</span>
          </label>
          {multigradeEnabled && !multigradeReady && (
            <p className="text-sm text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
              Necesitas al menos 2 grados de Básica (no BGU) en la lista de arriba para activar multigrado.
            </p>
          )}
          {multigradeEnabled && hasSuperiorGradeSelected && (
            <label className="flex items-start gap-2 p-3 rounded-lg border border-amber-200 bg-amber-50 text-sm text-amber-900">
              <input
                type="checkbox"
                className="mt-0.5"
                checked={allowSuperiorExtension}
                onChange={(e) => setAllowSuperiorExtension(e.target.checked)}
              />
              <span>
                Confirmo la <strong>extensión superior</strong>: incluyo grados de 8vo a 10mo de Básica en mi aula
                multigrado.
              </span>
            </label>
          )}
        </CardContent>
      </Card>

      <button type="button" className="text-left text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" onClick={() => setShowAdvanced((value) => !value)}>
        {showAdvanced ? 'Ocultar opciones avanzadas' : 'Mostrar opciones avanzadas (planificación y multigrado)'}
      </button>

      <div className="flex justify-end">
        <Button type="button" onClick={handleSave} disabled={save.isPending}>
          {save.isPending ? 'Guardando…' : data.rows.length === 0 ? 'Guardar y continuar' : 'Guardar cambios'}
        </Button>
      </div>

      {(justSaved || data.rows.length > 0) && (
        <Card className="border-emerald-200 bg-emerald-50/60">
          <CardHeader>
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                <CheckCircle2 className="h-5 w-5" />
              </span>
              <div>
                <CardTitle className="text-base">Tu aula y materias están listas</CardTitle>
                <CardDescription>AULEKA ya creó internamente el curso, el paralelo y las asignaciones. Continúa con tus estudiantes.</CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            <Button asChild className="w-full sm:w-auto">
              <Link to="/enrollment?import=excel"><FileSpreadsheet className="h-4 w-4" /> Subir Excel y matricular <ArrowRight className="h-4 w-4" /></Link>
            </Button>
            <div className="grid gap-2 sm:grid-cols-3">
              <Link to="/enrollment" className="rounded-lg border bg-white p-3 transition hover:border-primary/50">
                <span className="flex items-center gap-2 text-sm font-semibold"><Users className="h-4 w-4 text-primary" /> 1. Estudiantes</span>
                <span className="mt-1 block text-xs text-muted-foreground">Importa el Excel que ya tienes o agrégalos manualmente.</span>
              </Link>
              <Link to="/grades" className="rounded-lg border bg-white p-3 transition hover:border-primary/50">
                <span className="flex items-center gap-2 text-sm font-semibold"><ClipboardCheck className="h-4 w-4 text-primary" /> 2. Calificaciones</span>
                <span className="mt-1 block text-xs text-muted-foreground">Registra notas para calcular promedios y detectar alertas.</span>
              </Link>
              <Link to="/teacher-library" className="rounded-lg border bg-white p-3 transition hover:border-primary/50">
                <span className="flex items-center gap-2 text-sm font-semibold"><Library className="h-4 w-4 text-primary" /> 3. Clases y materiales</span>
                <span className="mt-1 block text-xs text-muted-foreground">Crea clases, fichas, rúbricas y solucionarios con tu contexto.</span>
              </Link>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
