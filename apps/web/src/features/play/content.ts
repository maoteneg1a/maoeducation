import { z } from 'zod'

const line = (length: number) => z.string().trim().min(1).max(length)
const question = z
  .object({
    text: line(300),
    options: z.array(line(150)).max(4),
    answer: z.number().int().min(0).max(3),
    note: z.string().trim().max(300).default(''),
  })
  .refine((q) =>
    q.options.length === 0
      ? q.answer === 0 && !!q.note
      : new Set(q.options.map((s) => s.toLowerCase())).size === 4,
  )
export const bankSchema = z.object({ title: line(90), items: z.array(question).min(1).max(30) })
export type Bank = z.infer<typeof bankSchema>
export const empty = () => ({ text: '', options: ['', '', '', ''], answer: 0, note: '' })
export const key = 'auleka.play.banks.v1'
export function savedBanks(storageKey = key): Bank[] {
  try {
    return z.array(bankSchema).parse(JSON.parse(localStorage.getItem(storageKey) ?? '[]'))
  } catch {
    return []
  }
}
function parseClipboard(value: string): unknown {
  // La copia del mensaje completo puede incluir Markdown, texto y referencias de ChatGPT.
  const clean = value
    .replace(/\uE200cite\uE202[^\uE201\r\n]*\uE201/gu, '')
    .replace(/:contentReference\[oaicite:\d+\]\{index=\d+\}/g, '')
    .replace(/[\u200B\u200E\u200F\u2060\uFEFF]/gu, '')
  const start = clean.indexOf('{')
  const end = clean.lastIndexOf('}')
  if (start < 0 || end < start)
    throw new Error('Pega la respuesta completa de ChatGPT con el banco de preguntas en JSON.')
  const json = clean.slice(start, end + 1)
  try {
    return JSON.parse(json)
  } catch {
    // Conserva las cadenas JSON válidas, incluidas las comillas dentro de las preguntas.
    const repaired = json.replace(/"(?:[^"\\]|\\.)*"|[“”]|[\u00A0\u202F]|,(?=\s*[}\]])/gu, (token) => {
      if (token.startsWith('"')) return token
      if (token === ',') return ''
      return token === '“' || token === '”' ? '"' : ' '
    })
    try {
      return JSON.parse(repaired)
    } catch {
      throw new Error(
        'No se pudo leer el JSON. Copia un solo banco completo, desde la primera { hasta la última }.',
      )
    }
  }
}

export function importQuestions(value: string) {
  const result = bankSchema.safeParse(parseClipboard(value))
  if (result.success) return result.data
  const [field, index, detail] = result.error.issues[0].path
  if (typeof index === 'number') {
    const hint =
      detail === 'answer'
        ? 'La respuesta correcta debe ser un número de 0 a 3.'
        : detail === 'text'
          ? 'Revisa el enunciado (1 a 300 caracteres).'
          : detail === 'note'
            ? 'La explicación admite hasta 300 caracteres.'
            : 'Usa cuatro opciones distintas de hasta 150 caracteres o un reto oral con criterio.'
    throw new Error('Pregunta ' + (index + 1) + '. ' + hint)
  }
  throw new Error(
    field === 'title'
      ? 'El banco necesita un título de 1 a 90 caracteres en «title».'
      : 'El banco debe incluir entre 1 y 30 preguntas en «items».',
  )
}
export const promptFor = (title: string) =>
  `Crea 8 preguntas para una clase sobre ${title}. Devuelve solo JSON válido en un único bloque de código json, con comillas dobles rectas, sin referencias ni texto adicional. Usa este formato: {"title":"Tema y grado","items":[{"text":"Pregunta","options":["A","B","C","D"],"answer":0,"note":"Explicación breve"}]}. Cada pregunta debe tener cuatro opciones distintas y una única respuesta correcta. answer es el índice de la correcta desde 0 hasta 3. Varía su posición. Máximo 90 caracteres para el título, 300 para cada pregunta y explicación y 150 por opción.`
