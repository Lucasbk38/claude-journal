export type Task = {
  title: string
  detail?: string
  /** Time spent on a finished task, or expected for one to come. */
  minutes?: number
  tokens?: number
}
export type Need = { title: string; detail?: string; kind: 'answer' | 'do' }
export type Running = Task & { percent?: number }
/** What they asked, and the answer: kept until they check it off. */
export type Answer = { title: string; detail?: string; at: number }
/** `id`: the reply of the transcript it links to, when it came from one. */
export type Done = Task & { at: number; id?: string }
export type Board = { needs: Need[]; done: Done[]; doing: Running[]; next: Task[]; at: number; answers?: Answer[] }
/** `leftAt`: when the window lost the focus; `since`: from when a finished task counts as new. */
export type Presence = { leftAt: number | null; since: number; awayMs: number }

declare module 'claude-code' {
  interface PluginState {
    journal: { board: Shaped<Board>; asking: Shaped<string[]>; presence: Shaped<Presence>; isLong: Shaped<boolean>; page: Shaped<number> }
  }
}
