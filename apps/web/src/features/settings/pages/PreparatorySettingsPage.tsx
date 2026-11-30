import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuthStore } from '@/store/auth.store'
import { Button } from '@/shared/components/ui/button'
import { Input } from '@/shared/components/ui/input'
import { getErrorMessage } from '@/shared/lib/utils'
import { preparatoryParallelLabel } from '@/features/preparatoria/parallel-label'
import { prepApi, type PrepContext } from '@/features/preparatoria/preparatoria.api'

const unassigned = '__unassigned__'
const selectClass = 'rounded-md border bg-background px-3 py-2 text-sm max-w-full disabled:opacity-60'
const normalize = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase()

export function PreparatorySettingsPage() {
  const user = useAuthStore(state => state.user)
  const queryClient = useQueryClient()
  const [params, setParams] = useSearchParams()
  const [savedCount, setSavedCount] = useState(0)
  const optionsKey = ['preparatoria-options', user?.institutionId, user?.id]
  const options = useQuery({ queryKey: optionsKey, queryFn: prepApi.options })
  const parallels = options.data?.parallels ?? []
  const parallel = parallels.find(p => p.id === params.get('parallelId')) ?? parallels.find(p => p.isActiveYear) ?? parallels[0]
  const parallelId = parallel?.id ?? ''
  const contextKey = ['preparatoria-context', user?.institutionId, user?.id, parallelId]
  const context = useQuery({ queryKey: contextKey, queryFn: () => prepApi.context(parallelId), enabled: !!parallelId })

  async function applyConfiguration(updated: PrepContext) {
    await queryClient.invalidateQueries({ queryKey: ['preparatoria-context'], refetchType: 'none' })
    queryClient.setQueryData(contextKey, updated)
    setSavedCount(count => count + 1)
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['preparatoria-sheet'] }),
      queryClient.invalidateQueries({ queryKey: ['preparatoria-copy'] }),
      queryClient.invalidateQueries({ queryKey: ['preparatoria-history'] }),
      queryClient.invalidateQueries({ queryKey: optionsKey }),
    ])
  }

  return (
    <section className="max-w-4xl space-y-5 p-4 sm:p-6">
      <h1 className="text-2xl font-bold">Configurar Preparatoria</h1>
      {options.isPending ? <p role="status">Cargando paralelos…</p> :
        options.isError ? <p role="alert">{getErrorMessage(options.error)}</p> :
        !parallels.length ? <p>No hay paralelos de Primero de Básica para configurar.</p> :
        <label className="grid w-fit gap-1 text-sm">
          Paralelo y año lectivo
          <select className={selectClass} value={parallelId} onChange={event => setParams({ parallelId: event.target.value }, { replace: true })}>
            {parallels.map(option => <option key={option.id} value={option.id}>{preparatoryParallelLabel(option)}</option>)}
          </select>
        </label>}
      {parallel && (context.isPending ? <p role="status">Cargando configuración…</p> :
        context.isError ? <p role="alert">{getErrorMessage(context.error)}</p> :
        context.data.canConfigure ? <ProgramConfiguration key={parallelId + ':' + savedCount} ctx={context.data} done={applyConfiguration} /> :
        <p role="alert">Solo la autoridad puede configurar Preparatoria.</p>)}
    </section>
  )
}

