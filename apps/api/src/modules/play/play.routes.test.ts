import Fastify from 'fastify'
import { describe, it, expect, afterAll } from 'vitest'
import play from './play.routes'
const app = Fastify()
app.register(play)
afterAll(() => app.close())
const question = { text: 'Dos más dos', options: ['1', '2', '3', '4'] }
const view = {
  title: 'Sumas',
  game: 'race',
  teams: [
    { name: 'A', score: 0 },
    { name: 'B', score: 0 },
  ],
  total: 1,
  used: [0],
  phase: 'question',
  points: 100,
  question,
}
describe('Auleka Play', () => {
  it('projects only aggregate badges at the end', async () => {
    const payload = { ...view, phase: 'end', question: undefined, badgeCounts: [1, 0, 2, 3] }
    const response = await app.inject({ url: '/play', method: 'POST', payload })
    expect(response.statusCode).toBe(200)
    expect((await app.inject({ url: '/play/' + response.json().code })).json().badgeCounts).toEqual(
      payload.badgeCounts,
    )
    for (const extra of [
      { phase: 'question' },
      { badgeCounts: ['Ana', 0, 0, 0] },
      { badgeCounts: [-1, 0, 0, 0] },
    ]) {
      expect(
        (await app.inject({ url: '/play', method: 'POST', payload: { ...payload, ...extra } })).statusCode,
      ).toBe(400)
    }
  })
  it('rejects questions without options', async () => {
    const payload = { ...view, question: { ...question, options: [] } }
    expect((await app.inject({ url: '/play', method: 'POST', payload })).statusCode).toBe(400)
  })
  it.each([1, 7, 12, 300])('projects %i teams and a multiple-choice question', async (count) => {
    const payload = {
      ...view,
      teams: Array.from({ length: count }, (_, i) => ({ name: 'Equipo ' + (i + 1), score: 0 })),
      question,
    }
    const response = await app.inject({ url: '/play', method: 'POST', payload })
    expect(response.statusCode).toBe(200)
    const screen = await app.inject({ url: '/play/' + response.json().code, method: 'GET' })
    expect(screen.json()).toEqual(payload)
  })
  it.each([0, 301])('rejects invalid team count %i', async (count) => {
    const payload = { ...view, teams: Array.from({ length: count }, () => view.teams[0]) }
    expect((await app.inject({ url: '/play', method: 'POST', payload })).statusCode).toBe(400)
  })
  it('shows only distinct incorrect options after revealing the answer', async () => {
    const answer = { ...view, phase: 'answer', question: { ...question, answer: 3 }, wrongOptions: [0, 2] }
    const response = await app.inject({ url: '/play', method: 'POST', payload: answer })
    expect(response.statusCode).toBe(200)
    expect((await app.inject('/play/' + response.json().code)).json()).toEqual(answer)
    for (const payload of [
      { ...view, wrongOptions: [1] },
      { ...answer, wrongOptions: [3] },
      { ...answer, wrongOptions: [1, 1] },
      { ...answer, wrongOptions: ['Ana'] },
    ]) {
      expect((await app.inject({ url: '/play', method: 'POST', payload })).statusCode).toBe(400)
    }
  })
  it('rejects a leaked key or private note before reveal', async () => {
    for (const extra of [{ answer: 3 }, { note: '4' }, { bank: [] }]) {
      expect(
        (
          await app.inject({
            url: '/play',
            method: 'POST',
            payload: { ...view, question: { ...question, ...extra } },
          })
        ).statusCode,
      ).toBe(400)
    }
  })
  it('separates display and teacher, ignores stale updates and closes the room', async () => {
    const { code, secret } = (await app.inject({ url: '/play', method: 'POST', payload: view })).json()
    const url = '/play/' + code
    const read = () => app.inject({ url, method: 'GET' })
    const send = (revision: number, frame: unknown, token = secret) =>
      app.inject({
        url,
        method: 'POST',
        headers: { authorization: 'Bearer ' + token },
        payload: { revision, view: frame },
      })
    expect((await read()).json()).toEqual(view)
    expect((await send(1, null, code)).statusCode).toBe(403)
    const answer = { ...view, phase: 'answer', question: { ...question, answer: 3 } }
    expect((await send(2, answer)).statusCode).toBe(204)
    await send(1, view)
    expect((await read()).json()).toEqual(answer)
    await send(3, null)
    expect((await read()).statusCode).toBe(404)
  })
})