export const samples: Bank[] = [
  {
    title: 'Exploradores del sistema solar',
    items: [
      {
        text: '¿Cuál es el planeta más grande del sistema solar?',
        options: ['Marte', 'Júpiter', 'Venus', 'Saturno'],
        answer: 1,
        note: 'Júpiter tiene un diámetro unas once veces mayor que el de la Tierra.',
      },
      {
        text: '¿Qué movimiento de la Tierra produce el día y la noche?',
        options: ['Traslación', 'Precesión', 'Rotación', 'Nutación'],
        answer: 2,
        note: 'Al girar sobre su eje, la Tierra expone diferentes zonas a la luz del Sol.',
      },
      {
        text: '¿Cuál es el planeta más cercano al Sol?',
        options: ['Mercurio', 'Tierra', 'Marte', 'Venus'],
        answer: 0,
        note: 'Mercurio tarda unos 88 días terrestres en dar una vuelta al Sol.',
      },
      {
        text: '¿Por qué vemos brillar la Luna?',
        options: ['Tiene fuego', 'Es una estrella', 'Emite luz propia', 'Refleja luz solar'],
        answer: 3,
        note: 'La superficie lunar refleja parte de la luz que recibe del Sol.',
      },
      {
        text: '¿Qué planeta es conocido como el planeta rojo?',
        options: ['Venus', 'Marte', 'Urano', 'Neptuno'],
        answer: 1,
        note: 'El óxido de hierro del polvo marciano le da su color rojizo.',
      },
    ],
  },
  {
    title: 'Fracciones en la cocina',
    items: [
      {
        text: 'Cortas una pizza en 8 partes iguales y comes 2. ¿Qué fracción comiste?',
        options: ['1/2', '1/8', '1/4', '3/4'],
        answer: 2,
        note: '2/8 se simplifica dividiendo ambos términos para 2.',
      },
      {
        text: '¿Cuántos cuartos de taza llenan una taza?',
        options: ['4', '3', '2', '8'],
        answer: 0,
        note: 'Cuatro veces 1/4 forman una unidad.',
      },
      {
        text: '¿Cuánto es media docena de huevos?',
        options: ['3', '4', '5', '6'],
        answer: 3,
        note: 'Una docena tiene 12 unidades. Su mitad es 6.',
      },
      {
        text: 'Queda 1/3 de un pastel y se añade otro 1/3 del mismo tamaño. ¿Cuánto hay?',
        options: ['1/6', '2/3', '2/6', '1/3'],
        answer: 1,
        note: 'Al sumar tercios se conserva el denominador.',
      },
      {
        text: 'De 20 fresas, un cuarto va al jugo. ¿Cuántas quedan?',
        options: ['5', '10', '15', '16'],
        answer: 2,
        note: 'Un cuarto de 20 son 5. Quedan 20 menos 5.',
      },
    ],
  },
]

// Retos orales reutilizables. El docente valora la explicación, sin una clave ficticia.
export function topicBank(topic: string): Bank {
  const title = topic.trim().slice(0, 90)
  return {
    title,
    items: [
      [
        'Explica con tus propias palabras el tema «' + title + '».',
        'Identifica la idea central y usa vocabulario adecuado.',
      ],
      [
        'Propón un ejemplo cotidiano relacionado con «' + title + '».',
        'Explica de forma concreta cómo se relacionan el ejemplo y el tema.',
      ],
      [
        '¿Qué error podría cometer alguien al aprender «' + title + '»? Corrígelo.',
        'Reconoce la confusión y justifica la corrección.',
      ],
      [
        '¿Cómo representarías «' + title + '» sin usar palabras?',
        'El dibujo o gesto muestra una característica clave del tema.',
      ],
      [
        'Formula una pregunta sobre «' + title + '» para otro equipo y explica tu respuesta.',
        'La pregunta se relaciona con el tema y la respuesta tiene una justificación.',
      ],
    ].map(([text, note]) => ({ text, note, options: [], answer: 0 })),
  }
}
