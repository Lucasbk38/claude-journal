import { expect, test } from 'claude-code/testing'

import { applied, closedBy, comeBack, count, duration, leave, NOBODY, START } from '../hooks/board'

const MIN = 60_000

test('needs, doing and next are replaced, done is added to once', () => {
  const one = applied(START, { needs: [{ title: 'Pick a name', kind: 'answer' }], done: [{ title: 'A' }], next: [{ title: 'B' }] }, 5)
  const two = applied(one, { needs: [], done: [{ title: 'A' }, { title: 'C', minutes: 3 }] }, 9)

  expect(two.needs.length).toBe(0)
  expect(two.next.map(t => t.title).join()).toBe('B')
  expect(two.done.map(t => t.title + t.at).join()).toBe('C9,A5')
})

test('a malformed entry is dropped, not drawn', () => {
  const board = applied(START, { needs: [{ title: '' }, 'x', { title: 'Do it', kind: 'odd' }], doing: 'none', done: [{ title: 'D', minutes: 'soon' }] }, 1)

  expect(board.needs.map(n => n.title + n.kind).join()).toBe('Do itanswer')
  expect(board.doing.length).toBe(0)
  expect(board.done[0]?.minutes === undefined).toBe(true)
})

test('a turn that did not fill the board leaves its reply as done', () => {
  expect(closedBy(START, 'a1', '**Fixed the bug.** It works.', 7).done[0]?.title).toBe('Fixed the bug. It works.')
  expect(closedBy(START, 'a1', 'No response requested.', 7).done.length).toBe(0)
})

test('coming back counts only after a real absence', () => {
  const left = leave(NOBODY, 1000)

  expect(comeBack(left, 1000 + 2 * MIN).isBack).toBe(false)
  const back = comeBack(left, 1000 + 40 * MIN)
  expect(back.isBack).toBe(true)
  expect(back.presence.since).toBe(1000)
  expect(leave(left, 5000).leftAt).toBe(1000)
})

test('times and tokens are short', () => {
  expect([duration(0.4), duration(7), duration(130)].join()).toBe('<1 min,7 min,2 h 10')
  expect([count(900), count(41_300), count(2_450_000)].join()).toBe('900,41k,2.5M')
})

test('the pane shows the four sections, and opens on return', async ($, on) => {
  let opened = 0
  let now = 1000

  on('clock.now', () => ({ value: now }))
  on('clock.every', () => ({ deny: 'no timer here' }) as never)
  on('ui.panes', () => ({ value: [] }) as never)
  on('agent.list', () => ({ value: [{ id: 'g1', description: 'Review the text', type: 'x', status: 'running', startTime: 0, tokenCount: 5000 }] }) as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000, tokens: 420, percent: 42 }, rateLimits: [{ kind: 'five_hour', percentUsed: 61 }] } }) as never)
  on('command.register', () => ({ value: { command: 'journal' } }))
  on('tool.register', () => ({ value: { tool: 'mcp__journal__board' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.open', () => { opened++; return { value: { isPlaced: true } } })
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.call({ tool: 'mcp__journal__board',
    needs: [{ title: 'Choose the icon', detail: 'round or square', kind: 'answer' }],
    answers: [{ title: 'How to count?', detail: 'With `State`:\n```heat\nlet n = State(0)\n```' }],
    done: [{ title: 'Login works', minutes: 12, tokens: 41_300 }],
    doing: [{ title: 'Tests', percent: 40 }], next: [{ title: 'Publish', minutes: 5 }],
  } as never)
  const ui = await $.ui.mount({
    plugin: 'journal', component: 'Pane', requestId: 'journal', surface: 'terminal',
    props: { title: 'Journal', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as never)

  expect((await ui.find({ type: 'Code' }))?.props).toMatchObject({ source: 'let n = State(0)', language: 'swift' })
  expect(await ui.find({ type: 'Text', text: /^State$/ })).toBeDefined()

  const missing: string[] = []

  for (const text of [/Needs you/, /Choose the icon/, /round or square/, /Login works/, /12 min/, /41k/, /Tests/, /Publish/, /Review the text/, /5k tokens/])
    if (!(await ui.find({ text }))) missing.push(String(text))
  expect(missing.join()).toBe('')
  await ui.unmount()
  expect(opened).toBe(0)
})

test('it fills the window, and counts the context up to the compaction', async ($, on) => {
  const opened: any[] = []

  on('clock.now', () => ({ value: 1000 }))
  on('agent.list', () => ({ value: [] }) as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1_000_000, tokens: 150_000, percent: 15, breakdown: { rawMaxTokens: 300_000 } }, rateLimits: [] } }) as never)
  on('ui.open', (_: any, e: any) => { opened.push(e); return { value: { isPlaced: true } } as never })
  const ui = await $.ui.mount({
    plugin: 'journal', component: 'Pane', requestId: 'journal', surface: 'terminal',
    props: { title: 'Journal', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as never)

  expect(!!(await ui.find({ text: /150k of 300k/ }))).toBe(true)
  await ui.press({ key: 'full' } as never)
  expect(opened.map(o => o.placement).join()).toBe('full')
  await ui.unmount()
})

test('an answer stays until it is checked off', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('agent.list', () => ({ value: [] }) as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000 }, rateLimits: [] } }) as never)
  const tell = (answers: unknown[]) => $.tool.call({ tool: 'mcp__journal__board', answers } as never)

  await tell([{ title: 'Why is it slow?', detail: 'It read the file twice.' }, { title: 'Which port?', detail: '8080' }])
  await tell([{ title: 'Which port?', detail: '9090 now' }])
  const ui = await $.ui.mount({
    plugin: 'journal', component: 'Pane', requestId: 'journal', surface: 'terminal',
    props: { title: 'Journal', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  } as never)
  const has = async (text: RegExp) => !!(await ui.find({ text }))

  expect([await has(/read the file twice/), await has(/9090 now/), await has(/^8080$/)].join()).toBe('true,true,false')
  await ui.press({ key: 'check:Which port?' } as never)
  expect([await has(/read the file twice/), await has(/9090 now/)].join()).toBe('true,false')
  await ui.press({ key: 'check:Why is it slow?' } as never)
  expect([await has(/Answers/), await has(/No answer to read/)].join()).toBe('true,true')
  await ui.unmount()
})