function ProgramConfiguration({ ctx, done }: { ctx: PrepContext; done: (updated: PrepContext) => Promise<void> }) {
  const [configuration, setConfiguration] = useState(ctx)
  const [busy, setBusy] = useState(false)
  const [reviewed, setReviewed] = useState(false)
  const [filter, setFilter] = useState('')
  const [enabled, setEnabled] = useState(ctx.program?.enabled ?? false)
  const [scale, setScale] = useState(ctx.program?.scaleVersion ?? '2026-00082A')
  const [teachers, setTeachers] = useState(ctx.program?.ambitTeachers ?? {})
  const [indicatorTeachers, setIndicatorTeachers] = useState(ctx.program?.indicatorTeachers ?? {})
  const [indicatorFilter, setIndicatorFilter] = useState('')
  const [teacherFilter, setTeacherFilter] = useState('')
  const [ambitFilter, setAmbitFilter] = useState('')
  const [distribution, setDistribution] = useState(
    () => Object.fromEntries((ctx.program?.catalog ?? []).map(item => [item.key, item.ambit])),
  )
  const { program, curriculumLocked } = configuration
  const teacherIds = new Set(ctx.ambits.map(ambit => teachers[ambit.id] ?? ''))
  const commonTeacher = teacherIds.size === 1 ? (teachers[ctx.ambits[0].id] ?? '') : ''
  const teacherOptions = ctx.teachers.map(teacher => <option key={teacher.id} value={teacher.id}>{teacher.name}</option>)
  const displayAmbits = ctx.displayAmbits ?? ctx.ambits
  const matchingItems = program?.catalog.filter(item => normalize(item.code + ' ' + item.text).includes(normalize(filter)))
  const shownIndicators = program?.catalog.filter(item => {
    const override = indicatorTeachers[item.key]
    const responsible = override === undefined ? teachers[distribution[item.key]] : override
    return (!teacherFilter || (responsible || unassigned) === teacherFilter) &&
      (!ambitFilter || (item.displayAmbit ?? item.ambit) === ambitFilter) &&
      normalize(item.code + ' ' + item.text).includes(normalize(indicatorFilter.trim()))
  }) ?? []
  const activating = !!program && !program.enabled && enabled

  function setIndicatorTeacher(key: string, choice: string) {
    setIndicatorTeachers(previous => {
      const next = { ...previous }
      if (choice === '') delete next[key]
      else next[key] = choice === unassigned ? null : choice
      return next
    })
  }

  async function prepare() {
    setBusy(true)
    try {
      const prepared = await prepApi.prepare(ctx.parallel.id)
      setConfiguration(prepared)
      setEnabled(prepared.program?.enabled ?? false)
      setScale(prepared.program?.scaleVersion ?? '2026-00082A')
      setTeachers(prepared.program?.ambitTeachers ?? {})
      setIndicatorTeachers(prepared.program?.indicatorTeachers ?? {})
      setDistribution(Object.fromEntries((prepared.program?.catalog ?? []).map(item => [item.key, item.ambit])))
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function save() {
    if (!program) return
    setBusy(true)
    try {
      const updated = await prepApi.configure(ctx.parallel.id, {
        expectedRevision: program.revision,
        enabled,
        reviewed: true,
        scaleVersion: scale,
        ambitTeachers: Object.fromEntries(Object.entries(teachers).filter(([, teacherId]) => teacherId)),
        indicatorTeachers,
        distribution: program.catalog.map(item => ({ key: item.key, ambit: distribution[item.key] })),
      })
      toast.success('Configuración guardada')
      await done(updated)
    } catch (error) {
      toast.error(getErrorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  if (!program) return <Button disabled={busy} onClick={() => void prepare()}>Preparar este paralelo</Button>

  return (
    <div className="space-y-4">
      <section className="space-y-3 rounded-lg border p-4">
        <h2 className="font-semibold">Quién califica cada indicador</h2>
        <p className="text-sm text-muted-foreground">Elige un docente o «Sin responsable». Esto solo se aplica al paralelo seleccionado.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          <Input aria-label="Buscar indicador" placeholder="Buscar código o descripción…" value={indicatorFilter} onChange={event => setIndicatorFilter(event.target.value)} />
          <select aria-label="Filtrar por docente" className={selectClass} value={teacherFilter} onChange={event => setTeacherFilter(event.target.value)}>
            <option value="">Todos los docentes</option>
            <option value={unassigned}>Sin responsable</option>
            {teacherOptions}
          </select>
          <select aria-label="Filtrar por ámbito" className={selectClass} value={ambitFilter} onChange={event => setAmbitFilter(event.target.value)}>
            <option value="">Todos los ámbitos</option>
            {displayAmbits.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </div>
        <p className="text-xs text-muted-foreground" role="status">{shownIndicators.length} de {program.catalog.length} indicadores</p>
        {shownIndicators.length === 0 ? <p className="text-sm">No hay indicadores con esos filtros.</p> :
          <div className="max-h-[28rem] divide-y overflow-y-auto rounded-md border">
            {shownIndicators.map(item => {
              const defaultTeacher = ctx.teachers.find(teacher => teacher.id === teachers[distribution[item.key]])
              const override = indicatorTeachers[item.key]
              return (
                <label key={item.key} className="grid items-center gap-2 px-3 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_minmax(0,16rem)]">
                  <span><strong>{item.code}</strong> · {item.text}</span>
                  <select aria-label={`Responsable de ${item.code}`} className={selectClass} disabled={busy} value={override === null ? unassigned : override ?? ''} onChange={event => setIndicatorTeacher(item.key, event.target.value)}>
                    <option value="">{defaultTeacher ? `${defaultTeacher.name} (del ámbito)` : 'Usar el responsable del ámbito'}</option>
                    <option value={unassigned}>Sin responsable</option>
                    {teacherOptions}
                  </select>
                </label>
              )
            })}
          </div>}
      </section>

      {activating && <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={reviewed} disabled={busy} onChange={event => setReviewed(event.target.checked)} />
        Confirmo la activación de la evaluación en este paralelo.
      </label>}
      <Button disabled={busy || (activating && !reviewed)} onClick={() => void save()}>{busy ? 'Guardando…' : 'Guardar cambios'}</Button>

      <details className="space-y-4 rounded-lg border p-4">
        <summary className="cursor-pointer font-semibold">Opciones avanzadas</summary>
        <section className="space-y-3">
          <h2 className="font-medium">Responsables predeterminados por ámbito</h2>
          <label className="grid max-w-lg gap-1 text-sm">
            Cambiar el responsable predeterminado de todos los ámbitos
            <select className={selectClass} value={commonTeacher} disabled={busy} onChange={event => {
              const teacherId = event.target.value
              if (teacherId) setTeachers(Object.fromEntries(ctx.ambits.map(ambit => [ambit.id, teacherId])))
            }}>
              <option value="">Elegir docente</option>
              {teacherOptions}
            </select>
          </label>
          {ctx.ambits.map(ambit => (
            <label key={ambit.id} className="grid items-center gap-2 text-sm sm:grid-cols-2">
              {ambit.name}
              <select className={selectClass} disabled={busy} value={teachers[ambit.id] ?? ''} onChange={event => setTeachers(previous => ({ ...previous, [ambit.id]: event.target.value }))}>
                <option value="">Sin responsable predeterminado</option>
                {teacherOptions}
              </select>
            </label>
          ))}
        </section>
        <section className="space-y-3 border-t pt-3">
          <h2 className="font-medium">Evaluación del paralelo</h2>
          <label className="grid max-w-sm gap-1 text-sm">
            Escala aplicable
            <select className={selectClass} value={scale} disabled={busy} onChange={event => setScale(event.target.value)}>
              <option value="2026-00082A">Acuerdo 2026-00082-A</option>
              <option value="2025-INSTRUCTIVO">Instructivo 2025 (régimen anterior)</option>
            </select>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={enabled} disabled={busy} onChange={event => setEnabled(event.target.checked)} />
            Activar evaluación de Preparatoria en este paralelo
          </label>
        </section>
        <details className="border-t pt-3">
          <summary className="cursor-pointer text-sm font-medium">Distribución del catálogo por ámbito</summary>
          <p className="my-2 text-xs text-muted-foreground">Esta distribución se comparte entre los paralelos del grado. {curriculumLocked ? 'Está protegida porque ya existen valoraciones.' : ctx.catalogSource}</p>
          <Input aria-label="Buscar en la distribución del catálogo" className="my-3" placeholder="Buscar indicador…" value={filter} onChange={event => setFilter(event.target.value)} />
          <div className="max-h-80 space-y-3 overflow-y-auto">
            {matchingItems?.map(item => (
              <label key={item.key} className="grid gap-1 border-b pb-3 text-sm">
                <span>{item.code} · {item.text}</span>
                <select className={selectClass} disabled={busy || curriculumLocked} value={distribution[item.key]} onChange={event => setDistribution(previous => ({ ...previous, [item.key]: event.target.value }))}>
                  {ctx.ambits.map(ambit => <option key={ambit.id} value={ambit.id}>{ambit.name}</option>)}
                </select>
              </label>
            ))}
          </div>
        </details>
      </details>
    </div>
  )
}
