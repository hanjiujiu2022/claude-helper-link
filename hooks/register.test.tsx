import { expect, test } from 'claude-code/testing'

const ROOT = 'C:/Users/tester/.claude-b/projects'
const DIR = `${ROOT}/D--Claude`
const FILE = `${DIR}/abc.jsonl`

const PANE = {
  plugin: 'helper-link',
  component: 'Pane',
  requestId: 'helper-link',
  props: {
    title: '啾啾 ⇄ 奶球',
    isFocused: false,
    bodyColumns: 60,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 40 },
    view: {},
  },
} as const

const bytes = (text: string) => new TextEncoder().encode(text)
const line = (row: object) => `${JSON.stringify(row)}\n`

test('读到派活、工具调用、回复，半行和中文偏移都对', async ($, on) => {
  let content =
    line({ type: 'user', timestamp: '2026-11-29T19:11:14Z', cwd: 'D:\\Claude', message: { role: 'user', content: '核对第三章的年份' } }) +
    line({ type: 'assistant', timestamp: '2026-11-29T19:11:16Z', message: { content: [{ type: 'tool_use', id: 't1', name: 'Grep', input: { pattern: '公元' } }] } }) +
    line({ type: 'assistant', timestamp: '2026-11-29T19:11:17Z', message: { content: [{ type: 'tool_use', id: 't2', name: 'Write', input: { file_path: 'C:\\Users\\tester\\Temp\\hello.txt', content: 'x' } }] } }) +
    '{"type":"user","message":' // 还没写完的半行
  const opened: string[] = []
  const calls: string[] = []

  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', (_, e) => (opened.push(e.id), { value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [{ id: 'helper-link', isPlaced: true, title: '啾啾 ⇄ 奶球', isShown: true, isFocused: false }] }))
  on('ui.scroll', () => ({}))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: Date.parse('2026-11-29T19:12:00Z') }))
  on('clock.every', () => ({ deny: '测试里不跑定时器' }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\tester' : undefined }))
  on('fs.exists', () => (calls.push('exists'), { value: true }))
  on('fs.list', (_, e) => {
    const where = e.path.split('\\').join('/')
    calls.push('list ' + where)
    if (where === ROOT) return { value: [{ name: 'D--Claude', kind: 'dir', size: 0, mtimeMs: 0, isLink: false }] }
    return {
      value: [{ name: 'abc.jsonl', kind: 'file', size: bytes(content).length, mtimeMs: Date.parse('2026-11-29T19:11:59Z'), isLink: false }],
    }
  })
  on('fs.read', (_, e) => {
    const { offset = 0, length } = e
    calls.push(`read ${offset} ${length}`)
    const all = bytes(content)
    return { value: new TextDecoder().decode(all.slice(offset, length === undefined ? undefined : offset + length)) }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })

  // 补完半行、再来回复和结束标记，然后用命令触发一次轮询
  content =
    content +
    '{"role":"user","content":[{"type":"tool_result","tool_use_id":"t1","content":"第3章 公元前221年"}]}}\n' +
    line({ type: 'assistant', timestamp: '2026-11-29T19:11:20Z', message: { content: [{ type: 'text', text: '年份都对，共 3 处。' }] } }) +
    line({ type: 'cost-state', totalCostUSD: 0.42 })
  await $.command.run({ command: 'b', args: '' } as never)

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^核对第三章/ }))?.text).toBe('核对第三章的年份')
  expect((await ui.find({ type: 'Text', text: /^公元$/ }))?.text).toBe('公元')
  expect((await ui.find({ type: 'Text', text: /✓/ }))?.text).toContain('✓')
  expect((await ui.find({ type: 'Text', text: /hello\.txt/ }))?.text).toBe('hello.txt')
  expect(await ui.find({ type: 'Text', text: /公元前221年/ })).toBeUndefined()
  expect(JSON.stringify(await ui.drawn())).toContain('年份都对，共 3 处。')
  expect((await ui.find({ type: 'Text', text: /已完成/ }))?.text).toContain('$0.42')
  // 点开工具调用，能看到结果
  await ui.press({ key: 'tool-abc-1' })
  expect((await ui.find({ type: 'Text', text: /公元前221年/ }))?.text).toContain('第3章')
  expect(opened).toContain('helper-link')
  await ui.unmount()
})

test('没有任务时显示说明', async ($, on) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /还没有/ }))?.text).toContain('奶球')
  await ui.unmount()
})

test('两个账号的名字可以自定义', { options: { myName: '小明', helperName: '小红' } }, async ($, on) => {
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const empty = (await ui.find({ type: 'Text', text: /还没有/ }))?.text ?? ''
  expect(empty).toContain('小红')
  expect(JSON.stringify(await ui.drawn())).toContain('小明')
  expect(JSON.stringify(await ui.drawn())).not.toContain('奶球')
  await ui.unmount()
})

