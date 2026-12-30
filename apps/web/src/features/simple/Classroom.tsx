import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useBeforeUnload, useBlocker } from 'react-router-dom'
import { toast } from 'sonner'
import { useAuthStore } from '@/store/auth.store'
import { useSubscriptionStatus } from '@/features/subscription/hooks/useSubscription'
import { apiGet, apiPost, apiPut } from '@/shared/lib/api-client'
import { getErrorMessage } from '@/shared/lib/utils'
import { button, card, field, primary, type Course, type Config } from './model'
import { Register } from './Register'
import { Report } from './Report'

const url = 'simple/courses'
export function Classroom({ report }: { report: boolean }) {
  const user = useAuthStore((s) => s.user)
  const key = [url, user?.institutionId, user?.id]
  const client = useQueryClient()
  const readOnly = !!useSubscriptionStatus().data?.status?.readOnly
  const [selected, select] = useState('')
  const [mode, setMode] = useState<'new' | 'edit' | 'view'>('view')
  const dirty = useRef(false)
  function canLeave() {
    if (dirty.current && !window.confirm('Hay cambios sin guardar. ¿Descartarlos y continuar?')) return false
    dirty.current = false
    return true
  }
  useBeforeUnload((e) => {
    if (dirty.current) {
      e.preventDefault()
      e.returnValue = true
    }
  })
  useBlocker(() => !canLeave())
  const list = useQuery({ queryKey: key, queryFn: () => apiGet<Omit<Course, 'entries'>[]>(url) })
  const id = selected || list.data?.[0]?.id
  const detail = useQuery({
    queryKey: [...key, id],
    queryFn: () => apiGet<Course>(url + '/' + id),
    enabled: !!id,
    refetchOnWindowFocus: false,
  })
  const save = useMutation({
    mutationFn: async (input: Config | { revision: number; [key: string]: unknown }) => {
      if ('revision' in input) {
        await apiPut(url + '/' + id, input)
        return id
      }
      return (await apiPost<{ id: string }>(url, input)).id
    },
    onSuccess: async (saved) => {
      dirty.current = false
      await client.invalidateQueries({ queryKey: key })
      select(saved!)
      setMode('view')
      toast.success('Cambios guardados')
    },
    onError: (err) => toast.error(getErrorMessage(err)),
  })
  if (list.error || detail.error) return <p role="alert">{getErrorMessage(list.error || detail.error)}</p>
  if (!list.data || (id && !detail.data)) return <p>Cargando cursos…</p>
  const course = detail.data
  if (!course && (readOnly || report))
    return (
      <div className={card}>
        Aún no tienes cursos.{' '}
        <Link className="text-blue-700" to="/dashboard">
          Ir a Mis cursos
        </Link>
      </div>
    )
  if (!course || (!report && mode !== 'view')) {
    const current = mode === 'edit' ? course : undefined
    return (
      <CourseForm
        key={current?.id || 'new'}
        course={current}
        changed={() => {
          dirty.current = true
        }}
        cancel={
          course
            ? () => {
                if (canLeave()) setMode('view')
              }
            : undefined
        }
        pending={save.isPending}
        submit={(config) => save.mutate(current ? { revision: current.revision, config } : config)}
      />
    )
  }
  return (
    <fieldset disabled={save.isPending} className="min-w-0 space-y-5 text-sm font-medium">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <h1 className="text-2xl font-bold">{report ? 'Reportes académicos' : 'Mis cursos'}</h1>
        {!report && !readOnly && (
          <div className="flex gap-2">
            <button
              className={button}
              onClick={() => {
                if (canLeave()) setMode('edit')
              }}
            >
              Editar curso
            </button>
            <button
              className={primary}
              onClick={() => {
                if (canLeave()) setMode('new')
              }}
            >
              + Nuevo curso
            </button>
          </div>
        )}
      </div>
      <label className="block print:hidden">
        Curso
        <select
          className={field}
          value={id}
          onChange={(e) => {
            if (canLeave()) select(e.target.value)
          }}
        >
          {list.data.map((c) => (
            <option key={c.id} value={c.id}>
              {c.config.name}
            </option>
          ))}
        </select>
      </label>
      <Workbook
        canLeave={canLeave}
        changed={() => {
          dirty.current = true
        }}
        key={id}
        course={course}
        report={report}
        readOnly={readOnly}
        save={(data) => save.mutate({ revision: course.revision, ...data })}
      />
    </fieldset>
  )
}

