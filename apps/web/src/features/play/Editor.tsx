import { useState } from 'react'
import {
  Check,
  ChevronDown,
  ClipboardPaste,
  Copy,
  ExternalLink,
  Lightbulb,
  Plus,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { ControllerArt } from './PlayArt'
import { Bank, bankSchema, empty, importQuestions, promptFor } from './content'
export function Editor({
  initial,
  account = false,
  saving = false,
  save,
  cancel,
}: {
  account?: boolean
  saving?: boolean
  initial: Bank
  save: (bank: Bank) => void
  cancel: () => void
}) {
  const [bank, set] = useState(() => ({
    ...initial,
    items: initial.items.map((q) => (q.options.length ? q : { ...q, options: empty().options })),
  }))
  const [raw, paste] = useState('')
  const [message, report] = useState('')
  const [prompt, show] = useState('')
  const update = (index: number, q: Bank['items'][number]) =>
    set({ ...bank, items: bank.items.map((v, i) => (i === index ? q : v)) })
  return (
    <section className="play-editor" aria-busy={saving}>
      <div className="play-banner editor-heading">
        <ControllerArt />
        <div className="editor-count">
          {bank.items.length} {bank.items.length === 1 ? 'pregunta' : 'preguntas'} de 30
        </div>
        <h2>Preparar preguntas</h2>
        <label htmlFor="play-bank-title">Tema y grado</label>
        <input
          id="play-bank-title"
          aria-label="Tema y grado"
          placeholder="Tema y grado, por ejemplo, Fracciones · 5.º"
          maxLength={90}
          value={bank.title}
          onChange={(e) => set({ ...bank, title: e.target.value })}
        />
      </div>
      <details className="play-import">
        <summary>
          <Sparkles size={21} />
          <span>Importar desde ChatGPT o pegar JSON</span>
          <ChevronDown size={20} />
        </summary>
        <div className="import-tools">
          <p>
            Escribe el tema arriba. Copia la instrucción, úsala en ChatGPT y pega aquí la respuesta. Evita
            incluir datos personales.
          </p>
          <button
            disabled={!bank.title.trim()}
            onClick={async () => {
              const text = promptFor(bank.title)
              try {
                await navigator.clipboard.writeText(text)
                report('Instrucción copiada.')
              } catch {
                show(text)
              }
            }}
          >
            <Copy size={16} /> Copiar instrucción
          </button>{' '}
          <a href="https://chatgpt.com/" target="_blank" rel="noreferrer">
            Abrir ChatGPT <ExternalLink size={16} />
          </a>
          {prompt && <textarea readOnly onFocus={(e) => e.target.select()} value={prompt} />}
          <textarea
            placeholder="Pega la respuesta completa de ChatGPT o el JSON"
            value={raw}
            onChange={(e) => {
              paste(e.target.value)
              report('')
            }}
          />
          <button
            onClick={() => {
              try {
                const imported = importQuestions(raw)
                set(imported)
                paste(JSON.stringify(imported, null, 2))
                report('Importación lista. Revisa las respuestas antes de guardar.')
              } catch (error) {
                report(error instanceof Error ? error.message : 'No se pudo importar el banco.')
              }
            }}
          >
            <ClipboardPaste size={17} /> Reemplazar borrador con la importación
          </button>
          <p role="status">{message}</p>
        </div>
      </details>
      {bank.items.map((q, i) => (
        <fieldset key={i} className="question-card">
          <legend>Pregunta {i + 1}</legend>
          <textarea
            className="question-text"
            aria-label={'Pregunta ' + (i + 1)}
            rows={2}
            maxLength={300}
            placeholder="Escribe la pregunta"
            value={q.text}
            onChange={(e) => update(i, { ...q, text: e.target.value })}
          />
          <p>Pulsa la letra de la respuesta correcta.</p>
          <div className="editor-options">
            {q.options.map((s, j) => (
              <div key={j} className="answer-card" data-selected={q.answer === j}>
                <button
                  type="button"
                  aria-label={'Marcar ' + 'ABCD'[j] + ' como correcta'}
                  aria-pressed={q.answer === j}
                  onClick={() => update(i, { ...q, answer: j })}
                >
                  {'ABCD'[j]}
                </button>
                <input
                  maxLength={150}
                  aria-label={'Opción ' + 'ABCD'[j]}
                  placeholder={'Opción ' + 'ABCD'[j]}
                  value={s}
                  onChange={(e) =>
                    update(i, { ...q, options: q.options.map((v, k) => (k === j ? e.target.value : v)) })
                  }
                />
                {q.answer === j && (
                  <span className="correct-mark" title="Respuesta correcta">
                    <Check size={17} strokeWidth={3} />
                  </span>
                )}
              </div>
            ))}
          </div>
          <div className="answer-note">
            <Lightbulb size={20} />
            <input
              placeholder="Explicación opcional"
              maxLength={300}
              value={q.note}
              onChange={(e) => update(i, { ...q, note: e.target.value })}
            />
          </div>
          {bank.items.length > 1 && (
            <button
              className="question-remove"
              onClick={() => set({ ...bank, items: bank.items.filter((_, j) => j !== i) })}
            >
              <Trash2 size={15} /> Quitar pregunta
            </button>
          )}
        </fieldset>
      ))}
      <div className="editor-actions">
        {bank.items.length < 30 && (
          <button onClick={() => set({ ...bank, items: [...bank.items, empty()] })}>
            <Plus size={17} /> Otra pregunta
          </button>
        )}
        <button
          disabled={saving}
          className="primary"
          onClick={() => {
            const result = bankSchema.safeParse(bank)
            if (result.success) save(result.data)
            else {
              const i = result.error.issues[0].path[1]
              alert(
                typeof i === 'number'
                  ? 'Revisa la pregunta ' + (i + 1) + ' y sus cuatro opciones.'
                  : 'Escribe un título.',
              )
            }
          }}
        >
          <Save size={17} />{' '}
          {saving ? 'Guardando…' : account ? 'Guardar en mi cuenta' : 'Guardar en este dispositivo'}
        </button>
        <button disabled={saving} onClick={cancel}>
          Cancelar
        </button>
      </div>
    </section>
  )
}