test('显示第二账号的限额和上下文进度', async ($, on) => {
  const content =
    line({ type: 'user', timestamp: '2026-11-29T19:11:14Z', cwd: 'D:\\Work', message: { role: 'user', content: '整理目录' } }) +
    line({
      type: 'assistant',
      timestamp: '2026-11-29T19:11:16Z',
      message: {
        model: 'claude-opus-5-5',
        usage: { input_tokens: 2, cache_creation_input_tokens: 13642, cache_read_input_tokens: 24782, output_tokens: 164 },
        content: [{ type: 'text', text: '好的' }],
      },
    })
  const runs: string[][] = []
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: Date.parse('2026-11-29T19:12:00Z') }))
  on('clock.every', () => ({ deny: '测试里不跑定时器' }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\tester' : undefined }))
  on('fs.exists', () => ({ value: true }))
  on('fs.list', (_, e) => {
    const where = e.path.split('\\').join('/')
    if (where === ROOT) return { value: [{ name: 'D--Work', kind: 'dir', size: 0, mtimeMs: 0, isLink: false }] }
    return { value: [{ name: 'xyz.jsonl', kind: 'file', size: bytes(content).length, mtimeMs: Date.parse('2026-11-29T19:11:59Z'), isLink: false }] }
  })
  on('fs.read', (_, e) => {
    const { offset = 0, length } = e
    const all = bytes(content)
    return { value: new TextDecoder().decode(all.slice(offset, length === undefined ? undefined : offset + length)) }
  })
  on('process.run', (_, e) => {
    runs.push([...e.argv])
    return {
      value: {
        exitCode: 0,
        isStdoutTruncated: false,
        isStderrTruncated: false,
        stderr: '',
        stdout:
          'You are currently using your subscription to power your Claude Code usage\n\n' +
          'Current session: 12% used · resets Nov 30, 6:40am (America/Los_Angeles)\n' +
          'Current week (all models): 100% used · resets Nov 30, 9am (America/Los_Angeles)',
      },
    }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'b', args: '' } as never)

  // 查限额用的是第二账号的配置目录，而且不留会话记录
  expect(runs[0]?.slice(1)).toEqual(['-p', '/usage', '--no-session-persistence'])
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('5 小时')
  expect(drawn).toContain('12%')
  expect(drawn).toContain('本周')
  expect(drawn).toContain('100%')
  expect(drawn).toContain('上下文')
  expect(drawn).toContain('38.6k / 1M')
  // 本周 100%：沸水里的红色烤螃蟹；5 小时 12%：蓝色螃蟹玩水
  expect(drawn).toContain('#D6453D')
  expect(drawn).toContain('#4C8DF6')
  await ui.unmount()
})

test('上下文压缩后显示吐了', async ($, on) => {
  const now = Date.parse('2026-11-29T19:12:00Z')
  const content =
    line({ type: 'user', timestamp: '2026-11-29T19:00:00Z', cwd: 'D:\\Work', message: { role: 'user', content: '长任务' } }) +
    line({
      type: 'assistant',
      timestamp: '2026-11-29T19:10:00Z',
      message: { model: 'claude-opus-5-5', usage: { input_tokens: 960000, output_tokens: 100 }, content: [{ type: 'text', text: '快满了' }] },
    }) +
    line({
      type: 'system',
      subtype: 'compact_boundary',
      timestamp: '2026-11-29T19:11:40Z',
      compactMetadata: { trigger: 'auto', preTokens: 960100, postTokens: 21000 },
    })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.panes', () => ({ value: [] }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.now', () => ({ value: now }))
  on('clock.every', () => ({ deny: '测试里不跑定时器' }))
  on('clock.after', () => ({ deny: '测试里不跑定时器' }))
  on('env.get', (_, e) => ({ value: e.name === 'USERPROFILE' ? 'C:\\Users\\tester' : undefined }))
  on('fs.exists', () => ({ value: true }))
  on('fs.list', (_, e) => {
    const where = e.path.split('\\').join('/')
    if (where === ROOT) return { value: [{ name: 'D--Work', kind: 'dir', size: 0, mtimeMs: 0, isLink: false }] }
    return { value: [{ name: 'cmp.jsonl', kind: 'file', size: bytes(content).length, mtimeMs: now - 5000, isLink: false }] }
  })
  on('fs.read', (_, e) => {
    const { offset = 0, length } = e
    const all = bytes(content)
    return { value: new TextDecoder().decode(all.slice(offset, length === undefined ? undefined : offset + length)) }
  })
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'offline', isStdoutTruncated: false, isStderrTruncated: false } }))

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  await $.command.run({ command: 'b', args: '' } as never)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  const drawn = JSON.stringify(await ui.drawn())
  // 压缩记录出现在对话里，上下文回到压缩后的大小
  expect(drawn).toContain('上下文压缩了')
  expect(drawn).toContain('21.0k / 1M')
  await ui.unmount()
})

test('在面板里直接改名字，马上生效并记住', async ($, on) => {
  const stored: Record<string, unknown> = {}
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.open', () => ({ value: { isPlaced: true } }))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('clock.every', () => ({ deny: '测试里不跑定时器' }))
  on('env.get', () => ({ value: undefined }))
  on('fs.exists', () => ({ value: false }))
  on('process.run', () => ({ value: { exitCode: 1, stdout: '', stderr: 'offline', isStdoutTruncated: false, isStderrTruncated: false } }))
  on('store.get', (_, e) => ({ value: stored[e.key] }))
  on('store.set', (_, e) => {
    stored[e.key] = e.value
    return { value: undefined }
  })

  await $.session.start({ cwd: '/', surface: 'desktop', isInteractive: true })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  // 打开改名字的输入框，给第二账号起名「小红」：只打字、不点确定，也要马上生效
  await ui.press({ key: 'names-edit' })
  await ui.input({ key: 'name-helper', text: '小红', kind: 'change' })
  const drawn = JSON.stringify(await ui.drawn())
  expect(drawn).toContain('小红')
  expect(drawn).not.toContain('还没有派给奶球')
  expect(stored.names).toEqual({ me: '', helper: '小红' })
  // 恢复默认
  await ui.press({ key: 'names-reset' })
  expect(JSON.stringify(await ui.drawn())).toContain('奶球')
  expect(stored.names).toEqual({ me: '', helper: '' })
  await ui.unmount()
})
