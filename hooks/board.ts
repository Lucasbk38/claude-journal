import type { Answer, Board, Done, Need, Presence, Running, Task } from '../types'

export const START: Board = { needs: [], done: [], doing: [], next: [], at: 0 }
export const NOBODY: Presence = { leftAt: null, since: 0, awayMs: 0 }

const KEPT = 80
const AWAY = 10 * 60_000

type Fields = Record<string, unknown>

const text = (value: unknown, most: number): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim().slice(0, most) : undefined

const amount = (value: unknown): number | undefined =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : undefined

/** The entries of a list the model gave that can be drawn; null when it gave no list. */
const entries = <T>(list: unknown, make: (fields: Fields, title: string) => T): T[] | null =>
  !Array.isArray(list) ? null : list.flatMap(one => {
    const title = one && typeof one === 'object' ? text((one as Fields).title, 200) : undefined

    return title ? [make(one as Fields, title)] : []
  })

const task = (fields: Fields, title: string): Task => {
  const made: Task = { title }
  const detail = text(fields.detail, 600)
  const minutes = amount(fields.minutes)
  const tokens = amount(fields.tokens)

  if (detail) made.detail = detail
  if (minutes !== undefined) made.minutes = minutes
  if (tokens !== undefined) made.tokens = tokens

  return made
}

const need = (fields: Fields, title: string): Need =>
  ({ ...task(fields, title), kind: fields.kind === 'do' ? 'do' : 'answer' })

const running = (fields: Fields, title: string): Running => {
  const percent = amount(fields.percent)

  return percent === undefined ? task(fields, title) : { ...task(fields, title), percent: Math.min(100, percent) }
}

const withDone = (done: readonly Done[], more: Done[]): Done[] =>
  [...more.filter(one => !done.some(old => old.title === one.title)).reverse(), ...done].slice(0, KEPT)

const ANSWER = 1500

/** New answers first; one to the same question replaces the old one. */
const answered = (old: readonly Answer[], more: Answer[]): Answer[] =>
  [...[...more].reverse(), ...old.filter(one => !more.some(two => two.title === one.title))].slice(0, KEPT)

export const checked = (board: Board, title?: string): Board =>
  ({ ...board, answers: title === undefined ? [] : (board.answers ?? []).filter(one => one.title !== title) })

export const applied = (board: Board, input: Fields, now: number): Board => ({
  needs: entries(input.needs, need) ?? board.needs,
  doing: entries(input.doing, running) ?? board.doing,
  next: entries(input.next, task) ?? board.next,
  done: withDone(board.done, (entries(input.done, task) ?? []).map(one => ({ ...one, at: now }))),
  answers: answered(board.answers ?? [], entries(input.answers, (fields, title): Answer => {
    const detail = text(fields.detail, ANSWER)

    return detail ? { title, detail, at: now } : { title, at: now }
  }) ?? []),
  at: now,
})

const firstLine = (body: string): string =>
  (body.split('\n').find(line => /[\p{L}\p{N}]/u.test(line)) ?? '').replace(/^[#>\s-]+/, '').replace(/\*\*|`/g, '').trim()

/** A turn ended without a word on the board: its closing reply stands for what it did. */
export const closedBy = (board: Board, id: string, reply: string, now: number): Board => {
  const title = firstLine(reply)

  return !title || title === 'No response requested.' ? board
    : { ...board, done: withDone(board.done, [{ title: title.slice(0, 200), at: now, id }]) }
}

export const leave = (presence: Presence, now: number): Presence =>
  presence.leftAt === null ? { ...presence, leftAt: now } : presence

export const comeBack = (presence: Presence, now: number): { presence: Presence; isBack: boolean } => {
  if (presence.leftAt === null)
    return { presence, isBack: false }

  const awayMs = now - presence.leftAt

  return awayMs < AWAY
    ? { presence: { ...presence, leftAt: null }, isBack: false }
    : { presence: { leftAt: null, since: presence.leftAt, awayMs }, isBack: true }
}

export const duration = (minutes: number): string => {
  const whole = Math.round(minutes)

  return whole < 1 ? '<1 min' : whole < 60 ? `${whole} min` : `${Math.floor(whole / 60)} h ${String(whole % 60).padStart(2, '0')}`
}

export const count = (tokens: number): string =>
  tokens < 1000 ? String(Math.round(tokens)) : tokens < 1e6 ? `${Math.round(tokens / 1000)}k` : `${(tokens / 1e6).toFixed(1)}M`

/** "12 min · 41k tokens", or nothing. */
export const cost = (one: Task, about = ''): string =>
  [one.minutes !== undefined && about + duration(one.minutes), one.tokens !== undefined && about + count(one.tokens) + ' tokens'].filter(Boolean).join(' · ')