test('while a question waits, the wheel is dead: buttons page through the pane', async ($, on) => {
  on('clock.now', () => ({ value: 1000 }))
  on('agent.list', () => ({ value: [] }) as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000 }, rateLimits: [] } }) as never)
  await $.tool.call({ tool: 'mcp__journal__board', done: Array.from({ length: 12 }, (_, i) => ({ title: `Task ${i + 1}.` })) } as never)
  const mount = (isPromptCovered?: true) => $.ui.mount({
    plugin: 'journal', component: 'Pane', requestId: 'journal', surface: 'terminal',
    props: { title: 'Journal', isFocused: false, isPromptCovered, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 12 }, view: {} },
  } as never)

  const calm = await mount()
  expect(!!(await calm.find({ key: 'down' } as never))).toBe(false)
  await calm.unmount()

  const ui = await mount(true)
  const has = async (text: RegExp) => !!(await ui.find({ text }))

  expect([await has(/Needs you/), await has(/Task 1\./)].join()).toBe('true,true')
  await ui.press({ key: 'down' } as never)
  expect(await has(/Needs you/)).toBe(false)
  for (let i = 0; i < 12 && (await ui.find({ key: 'down' } as never)); i++) await ui.press({ key: 'down' } as never)
  expect(await has(/Task 1\./)).toBe(true)
  for (let i = 0; i < 12 && !(await has(/Needs you/)); i++) await ui.press({ key: 'up' } as never)
  expect(await has(/Needs you/)).toBe(true)
  await ui.unmount()
})

test('the phone gets the whole pane, with no window buttons and no pages', async ($, on) => {
  let opened = 0

  on('clock.now', () => ({ value: 1000 }))
  on('agent.list', () => ({ value: [] }) as never)
  on('session.usage', () => ({ value: { startedAt: 0, context: { window: 1000 }, rateLimits: [] } }) as never)
  on('ui.open', () => { opened++; return { value: { isPlaced: true } } as never })
  on('session.attach', () => ({ clientId: 'phone' }) as never)
  const join = () => $.session.attach({ surface: 'mobile', clientId: 'phone' } as never)

  await join()
  expect(opened).toBe(0)
  await $.tool.call({ tool: 'mcp__journal__board', answers: [{ title: 'Which port?', detail: '8080' }], done: Array.from({ length: 12 }, (_, i) => ({ title: `Task ${i + 1}.` })) } as never)
  await join()
  expect(opened).toBe(1)

  const ui = await $.ui.mount({
    plugin: 'journal', component: 'Pane', requestId: 'journal', surface: 'mobile',
    props: { title: 'Journal', isFocused: false, isPromptCovered: true, bodyColumns: 40, placement: 'inline', scroll: { offset: 0, bodyRows: 12 }, view: {} },
  } as never)
  const has = async (text: RegExp) => !!(await ui.find({ text }))

  expect([await has(/Needs you/), await has(/8080/), await has(/Task 12\./), await has(/full window/)].join()).toBe('true,true,true,false')
  expect(!!(await ui.find({ key: 'down' } as never))).toBe(false)
  await ui.press({ key: 'check:Which port?' } as never)
  expect(await has(/8080/)).toBe(false)
  await ui.unmount()
})
