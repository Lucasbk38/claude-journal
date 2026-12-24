import { atom, read, update } from 'claude-code'
import type { AgentInfo, EngineInterface, Register, RenderElement, SessionUsage } from 'claude-code'

import type { Board, Done, Presence, Task } from '../types'
import { applied, checked, closedBy, comeBack, cost, count, duration, leave, NOBODY, START } from './board'
import { BOARD } from './tool'

const PANE = 'journal'
const TOOL = 'mcp__journal__board'
const SHORT = 12
const AMBER = '#f5a97f', GREEN = '#a6da95', BLUE = '#8aadf4', MAUVE = '#c6a0f6', RED = '#ed8796'
const LIVE = new Set(['pending', 'running', 'waiting'])

const board = atom({ plugin: 'journal', key: 'board' } as const, START, { shape: 'board-1' })
const asking = atom({ plugin: 'journal', key: 'asking' } as const, [] as string[], { shape: 'asking-1' })
const presence = atom({ plugin: 'journal', key: 'presence' } as const, NOBODY, { shape: 'presence-1' })
const page = atom({ plugin: 'journal', key: 'page' } as const, 0, { shape: 'page-1' })
const isLong = atom({ plugin: 'journal', key: 'isLong' } as const, false, { shape: 'long-1' })

// Its width beside the chat is the person's: once they dragged its edge, the engine ignores any width asked for here.
const open = ($: EngineInterface, isFull = false) =>
  $.ui.open({ id: PANE, title: 'Journal', ...(isFull ? { placement: 'full' as const } : {}) })

const WINDOW_FOR = 60_000

let window: { at: number; tokens: number | undefined } | null = null

/** The tokens at which the conversation is compacted, else the model's whole window. Asked once a minute: the engine estimates the whole context for it. */
const limitOf = async ($: EngineInterface, now: number) => {
  if (!window || now - window.at > WINDOW_FOR) {
    const context = (await $.session.usage({ breakdown: 'summary' }).catch(() => null))?.context

    window = { at: now, tokens: context?.breakdown?.rawMaxTokens ?? context?.window }
  }

  return window.tokens
}

const clockTime = (at: number): string => new Date(at).toTimeString().slice(0, 5)

/** Where the pages of `rows` start: the next one down from `from`, the one up, and the last that is needed. */
const pagesOf = (rows: number[], from: number, room: number) => {
  // How many blocks fit from one end of a list: at least one, so a tall block never stops the paging.
  const fit = (list: number[]) => {
    let used = 0, n = 0

    while (n < list.length && used + list[n]! <= room) used += list[n++]!

    return Math.max(1, n)
  }
  const last = Math.max(0, rows.length - fit([...rows].reverse()))
  const at = Math.min(from, last)

  return { at, last, down: Math.min(last, at + fit(rows.slice(at))), up: Math.max(0, at - fit(rows.slice(0, at).reverse())) }
}

const FENCE = /^```(\w*)\n([\s\S]*?)\n```$/m
/** Languages the engine cannot colour, drawn as the closest one it can. */
const CLOSEST: Record<string, string> = { heat: 'swift', ht: 'swift' }

/** A text cut at its fenced code blocks; only these have a language. */
const partsOf = (text: string): { text: string; language?: string }[] => {
  const pieces = text.split(new RegExp(FENCE.source, 'gm'))

  return pieces.flatMap((piece, i) => i % 3 === 1 ? []
    : i % 3 === 2 ? [{ text: piece, language: CLOSEST[pieces[i - 1]!] ?? pieces[i - 1]! }]
      : piece.trim() ? [{ text: piece.trim() }] : [])
}

const questionsOf = (input: unknown): string[] => {
  const list = (input as { questions?: { question?: unknown }[] }).questions

  return Array.isArray(list) ? list.map(one => partsOf(String(one?.question ?? '')).filter(part => part.language === undefined).map(part => part.text).join(' ')).filter(Boolean) : []
}

