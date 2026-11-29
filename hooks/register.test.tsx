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
