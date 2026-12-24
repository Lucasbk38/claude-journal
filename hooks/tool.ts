const list = (about: string, more: Record<string, unknown> = {}) => ({
  type: 'array', description: about,
  items: {
    type: 'object', required: ['title'],
    properties: { title: { type: 'string' }, detail: { type: 'string' }, minutes: { type: 'number' }, tokens: { type: 'number' }, ...more },
  },
})

/** What the model reads: short, since every session carries it. */
export const BOARD = {
  name: 'board',
  title: 'Journal',
  isDeferred: false as const,
  description: 'Updates the Journal pane the person reads when they come back. Call it when a task of several steps starts or ends, when you need something from them, and before a long wait; not for one-step requests. '
    + 'Plain words about results, never commands or file names; a code example goes in a fenced block naming its language, in `detail`. A list you give replaces the old one, except `done` and `answers`, which are added to. '
    + 'Whenever they asked a question, put its answer in `answers` too: they check it off once read. '
    + '`minutes` and `tokens` are what a finished task took, or an estimate for one to come: only when you have a basis.',
  inputSchema: {
    type: 'object',
    properties: {
      needs: list('What only they can answer or do, most urgent first; [] once nothing is left', { kind: { type: 'string', enum: ['answer', 'do'] } }),
      answers: list('Their questions you answered: `title` the question in a few words, `detail` the answer in one to three sentences'),
      done: list('What was finished since the last call'),
      doing: list('What is running now', { percent: { type: 'number' } }),
      next: list('What comes after, in order'),
    },
  },
}