export const register: Register = on => {
  // Whether this turn already told the board what it did.
  let isTold = false
  let lastReply: { id: string; text: string } | null = null

  on('session.start', async ($, e, next) => {
    const started = await next(e)

    await $.command.register({ name: 'journal', description: 'What Claude needs from you, what is done, running and next' })
    await $.tool.register(BOARD)
    // Agents' times and tokens move without an event of their own.
    $.clock.every(5000, async () => {
      if ((await $.ui.panes()).some(pane => pane.id === PANE && pane.isPlaced))
        $.ui.invalidate('ui.render')
    })

    return started
  })

  on('command.run', { command: 'journal' }, async ($, e) => {
    await open($, e.args.trim().toLowerCase() === 'full')

    return { text: 'Journal opened. Drag its left edge to resize it, /journal full fills the window.' }
  })

  // A phone lists the panes that are open: this one is there as soon as it connects.
  on('session.attach', { surface: 'mobile' }, async ($, e, next) => {
    const attached = await next(e)

    if ((await read($, board)).at) await open($)

    return attached
  })

  on('tool.call', { tool: TOOL }, async ($, e) => {
    const now = await $.clock.now()

    if (!e.agentId) isTold = true
    await update($, board, old => applied(old, e as unknown as Record<string, unknown>, now))

    return { result: 'Journal updated.' }
  })

  // A question on screen is what they are needed for, whoever forgot to say so.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const asked = questionsOf(e)

    await update($, page, () => 0)
    await update($, asking, old => [...old, ...asked])
    try {
      return await next(e)
    } finally {
      await update($, asking, old => old.filter(one => !asked.includes(one)))
    }
  })

  on('session.append', async ($, e, next) => {
    const kept = await next(e)

    if (!e.agentId && e.door === 'response') {
      const text = (e.message.content as readonly { type: string; text?: string }[]).filter(b => b.type === 'text').map(b => b.text ?? '').join('\n')

      if (text.trim()) lastReply = { id: e.uuid, text }
    }

    return kept
  })

  on('turn.complete', async ($, e, next) => {
    const done = await next(e)

    if (e.agentId) return done

    const reply = lastReply

    if (reply && !isTold) {
      const now = await $.clock.now()

      await update($, board, old => closedBy(old, reply.id, reply.text, now))
    }
    isTold = false
    lastReply = null

    return done
  })

  on('state.set', { plugin: 'engine', key: 'focus' }, async ($, e, next) => {
    const told = await next(e)
    const now = await $.clock.now()

    if (e.value === 'blurred') await update($, presence, old => leave(old, now))
    if (e.value !== 'focused') return told

    const back = comeBack(await read($, presence), now)

    await update($, presence, () => back.presence)
    if (back.isBack && (await read($, board)).at + (await read($, asking)).length > 0) await open($)

    return told
  })

  // The pane shows what the call said: its row in the chat is one quiet line.
  on('ui.render', { component: 'ToolUse' }, ($, e, next) => {
    if (e.props.tool !== TOOL || e.props.isExpanded || e.props.isErrored) return next(e)
    const { Text } = $.ui.resolve(e)

    return <Text dimColor>☰ Journal updated</Text>
  })

  // Its result would say the same again on a second row.
  on('ui.render', { component: 'ToolResult' }, ($, e, next) => {
    if (e.props.tool !== TOOL || e.props.isExpanded || e.props.isErrored) return next(e)
    const { Box } = $.ui.resolve(e)

    return <Box />
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const { Box, Text, Button, Progress, Link, Code } = $.ui.resolve(e)
    const now = await $.clock.now()
    const { needs, done, doing, next: later, answers = [] } = await read($, board)
    const asked = await read($, asking)
    const { since, awayMs } = await read($, presence)
    const long = await read($, isLong)
    const agents = (await $.agent.list()).filter(a => !a.parentId && LIVE.has(a.status))
    const usage: SessionUsage | null = await $.session.usage().catch(() => null)
    const used = usage?.context.tokens
    const limit = used === undefined ? undefined : await limitOf($, now)
    const filled = used !== undefined && limit ? Math.min(100, Math.round((used / limit) * 100)) : undefined
    const isNew = (one: Done) => since > 0 && one.at >= since
    const fresh = done.filter(isNew).length
    const shown = long ? done : done.slice(0, Math.max(SHORT, fresh))
    const total = needs.length + asked.length
    const jump = async (id: string) => {
      if ((await $.ui.scroll({ to: { requestId: id }, block: 'start' })).deny)
        $.ui.toast('That reply is no longer loaded in the chat')
    }

    const title = (icon: string, name: string, color: string, n: number) => (
      <Box marginTop={1}><Text bold color={color}>{icon} {name}</Text><Text dimColor>{n ? `  ${n}` : ''}</Text></Box>
    )
    // An https address is a link, whole even when the pane is too narrow to show it on one line.
    const linked = (text: string) => text.split(/(https:\/\/[^\s)]+)/).map(part => (part.startsWith('https://') ? <Link href={part}>{part}</Link> : part))
    // `name` in a sentence takes a colour of its own.
    const words = (text: string) => text.split(/(`[^`\n]+`)/).map(part => (/^`.+`$/.test(part) ? <Text color={BLUE} dimColor={false}>{part.slice(1, -1)}</Text> : linked(part)))
    const details = (text: string, isDim: boolean) => (
      <Box paddingLeft={3} flexDirection="column">
        {partsOf(text).map(part => (part.language === undefined
          ? <Text dimColor={isDim} wrap="wrap">{words(part.text)}</Text>
          : <Code source={part.text} language={part.language} />))}
      </Box>
    )
    const row = (icon: string, color: string, one: Task, right: string, isBold = false) => (
      <Box flexDirection="column">
        <Box>
          <Box width={3} flexShrink={0}><Text color={color}>{icon}</Text></Box>
          <Box flexGrow={1}><Text bold={isBold} wrap="wrap">{one.title}</Text></Box>
          {right ? <Box flexShrink={0} marginLeft={2}><Text dimColor>{right}</Text></Box> : null}
        </Box>
        {one.detail ? details(one.detail, true) : null}
      </Box>
    )
    const agentRow = (a: AgentInfo) => row('◆', MAUVE, { title: a.description || a.name || a.type },
      [duration((now - a.startTime) / 60_000), a.tokenCount ? count(a.tokenCount) + ' tokens' : ''].filter(Boolean).join(' · '))
    const five = usage?.rateLimits.find(limit => limit.kind === 'five_hour')
    const heat = (percent: number) => (percent >= 85 ? RED : percent >= 60 ? AMBER : GREEN)

    // On the phone the pane fills its own sheet and scrolls under the finger, question or not.
    const isPhone = e.surface === 'mobile'
    // The wheel and the scroll keys do not reach a pane while a dialog waits, only clicks do:
    // the content is then drawn from a page on, under Buttons that turn it.
    const isWaiting = !isPhone && (asked.length > 0 || e.props.isPromptCovered === true)
    const wide = Math.max(10, e.props.bodyColumns - 24)
    // The rows a text takes, estimated high: a page that shows a block twice beats one that skips it.
    const tall = (...texts: (string | undefined)[]) => texts.reduce((n, text) => n + (text ? text.split('\n').reduce((m, line) => m + Math.max(1, Math.ceil(line.length / wide)), 0) : 0), 0)
    // Each block of the pane, after the rows it takes.
    const blocks: [number, RenderElement][] = []
    const add = (rows: number, node: RenderElement) => { blocks.push([rows, node]) }

    if (awayMs > 0 && since > 0)
      add(1, <Text color={BLUE}>☀ Away {duration(awayMs / 60_000)}: {fresh} finished, {total} for you</Text>)

    add(2, title('⚑', 'Needs you', total ? AMBER : GREEN, total))
    for (const one of asked) add(tall(one) + 1, row('?', AMBER, { title: one, detail: 'Waiting on screen' }, '', true))
    needs.forEach((one, i) => add(tall(one.title, one.detail), row(one.kind === 'do' ? '☞' : `${i + 1}`, AMBER, one, one.kind === 'do' ? 'to do' : 'to answer', true)))
    if (!total) add(1, row('✓', GREEN, { title: 'Nothing, you are free' }, ''))

    add(2, title('◈', 'Answers', GREEN, answers.length))
    if (!answers.length) add(1, <Text dimColor>   No answer to read</Text>)
    for (const one of answers)
      add(tall(one.title, one.detail), (
        <Box flexDirection="column">
          <Box>
            <Box width={3} flexShrink={0}><Button key={`check:${one.title}`} plain onPress={() => update($, board, old => checked(old, one.title))}>☐</Button></Box>
            <Box flexGrow={1}><Text bold wrap="wrap">{one.title}</Text></Box>
            <Box flexShrink={0} marginLeft={2}><Text dimColor>{clockTime(one.at)}</Text></Box>
          </Box>
          {one.detail ? details(one.detail, false) : null}
        </Box>
      ))
    if (answers.length > 1) add(1, <Box paddingLeft={3}><Button key="check-all" plain dimColor onPress={() => update($, board, old => checked(old))}>☑ check all</Button></Box>)

    add(2, title('▶', 'Running', BLUE, doing.length + agents.length))
    for (const one of doing)
      add(tall(one.title, one.detail) + (one.percent !== undefined ? 2 : 0), (
        <Box flexDirection="column">
          {row('●', BLUE, one, cost(one, '~'))}
          {one.percent !== undefined ? <Box paddingLeft={3}><Progress label="so far" value={one.percent} max={100} color={BLUE} /></Box> : null}
        </Box>
      ))
    for (const one of agents) add(tall(one.description || one.name || one.type), agentRow(one))
    if (!(doing.length + agents.length)) add(1, <Text dimColor>   Nothing running</Text>)

    if (later.length) add(2, title('○', 'Next', MAUVE, later.length))
    later.forEach((one, i) => add(tall(one.title, one.detail), row(`${i + 1}`, MAUVE, one, cost(one, '~'))))

    add(2, title('✓', 'Done', GREEN, done.length))
    for (const one of shown)
      add(tall(one.title, one.detail) + (one.id ? 1 : 0), (
        <Box flexDirection="column">
          {row(isNew(one) ? '★' : '✓', isNew(one) ? AMBER : GREEN, one, [cost(one), clockTime(one.at)].filter(Boolean).join(' · '), isNew(one))}
          {one.id ? <Box paddingLeft={3}><Button key={`jump:${one.id}`} plain dimColor onPress={() => jump(one.id!)}>show in chat</Button></Box> : null}
        </Box>
      ))
    if (done.length > SHORT)
      add(1, <Button key="long" plain dimColor onPress={() => update($, isLong, was => !was)}>{long ? '   show less' : `   show all ${done.length}`}</Button>)

    if (filled !== undefined || five) add(2, title('◔', 'Budget', BLUE, 0))
    if (filled !== undefined)
      add(2, <Progress label="Context" value={filled} max={100} valueText={`${count(used ?? 0)} of ${count(limit ?? 0)}, then compacts`} color={heat(filled)} />)
    if (five)
      add(2, <Progress label="5 h limit" value={five.percentUsed} max={100} valueText={`${five.percentUsed}%${five.resetsAt ? ', resets ' + clockTime(Date.parse(five.resetsAt)) : ''}`} color={heat(five.percentUsed)} />)

    // 3: the top padding, the header, and the engine's row that counts what does not show.
    const pages = pagesOf(blocks.map(([rows]) => rows), isWaiting ? await read($, page) : 0, Math.max(3, e.props.scroll.bodyRows - 3))
    const turn = async (to: number) => {
      await update($, page, () => to)
      // The window may be where the wheel left it before the question.
      await $.ui.scroll({ in: PANE, to: 'start' }).catch(() => null)
    }
    const header = (
      <Box justifyContent="flex-end" gap={2}>
        {isWaiting && pages.at < pages.last ? <Button key="down" plain onPress={() => turn(pages.down)}>▼ more</Button> : null}
        {/* After "more", so that it keeps its place when "more" goes. */}
        {isWaiting ? <Button key="up" plain onPress={() => turn(pages.up)}>▲ up</Button> : null}
        {e.props.placement === 'full' ? <Button key="dock" plain dimColor onPress={() => open($)}>beside the chat</Button> : null}
        {e.props.placement === 'dock' && !isWaiting ? <Text dimColor>⇔ drag the edge to resize</Text> : null}
        {e.props.placement !== 'full' ? <Button key="full" plain dimColor onPress={() => open($, true)}>full window</Button> : null}
      </Box>
    )

    if (isPhone) return <Box flexDirection="column">{blocks.map(([, node]) => node)}</Box>

    if (!isWaiting)
      return (
        <Box flexDirection="column" overflowY="scroll" paddingX={2} paddingY={1}>
          {header}
          {blocks.map(([, node]) => node)}
        </Box>
      )

    // The header stays put, outside the part that scrolls.
    return (
      <Box flexDirection="column" paddingX={2} paddingTop={1}>
        {header}
        <Box flexDirection="column" overflowY="scroll">{blocks.slice(pages.at).map(([, node]) => node)}</Box>
      </Box>
    )
  })
}
