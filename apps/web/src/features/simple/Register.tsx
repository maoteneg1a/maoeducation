import { useState } from 'react'
import { todayLocalISO } from '@/shared/lib/utils'
import { button, card, field, primary, type Config, type Entry } from './model'

type Props = {
  canLeave: () => boolean
  changed: () => void
  config: Config
  entries: Entry[]
  readOnly: boolean
  revision: number
  save: (data: object) => void
}
const states = [
  ['P', 'Presente', 'bg-emerald-700'],
  ['A', 'Ausente', 'bg-red-700'],
  ['T', 'Tarde', 'bg-amber-700'],
]

export function Register(props: Props) {
  const [grades, setGrades] = useState(false)
  const [date, setDate] = useState(todayLocalISO)
  const [activityId, setActivity] = useState('')
  const options = props.entries.filter((e) => !!e.activity === grades)
  const saved = options.find((e) => (grades ? e.id === activityId : e.day === date))
  return (
    <section className={card}>
      <div className="mb-4 flex gap-1 rounded-xl bg-slate-100 p-1">
        {['Asistencia', 'Notas'].map((label, i) => (
          <button
            key={label}
            aria-pressed={grades === !!i}
            className="flex-1 rounded-lg py-2 font-bold aria-pressed:bg-white aria-pressed:text-blue-700 aria-pressed:shadow-sm"
            onClick={() => {
              if (grades !== !!i && props.canLeave()) setGrades(!!i)
            }}
          >
            {label}
          </button>
        ))}
      </div>
      {(grades || options.length > 0) && (
        <label className="mb-3 block">
          {grades ? 'Actividad' : 'Listas guardadas'}
          <select
            className={field}
            value={saved?.id ?? ''}
            onChange={(e) => {
              if (!props.canLeave()) return
              if (grades) setActivity(e.target.value)
              else setDate(options.find((o) => o.id === e.target.value)?.day ?? todayLocalISO())
            }}
          >
            <option value="">{grades ? 'Nueva actividad' : 'Elegir fecha'}</option>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {o.activity} {o.day}
              </option>
            ))}
          </select>
        </label>
      )}
      <Sheet
        key={[grades, date, saved?.id, props.revision].join('-')}
        {...props}
        grades={grades}
        saved={saved}
        date={date}
        setDate={setDate}
      />
    </section>
  )
}

function Sheet({
  changed,
  canLeave,
  config,
  entries,
  readOnly,
  save,
  grades,
  saved,
  date,
  setDate,
}: Props & {
  grades: boolean
  saved?: Entry
  date: string
  setDate: (s: string) => void
}) {
  const [name, setName] = useState(saved?.activity ?? '')
  const [day, setDay] = useState(saved?.day ?? todayLocalISO())
  const [values, setValues] = useState(() => config.students.map((_, i) => String(saved?.marks[i] ?? '')))
  const duplicate =
    grades &&
    !saved &&
    entries.some((e) => e.activity && e.day === day && e.activity.toLowerCase() === name.trim().toLowerCase())
  const set = (i: number, value: string) => {
    changed()
    setValues((old) => old.map((v, j) => (j === i ? value : v)))
  }
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (duplicate || readOnly || (grades && !name.trim())) return
        save({
          day: grades ? day : date,
          activity: name.trim(),
          marks: values.map((v) => (v === '' ? null : grades ? Number(v) : v)),
        })
      }}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <label className="min-w-0">
          Fecha
          <input
            type="date"
            required
            disabled={grades && !!saved}
            className={field}
            value={grades ? day : date}
            onChange={(e) => {
              if (grades) setDay(e.target.value)
              else if (canLeave()) setDate(e.target.value)
            }}
          />
        </label>
        {grades ? (
          <label className="min-w-0 flex-1 basis-52">
            Nombre de la actividad
            <input
              required
              maxLength={120}
              className={field}
              value={name}
              disabled={!!saved}
              onChange={(e) => {
                changed()
                setName(e.target.value)
              }}
              placeholder="Ej. Taller 1"
            />
          </label>
        ) : (
          !readOnly && (
            <button
              type="button"
              className={button}
              onClick={() => {
                changed()
                setValues(values.map((v) => v || 'P'))
              }}
            >
              Marcar pendientes como presentes
            </button>
          )
        )}
      </div>
      {duplicate && (
        <p role="alert" className="mt-3 text-red-700">
          Ya existe esta actividad. Selecciónala en la lista para editarla.
        </p>
      )}
      <p className="my-4 text-slate-600">
        {grades
          ? 'Notas de 0 a ' + config.scale + ' · Deja en blanco las pendientes.'
          : 'P = Presente · A = Ausente · T = Tarde'}
      </p>
      <fieldset disabled={readOnly || duplicate} className="min-w-0 divide-y">
        {config.students.map((student, i) => (
          <div key={student} className="flex items-center justify-between gap-2 py-2">
            <span className="break-words [overflow-wrap:anywhere]">{student}</span>
            {grades ? (
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min={0}
                max={config.scale}
                aria-label={student}
                className="w-24 rounded-lg border p-2 text-center text-base"
                value={values[i]}
                onChange={(e) => set(i, e.target.value)}
              />
            ) : (
              <div className="flex gap-1">
                {states.map(([code, label, color]) => (
                  <button
                    type="button"
                    key={code}
                    aria-label={student + ' ' + label}
                    aria-pressed={values[i] === code}
                    title={label}
                    className={
                      'h-10 w-10 rounded-lg border font-bold ' +
                      (values[i] === code ? color + ' text-white' : 'bg-white')
                    }
                    onClick={() => set(i, values[i] === code ? '' : code)}
                  >
                    {code}
                  </button>
                ))}
              </div>
            )}
          </div>
        ))}
        {!readOnly && (
          <div className="sticky bottom-0 flex items-center justify-between gap-2 bg-white py-3">
            <span>
              {values.filter(Boolean).length} de {values.length}
            </span>
            <button
              className={primary}
              disabled={(!saved && !values.some(Boolean)) || (grades && !name.trim())}
            >
              Guardar {grades ? 'notas' : 'asistencia'}
            </button>
          </div>
        )}
      </fieldset>
    </form>
  )
}