function Workbook({
  course,
  report,
  readOnly,
  save,
  canLeave,
  changed,
}: {
  canLeave: () => boolean
  changed: () => void
  course: Course
  report: boolean
  readOnly: boolean
  save: (data: object) => void
}) {
  const [period, setPeriod] = useState(0)
  const [subject, setSubject] = useState(0)
  const { config, entries } = course
  const filtered = entries.filter((e) => e.period === period && e.subject === subject)
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 print:hidden">
        <label>
          Materia
          <select
            className={field}
            value={subject}
            onChange={(e) => {
              if (canLeave()) setSubject(+e.target.value)
            }}
          >
            {config.subjects.map((s, i) => (
              <option key={s} value={i}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          Período
          <select
            className={field}
            value={period}
            onChange={(e) => {
              if (canLeave()) setPeriod(+e.target.value)
            }}
          >
            {config.periods.map((s, i) => (
              <option key={s} value={i}>
                {s}
              </option>
            ))}
          </select>
        </label>
      </div>
      {report ? (
        <Report config={config} entries={filtered} subject={subject} period={period} />
      ) : (
        <Register
          canLeave={canLeave}
          changed={changed}
          key={period + '-' + subject}
          config={config}
          entries={filtered}
          readOnly={readOnly}
          revision={course.revision}
          save={(data) => save({ period, subject, ...data })}
        />
      )}
    </>
  )
}

function CourseForm({
  course,
  cancel,
  pending,
  submit,
  changed,
}: {
  changed: () => void
  course?: Course
  cancel?: () => void
  pending: boolean
  submit: (config: Config) => void
}) {
  const c = course?.config
  const locked = !!course?.entries.length
  const [periods, setPeriods] = useState(c?.periods.join(', ') ?? 'Curso completo')
  function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const split = (name: string, separator: string) =>
      String(data.get(name))
        .split(separator)
        .map((s) => s.trim())
        .filter(Boolean)
    submit({
      name: String(data.get('name')),
      scale: Number(data.get('scale') ?? c?.scale),
      subjects: split('subjects', ','),
      periods: split('periods', ','),
      students: split('students', '\n'),
    })
  }
  return (
    <form onChange={changed} onSubmit={send} className={card + ' mx-auto max-w-2xl'}>
      <fieldset disabled={pending} className="min-w-0 space-y-4 text-sm font-medium">
        <h1 className="text-2xl font-bold">
          {c ? 'Editar curso' : cancel ? 'Nuevo curso' : 'Crea tu primer curso'}
        </h1>
        {locked && (
          <p className="rounded-lg bg-blue-50 p-3">
            Para conservar tus registros, agrega estudiantes, materias o períodos al final de cada lista.
            Conserva los nombres y el orden actuales.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-[2fr_1fr]">
          <label>
            Nombre del curso
            <input
              className={field}
              name="name"
              required
              maxLength={120}
              defaultValue={c?.name}
              placeholder="Inglés de los sábados"
            />
          </label>
          <label>
            Escala de notas
            <select
              className={field}
              name="scale"
              disabled={locked}
              defaultValue={c?.scale ?? 10}
            >
              {[5, 10, 100].map((n) => (
                <option key={n} value={n}>
                  0 a {n}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="block">
          Materias separadas por coma
          <input
            className={field}
            name="subjects"
            required
            defaultValue={c?.subjects.join(', ')}
            placeholder="Conversación, Escritura"
          />
        </label>
        <label className="block">
          Períodos separados por coma
          <input
            className={field}
            name="periods"
            required
            value={periods}
            onChange={(e) => setPeriods(e.target.value)}
          />
        </label>
        {!locked && (
          <div className="flex flex-wrap gap-2">
            {['Curso completo', 'Semestre', 'Trimestre', 'Período'].map((p, i) => (
              <button
                key={p}
                type="button"
                className={button}
                onClick={() => {
                  changed()
                  setPeriods(i ? Array.from({ length: i + 1 }, (_, j) => p + ' ' + (j + 1)).join(', ') : p)
                }}
              >
                {i ? i + 1 + ' ' + p.toLowerCase() + 's' : p}
              </button>
            ))}
          </div>
        )}
        <label className="block">
          Estudiantes · un nombre por línea
          <textarea
            className={field}
            rows={6}
            name="students"
            required
            defaultValue={c?.students.join('\n')}
            placeholder="Pega aquí tu lista desde Excel"
          />
        </label>
        <div className="flex gap-3">
          <button className={primary}>{c ? 'Guardar cambios' : 'Crear curso'}</button>
          {cancel && (
            <button type="button" className={button} onClick={cancel}>
              Cancelar
            </button>
          )}
        </div>
      </fieldset>
    </form>
  )
}
