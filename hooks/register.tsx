import { atom, read, update } from 'claude-code'
import type { EngineInterface, Register } from 'claude-code'

import type { Limit, Limits, Message, Names, Run } from '../types'
import { appetiteOf, avatarSvg, eatSvg, LEVEL_COLOR, levelOf, poolSvg } from './art'
import { contextWindowFor, findClaude, formatReset, formatTokens, limitsFromReport, parseUsageText } from './usage'

// 第二个账号的对话记录在「它的配置目录/projects」下，claude -p 每跑一次就按工作目录写一个 .jsonl。
// 配置目录默认是 ~/.claude-b，可在插件设置 helperConfigDir 里改。
// 面板只读这些本地文件，不调用任何模型，不消耗额度。
let root = ''
let configDir = ''
let home = ''

const resolveRoot = async ($: EngineInterface, configured: string) => {
  home = ((await $.env.get('USERPROFILE')) || (await $.env.get('HOME')) || '').split('\\').join('/')
  let dir = (configured.trim() || '~/.claude-b').split('\\').join('/')
  if (dir === '~' || dir.startsWith('~/')) dir = home + dir.slice(1)
  configDir = dir.replace(/\/+$/, '')
  return `${configDir}/projects`
}
const PANE = 'helper-link'
const paneTitle = () => `${ME.name} ⇄ ${HELPER.name}`
const TICK_MS = 1000
const MAX_RUNS = 8
const MAX_MESSAGES = 300
const CHUNK = 3 * 1024 * 1024
const SKIP_OLDER_MS = 24 * 3600 * 1000

// 形状标签变了，旧版本存的值会被丢弃，偏移也一起重置，于是旧记录按新格式重新解析一遍
const runs = atom({ plugin: 'helper-link', key: 'runs' } as const, [] as Run[], { shape: 'runs-6' })
const offsets = atom({ plugin: 'helper-link', key: 'offsets' } as const, {} as Record<string, number>, {
  shape: 'offsets-6',
})
// 动画小卡片的大小（CSS 像素），和 art.ts 里 200×52 的画布一比一
const SCENE_W = 200
const SCENE_H = 52
// 压缩后「吐了」的画面显示多久
const COMPACT_SHOW_MS = 60 * 1000
// 在面板里改的名字：存在插件自己的 $.store 里，换会话也记得
const names = atom({ plugin: 'helper-link', key: 'names' } as const, { me: '', helper: '' } as Names, {
  shape: 'names-1',
})
const isEditingNames = atom({ plugin: 'helper-link', key: 'isEditingNames' } as const, false, {
  shape: 'editing-names-1',
})
const limits = atom(
  { plugin: 'helper-link', key: 'limits' } as const,
  { items: [], checkedAt: 0, error: '' } as Limits,
  { shape: 'limits-1' },
)
// 限额每 5 分钟查一次；任务做完、打开面板时也会补查
const USAGE_MS = 5 * 60 * 1000
const selected = atom({ plugin: 'helper-link', key: 'selected' } as const, '', { shape: 'selected-1' })
const expanded = atom({ plugin: 'helper-link', key: 'expanded' } as const, [] as string[], { shape: 'expanded-1' })
const isFollowing = atom({ plugin: 'helper-link', key: 'isFollowing' } as const, true, { shape: 'following-1' })

// ---------- 小工具 ----------

const utf8Length = (text: string): number => {
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code < 0x80) bytes += 1
    else if (code < 0x800) bytes += 2
    else if (code >= 0xd800 && code <= 0xdbff) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

const clip = (text: string, most: number): string =>
  text.length > most ? `${text.slice(0, most)}\n…（还有 ${text.length - most} 字）` : text

const pad = (n: number) => String(n).padStart(2, '0')
const hhmm = (ms: number) => {
  if (!ms) return ''
  const at = new Date(ms)
  return `${pad(at.getHours())}:${pad(at.getMinutes())}`
}
const span = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000))
  if (s < 60) return `${s} 秒`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m} 分 ${s % 60} 秒`
  return `${Math.floor(m / 60)} 小时 ${m % 60} 分`
}

const textOf = (content: unknown): string => {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .map(part =>
      part && typeof part === 'object' && (part as { type?: string }).type === 'text'
        ? String((part as { text?: unknown }).text ?? '')
        : '',
    )
    .filter(Boolean)
    .join('\n')
}

const TOOL_NAMES: Record<string, string> = {
  Bash: '运行命令',
  PowerShell: '运行命令',
  Read: '读取',
  Write: '写入',
  Edit: '修改',
  Grep: '搜索',
  Glob: '查找文件',
  WebFetch: '读网页',
  WebSearch: '搜索网络',
  Agent: '派子任务',
  Task: '派子任务',
  NotebookEdit: '修改笔记本',
  TodoWrite: '更新待办',
}

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path

const toolDetail = (input: Record<string, unknown>): string => {
  const pick = (key: string) => (typeof input[key] === 'string' ? (input[key] as string) : '')
  return (
    pick('description') ||
    (pick('file_path') && baseName(pick('file_path'))) ||
    pick('command') ||
    pick('pattern') ||
    pick('url') ||
    pick('query') ||
    pick('prompt')
  ).split('\n')[0] ?? ''
}

const toolCommand = (input: Record<string, unknown>): string =>
  typeof input.command === 'string' && typeof input.description === 'string' ? input.command : ''

// ---------- 解析一行记录 ----------

type Parsed = {
  messages: Message[]
  results: Array<{ toolId: string; text: string; isFailed: boolean }>
  cwd?: string
  isDone?: boolean
  isNewAsk?: boolean
  costUsd?: number
  context?: { tokens: number; model: string }
  limits?: Limit[]
  compactedAt?: number
}

const parseLine = (line: string): Parsed => {
  const out: Parsed = { messages: [], results: [] }
  let row: Record<string, any>
  try {
    row = JSON.parse(line)
  } catch {
    return out
  }
  const at = typeof row.timestamp === 'string' ? Date.parse(row.timestamp) || 0 : 0
  if (typeof row.cwd === 'string') out.cwd = row.cwd
  // 手动执行 /usage 时，记录里会留下带准确重置时间的限额数据
  if (row.usageReport) {
    const found = limitsFromReport(row.usageReport)
    if (found.length) out.limits = found
  }

  // 上下文压缩：记录里有一行 compact_boundary
  if (row.type === 'system' && row.subtype === 'compact_boundary') {
    out.compactedAt = at || Date.now()
    const after = row.compactMetadata?.postTokens
    if (typeof after === 'number' && after > 0) out.context = { tokens: after, model: '' }
    out.messages.push({ kind: 'note', at, text: '上下文压缩了' })
    return out
  }

  if (row.type === 'cost-state') {
    out.isDone = true
    if (typeof row.totalCostUSD === 'number') out.costUsd = row.totalCostUSD
    return out
  }

  if (row.type === 'user' && !row.isMeta && row.message) {
    const content = row.message.content
    if (Array.isArray(content) && content.some((p: any) => p?.type === 'tool_result')) {
      for (const part of content) {
        if (part?.type !== 'tool_result') continue
        out.results.push({
          toolId: String(part.tool_use_id ?? ''),
          text: clip(textOf(part.content).trim(), 1500) || '（无输出）',
          isFailed: Boolean(part.is_error),
        })
      }
      return out
    }
    const text = textOf(content).trim()
    const command = /<command-name>(.*?)<\/command-name>/.exec(text)
    if (command) out.messages.push({ kind: 'note', at, text: `执行了 ${command[1]}` })
    else if (text && !text.startsWith('<local-command')) {
      out.messages.push({ kind: 'ask', at, text: clip(text, 6000) })
      out.isNewAsk = true
    }
    return out
  }

  if (row.type === 'assistant' && row.message) {
    const isError = Boolean(row.isApiErrorMessage || row.error)
    // 这次回复送进模型的全部 token（含缓存）+ 输出，就是当前上下文的大小
    const usage = row.message.usage
    if (usage && typeof usage === 'object' && !row.isSidechain) {
      const num = (v: unknown) => (typeof v === 'number' ? v : 0)
      const tokens =
        num(usage.input_tokens) +
        num(usage.cache_creation_input_tokens) +
        num(usage.cache_read_input_tokens) +
        num(usage.output_tokens)
      if (tokens > 0) out.context = { tokens, model: String(row.message.model ?? '') }
    }
    const content = row.message.content
    const parts = Array.isArray(content) ? content : [{ type: 'text', text: textOf(content) }]
    for (const part of parts) {
      if (part?.type === 'text') {
        const text = String(part.text ?? '').trim()
        if (text) out.messages.push({ kind: isError ? 'error' : 'reply', at, text: clip(text, 8000) })
      } else if (part?.type === 'tool_use') {
        const input = (part.input ?? {}) as Record<string, unknown>
        const name = String(part.name ?? '工具')
        out.messages.push({
          kind: 'tool',
          at,
          toolId: String(part.id ?? ''),
          toolName: name,
          text: clip(toolDetail(input), 200),
          result: toolCommand(input) ? `$ ${clip(toolCommand(input), 600)}` : undefined,
        })
      }
    }
    return out
  }

  if (row.type === 'system' && (row.level === 'error' || row.subtype === 'api_error')) {
    out.messages.push({ kind: 'error', at, text: clip(String(row.content ?? row.error ?? '系统错误'), 800) })
  }
  return out
}

// ---------- 轮询本地记录 ----------

let isBusy = false

type PollResult = { hasNewAsk: boolean; hasChange: boolean; hasFinished: boolean }

const poll = async ($: EngineInterface): Promise<PollResult> => {
  const none = { hasNewAsk: false, hasChange: false, hasFinished: false }
  if (isBusy || !root) return none
  isBusy = true
  let hasNewAsk = false
  let hasFinished = false
  let hasCompacted = false
  try {
    if (!(await $.fs.exists(root))) return none
    const now = await $.clock.now()
    const seen = { ...(await read($, offsets)) }
    let isOffsetChanged = false
    const updates: Array<{ id: string; parsed: Parsed[] }> = []

    for (const dir of await $.fs.list(root)) {
      if (dir.kind !== 'dir') continue
      const folder = `${root}/${dir.name}`
      for (const file of await $.fs.list(folder)) {
        if (file.kind !== 'file' || !file.name.endsWith('.jsonl')) continue
        const path = `${folder}/${file.name}`
        const known = seen[path]
        if (known === undefined && now - file.mtimeMs > SKIP_OLDER_MS) {
          seen[path] = file.size
          isOffsetChanged = true
          continue
        }
        let at = known ?? 0
        if (file.size < at) at = 0
        if (file.size === at) continue
        const parsed: Parsed[] = []
        while (at < file.size) {
          const length = Math.min(CHUNK, file.size - at)
          const text = (await $.fs.read(path, { offset: at, length })) as string
          const cut = text.lastIndexOf('\n')
          if (cut < 0) {
            if (length < CHUNK) break // 最后一行还没写完，下次再读
            at += length
            continue
          }
          const whole = text.slice(0, cut + 1)
          for (const line of whole.split('\n')) if (line.trim()) parsed.push(parseLine(line))
          at += utf8Length(whole)
        }
        seen[path] = at
        isOffsetChanged = true
        const useful = parsed.filter(p => p.messages.length || p.results.length || p.isDone || p.context || p.limits)
        if (useful.length) updates.push({ id: file.name.replace(/\.jsonl$/, ''), parsed: useful })
      }
    }

    if (isOffsetChanged) await update($, offsets, () => seen)
    if (!updates.length) return none

    let newest = ''
    await update($, runs, list => {
      const next = list.map(run => ({ ...run, messages: run.messages.map(m => ({ ...m })) }))
      for (const { id, parsed } of updates) {
        let run = next.find(one => one.id === id)
        if (!run) {
          if (!parsed.some(p => p.messages.length)) continue
          run = {
            id,
            cwd: '',
            task: '',
            startedAt: 0,
            endedAt: 0,
            touchedAt: now,
            isDone: false,
            costUsd: 0,
            toolCount: 0,
            messages: [],
            contextTokens: 0,
            model: '',
            compactedAt: 0,
          }
          next.push(run)
        }
        for (const p of parsed) {
          if (p.cwd) run.cwd = p.cwd
          if (p.isNewAsk) {
            run.isDone = false
            run.endedAt = 0
            hasNewAsk = true
          }
          for (const message of p.messages) {
            if (message.kind === 'note' && !run.task) {
              run.task = message.text.replace('执行了 ', '')
              run.startedAt = message.at
            }
            if (message.kind === 'ask' && (!run.task || run.task.startsWith('/'))) {
              run.task = (message.text.split('\n')[0] ?? '').slice(0, 30)
              run.startedAt = message.at
            }
            if (message.kind === 'tool') run.toolCount++
            run.messages.push(message)
          }
          for (const result of p.results) {
            const tool = [...run.messages].reverse().find(m => m.kind === 'tool' && m.toolId === result.toolId)
            if (!tool) continue
            tool.isAnswered = true
            tool.isFailed = result.isFailed
            tool.result = tool.result ? `${tool.result}\n\n${result.text}` : result.text
          }
          if (p.isDone) {
            if (!run.isDone) hasFinished = true
            run.isDone = true
            run.endedAt = run.messages[run.messages.length - 1]?.at || now
          }
          if (p.costUsd !== undefined) run.costUsd = p.costUsd
          if (p.context) {
            run.contextTokens = p.context.tokens
            if (p.context.model) run.model = p.context.model
          }
          if (p.compactedAt) {
            run.compactedAt = p.compactedAt
            if (now - p.compactedAt < COMPACT_SHOW_MS) hasCompacted = true
          }
        }
        run.messages = run.messages.slice(-MAX_MESSAGES)
        run.touchedAt = now
        newest = id
      }
      return next.sort((a, b) => a.touchedAt - b.touchedAt).slice(-MAX_RUNS)
    })
    if (newest && hasNewAsk) await update($, selected, () => newest)
    // 「吐了」的画面一分钟后要换回吃东西：到时让面板重画一次
    if (hasCompacted) $.clock.after(COMPACT_SHOW_MS + 500, () => $.ui.invalidate('ui.render'))

    const reported = updates.flatMap(u => u.parsed).filter(p => p.limits?.length).pop()?.limits
    if (reported) await update($, limits, () => ({ items: reported, checkedAt: now, error: '' }))

    const live = (await read($, runs)).filter(run => !run.isDone)
    $.ui.status(
      live.length
        ? `${HELPER.name}工作中：${live.map(run => `${run.task || '任务'}（已调用工具 ${run.toolCount} 次）`).join('；')}`
        : undefined,
    )
    return { hasNewAsk, hasChange: true, hasFinished }
  } finally {
    isBusy = false
  }
}

const followToEnd = async ($: EngineInterface) => {
  if (!(await read($, isFollowing))) return
  const panes = await $.ui.panes()
  if (panes.some(pane => pane.id === PANE)) await $.ui.scroll({ in: PANE, to: 'end' }).catch(() => undefined)
}

// ---------- 查限额（不耗额度） ----------

let isCheckingUsage = false
let claudeOption = ''

const refreshUsage = async ($: EngineInterface) => {
  if (isCheckingUsage || !configDir) return
  isCheckingUsage = true
  try {
    const now = await $.clock.now()
    const exe = await findClaude($, home, claudeOption)
    // HELPER_LINK_CHILD：子进程里如果也加载了这个插件，就让它什么都不做，免得层层套娃
    const { exitCode, stdout, stderr } = await $.process.run(
      [exe, '-p', '/usage', '--no-session-persistence'],
      { cwd: configDir, env: { CLAUDE_CONFIG_DIR: configDir, HELPER_LINK_CHILD: '1' }, timeoutMs: 60_000 },
    )
    const items = parseUsageText(stdout, now)
    if (items.length) await update($, limits, () => ({ items, checkedAt: now, error: '' }))
    else {
      const why = (stderr || stdout).trim().split('\n').pop() || `退出码 ${exitCode}`
      await update($, limits, held => ({ ...held, checkedAt: now, error: why.slice(0, 120) }))
    }
  } catch (error) {
    // 查不到就记下原因，下次再查；这里本身不能再出错
    await update($, limits, held => ({ ...held, checkedAt: Date.now(), error: String(error).slice(0, 120) })).catch(
      () => undefined,
    )
  } finally {
    isCheckingUsage = false
  }
}

const openPane = async ($: EngineInterface) => {
  await poll($)
  if ((await $.clock.now()) - (await read($, limits)).checkedAt > 60_000) void refreshUsage($)
  await update($, isFollowing, () => true)
  await $.ui.open({ id: PANE, title: paneTitle() })
  await followToEnd($)
  return { text: `已打开${ME.name}和${HELPER.name}的对话面板。` }
}

// ---------- 画面 ----------

// 两只动态像素小螃蟹（画法在 art.ts）：主会话默认叫啾啾、橙色；第二账号默认叫奶球、蓝色；名字可在插件设置里改
const ME = { name: '啾啾', color: '#D97757', svg: avatarSvg('#D97757', '#FBE7DF', '#F6B8A6') }
const HELPER = {
  name: '奶球',
  color: '#4C8DF6',
  bubble: '#4C8DF61A',
  border: '#4C8DF655',
  svg: avatarSvg('#4C8DF6', '#E1ECFD', '#A9C8FB'),
}
const shortTask = (task: string) => {
  const name = task || '任务'
  return name.length > 12 ? `${name.slice(0, 11)}…` : name
}
const BLANK_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#FFFFFF" fill-opacity="0"/></svg>'
const TOOL_BG = '#8080800F'
const TOOL_BORDER = '#80808033'
const CODE_BG = '#80808014'
const ERROR_BG = '#E5484D14'

// ---------- 名字：面板里改的 > 插件设置里的 > 默认的啾啾、奶球 ----------

let optionMe = ''
let optionHelper = ''
const cleanName = (value: unknown) => (typeof value === 'string' ? value.trim().slice(0, 12) : '')
const applyNames = (picked: Names) => {
  ME.name = picked.me || optionMe || '啾啾'
  HELPER.name = picked.helper || optionHelper || '奶球'
}

async function saveNames($: EngineInterface, picked: Names) {
  const value = { me: cleanName(picked.me), helper: cleanName(picked.helper) }
  await $.store.set('names', value)
  await update($, names, () => value)
  applyNames(value)
  // 面板标签上的「啾啾 ⇄ 奶球」也跟着改
  await $.ui.open({ id: PANE, title: paneTitle() }).catch(() => undefined)
}

export const register: Register = (on, options) => {
  const configured = typeof options.helperConfigDir === 'string' ? options.helperConfigDir : ''
  optionMe = cleanName(options.myName)
  optionHelper = cleanName(options.helperName)
  applyNames({ me: '', helper: '' })
  claudeOption = typeof options.claudePath === 'string' ? options.claudePath : ''
  on('session.start', async ($, e, next) => {
    // 查限额时起的子进程里不用再开面板
    if (await $.env.get('HELPER_LINK_CHILD')) return next(e)
    const saved = (await $.store.get('names').catch(() => undefined)) as Partial<Names> | undefined
    const picked = { me: cleanName(saved?.me), helper: cleanName(saved?.helper) }
    await update($, names, () => picked)
    applyNames(picked)
    root = await resolveRoot($, configured)
    // /b 好记；/helper-link 留着兼容。immediate：我干活时也能马上打开
    for (const name of ['b', 'helper-link']) {
      await $.command.register({
        name,
        description: `打开${ME.name}和${HELPER.name}的对话面板（${HELPER.name} = 第二个 Claude 账号）`,
        immediate: true,
      })
    }
    // 启动时先读一遍旧记录但不弹面板；之后有新任务派过去才自动弹出
    await poll($)
    $.clock.every(TICK_MS, async () => {
      const { hasNewAsk, hasChange, hasFinished } = await poll($)
      if (hasNewAsk) {
        await update($, isFollowing, () => true)
        await $.ui.open({ id: PANE, title: paneTitle() }).catch(() => undefined)
      }
      if (hasChange) await followToEnd($)
      if (hasFinished) void refreshUsage($)
    })
    void refreshUsage($)
    $.clock.every(USAGE_MS, () => refreshUsage($))
    return next(e)
  })

  on('command.run', { command: 'b' }, openPane)
  on('command.run', { command: 'helper-link' }, openPane)

  // 往上翻就暂停自动跟随，翻回底部再恢复
  on('ui.scroll', async ($, e, next) => {
    const result = await next(e)
    if (e.requestId === PANE && e.origin.kind === 'person') {
      const isAtEnd = e.offset + e.bodyRows >= e.contentRows - 1
      if ((await read($, isFollowing)) !== isAtEnd) await update($, isFollowing, () => isAtEnd)
    }
    return result
  })

  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const elements = $.ui.resolve(e)
    const { Box, Text, Button, Markdown, Progress, Input } = elements
    // 终端没有 Svg，就用 🦀 文字头像代替
    const Svg = 'Svg' in elements ? elements.Svg : undefined
    const list = await read($, runs)
    const chosenId = await read($, selected)
    const open = new Set(await read($, expanded))
    const following = await read($, isFollowing)
    const quota = await read($, limits)
    const picked = await read($, names)
    applyNames(picked)
    const isEditing = await read($, isEditingNames)
    // 只查了限额（/usage）的会话不算任务，不进标签
    const ordered = [...list].reverse().filter(one => one.messages.some(m => m.kind === 'ask'))
    const run = ordered.find(one => one.id === chosenId) ?? ordered[0]
    const width = e.props.bodyColumns
    const now = Date.now()

    const levelColor = (percent: number) => LEVEL_COLOR[levelOf(percent)]
    // 有 Svg 的界面画小螃蟹动画（scene），上面一行写名字、百分比和说明；
    // 终端没有 Svg，就退回进度条（它自己会画「名字 + 数值」那一行，所以说明并进 valueText）
    const meter = (
      key: string,
      label: string,
      percent: number,
      value: number,
      max: number,
      figure: string,
      note: string,
      scene: string,
    ) =>
      Svg ? (
        // 一张小卡片：名字和百分比、一行说明、一小段动画；几张卡片并排，放不下就换行
        <Box key={key} flexDirection="column" gap={0} flexShrink={0}>
          <Box flexDirection="row" gap={1} alignItems="center">
            <Text size="footnote" weight="semibold">{label}</Text>
            <Text size="footnote" weight="semibold" color={levelColor(percent)}>{figure}</Text>
          </Box>
          <Text size="caption" dimColor maxLines={1}>{note}</Text>
          <Svg source={scene} alt={`${label} ${figure} ${note}`} width={SCENE_W} height={SCENE_H} isInteractive />
        </Box>
      ) : (
        <Box key={key} flexDirection="column">
          <Progress
            label={label}
            value={value}
            max={max}
            valueText={note ? `${figure} · ${note}` : figure}
            color={levelColor(percent)}
          />
        </Box>
      )
    const quotaMeters = quota.items.map(item =>
      meter(
        `q-${item.key}`,
        item.label,
        item.percent,
        item.percent,
        100,
        `${Math.round(item.percent)}%`,
        formatReset(item.resetsAt, now),
        poolSvg(item.percent),
      ),
    )
    const quotaNote = quota.checkedAt
      ? `${HELPER.name}的额度 · ${hhmm(quota.checkedAt)} 更新${quota.error ? ` · 这次没查到：${quota.error}` : ''}`
      : `${HELPER.name}的额度 · 查询中…`
    // 改名字：边打字边生效（每改一个字就存一次），不用找保存按钮
    const nameEditor = isEditing ? (
      <Box key="names-editor" flexDirection="column" gap={1} paddingX={1} paddingY={1} borderStyle="round" borderColor={TOOL_BORDER}>
        <Text size="footnote" weight="semibold">给两只小螃蟹改名字：边打字边生效（最多 12 个字，留空就用默认的）</Text>
        <Input
          key="name-me"
          label="派活的一方（主会话）"
          placeholder={optionMe || '啾啾'}
          value={picked.me}
          submitLabel="确定"
          onInput={value => saveNames($, { ...picked, me: value })}
          onSubmit={value => saveNames($, { ...picked, me: value })}
        />
        <Input
          key="name-helper"
          label="干活的一方（第二个账号）"
          placeholder={optionHelper || '奶球'}
          value={picked.helper}
          submitLabel="确定"
          onInput={value => saveNames($, { ...picked, helper: value })}
          onSubmit={value => saveNames($, { ...picked, helper: value })}
        />
        <Box flexDirection="row" gap={2}>
          <Button key="names-reset" variant="secondary" onPress={() => saveNames($, { me: '', helper: '' })}>
            恢复默认
          </Button>
          <Button key="names-done" variant="primary" onPress={() => update($, isEditingNames, () => false)}>
            完成
          </Button>
        </Box>
      </Box>
    ) : null
    const quotaFooter = (
      <Box key="q-footer" flexDirection="column" gap={1}>
        <Box flexDirection="row" gap={1} alignItems="center">
          <Text size="caption" dimColor wrap="truncate-end">{quotaNote}</Text>
          <Button key="q-refresh" plain onPress={() => refreshUsage($)}>
            <Text size="caption" color={HELPER.color}>刷新</Text>
          </Button>
          <Button key="names-edit" plain onPress={() => update($, isEditingNames, shown => !shown)}>
            <Text size="caption" color={HELPER.color}>{isEditing ? '收起' : '✎ 改名字'}</Text>
          </Button>
        </Box>
        {nameEditor}
      </Box>
    )

    const avatar = (who: 'me' | 'helper', size = 30) =>
      Svg ? (
        <Svg
          source={who === 'me' ? ME.svg : HELPER.svg}
          alt={who === 'me' ? `${ME.name}的头像` : `${HELPER.name}的头像`}
          width={size}
          height={size}
          isInteractive
        />
      ) : (
        <Text color={who === 'me' ? ME.color : HELPER.color}>🦀</Text>
      )
    const spacer = (size = 30) => (Svg ? <Svg source={BLANK_SVG} alt="留白" width={size} height={size} /> : <Text>{'  '}</Text>)

    if (!run) {
      return (
        <Box flexDirection="column" alignItems="center" paddingY={2} gap={1}>
          <Box flexDirection="row" gap={2} alignItems="center">
            {avatar('me', 48)}
            <Text dimColor>⇄</Text>
            {avatar('helper', 48)}
          </Box>
          <Text size="heading" weight="semibold">
            {ME.name} 和 {HELPER.name}
          </Text>
          <Text dimColor>还没有派给{HELPER.name}的任务。</Text>
          <Text dimColor size="footnote">
            {ME.name}派活后，这里会像聊天窗口一样实时显示两只小螃蟹的对话。
          </Text>
          <Box flexDirection="row" flexWrap="wrap" columnGap={2} rowGap={1} justifyContent="center" marginTop={1}>
            {quotaMeters as never}
          </Box>
          {quotaFooter}
        </Box>
      )
    }

    const window = contextWindowFor(run.model)
    const contextPercent = run.contextTokens ? (run.contextTokens / window) * 100 : 0
    // 压缩后一分钟内是「吐了」，之后变回瘦的重新吃
    const justCompacted = run.compactedAt > 0 && now - run.compactedAt < COMPACT_SHOW_MS
    const appetite = appetiteOf(contextPercent, justCompacted)
    const contextNote = justCompacted
      ? `刚压缩：吐了，马上重新开吃 · ${formatTokens(run.contextTokens)} / ${formatTokens(window)}`
      : `${formatTokens(run.contextTokens)} / ${formatTokens(window)}${run.model ? ` · ${run.model.replace(/^claude-/, '')}` : ''}${appetite === 'sick' ? ' · 快撑不下了' : ''}`
    const contextMeter = run.contextTokens
      ? meter(
          'ctx',
          '上下文',
          contextPercent,
          run.contextTokens,
          window,
          `${contextPercent < 1 ? contextPercent.toFixed(1) : Math.round(contextPercent)}%`,
          contextNote,
          eatSvg(contextPercent, appetite),
        )
      : null

    const elapsed = (run.endedAt || run.messages[run.messages.length - 1]?.at || run.startedAt) - run.startedAt
    const statusText = run.isDone
      ? `已完成 · 用时 ${span(elapsed)} · 工具 ${run.toolCount} 次${run.costUsd ? ` · 约 $${run.costUsd.toFixed(2)}` : ''}`
      : `工作中 · 已用 ${span(elapsed)} · 工具 ${run.toolCount} 次`

    // 最小化成小窗时只显示一眼能看懂的状态
    if (e.props.placement === 'widget') {
      const last = [...run.messages].reverse().find(m => m.kind !== 'note')
      return (
        <Box flexDirection="row" gap={1} paddingX={1} alignItems="center">
          {avatar('helper', 28)}
          <Box flexDirection="column" flexShrink={1}>
            <Text weight="semibold" color={run.isDone ? 'success' : HELPER.color} wrap="truncate-end">
              {HELPER.name} · {run.isDone ? '已完成' : '工作中'}
            </Text>
            <Text dimColor size="footnote" maxLines={2}>
              {last
                ? last.kind === 'tool'
                  ? `${TOOL_NAMES[last.toolName ?? ''] ?? last.toolName} ${last.text}`
                  : last.text
                : statusText}
            </Text>
            {quota.items.length > 0 && (
              <Text size="caption" wrap="truncate-end">
                {quota.items.map((item, index) => (
                  <Text key={`w-${item.key}`} size="caption" color={levelColor(item.percent)}>
                    {`${index ? ' · ' : ''}${item.label} ${Math.round(item.percent)}%`}
                  </Text>
                ))}
              </Text>
            )}
          </Box>
        </Box>
      )
    }

    const bubbleMax = width >= 70 ? '78%' : '86%'
    const rows: unknown[] = []
    let lastDay = ''
    let lastSide: 'me' | 'helper' | '' = ''

    // 第二账号连续的消息（工具步骤和回复）只在第一条显示头像和名字，像聊天软件那样成组
    const helperRow = (key: string, at: number, body: unknown) => {
      const isFirst = lastSide !== 'helper'
      lastSide = 'helper'
      rows.push(
        <Box key={key} flexDirection="row" gap={1} alignItems="flex-start" marginTop={isFirst ? 1 : 0}>
          {isFirst ? avatar('helper') : spacer()}
          <Box flexDirection="column" flexShrink={1} width={bubbleMax}>
            {isFirst && (
              <Text size="caption" color={HELPER.color} weight="semibold">
                {HELPER.name}
                <Text dimColor size="caption" weight="regular">
                  {'  '}
                  {hhmm(at)}
                </Text>
              </Text>
            )}
            {body as never}
          </Box>
        </Box>,
      )
    }

    run.messages.forEach((m, index) => {
      const key = `${run.id}-${index}`
      const day = m.at ? new Date(m.at).toDateString() : ''
      if (day && lastDay && day !== lastDay) {
        const at = new Date(m.at)
        rows.push(
          <Box key={`${key}-day`} justifyContent="center" marginY={1}>
            <Text dimColor size="caption">{`${at.getMonth() + 1} 月 ${at.getDate()} 日`}</Text>
          </Box>,
        )
        lastSide = ''
      }
      if (day) lastDay = day

      if (m.kind === 'ask') {
        lastSide = 'me'
        rows.push(
          <Box key={key} flexDirection="row" gap={1} justifyContent="flex-end" alignItems="flex-start" marginTop={1}>
            <Box flexDirection="column" alignItems="flex-end" flexShrink={1} width={bubbleMax}>
              <Text size="caption">
                <Text dimColor size="caption">
                  {hhmm(m.at)}
                  {'  '}
                </Text>
                <Text size="caption" color={ME.color} weight="semibold">
                  {ME.name}
                </Text>
              </Text>
              <Box backgroundColor={ME.color} borderStyle="round" borderColor={ME.color} paddingX={2} paddingY={1}>
                <Text color="#FFFFFF">{m.text}</Text>
              </Box>
            </Box>
            {avatar('me')}
          </Box>,
        )
      } else if (m.kind === 'reply' || m.kind === 'error') {
        const isError = m.kind === 'error'
        helperRow(
          key,
          m.at,
          <Box
            flexDirection="column"
            backgroundColor={isError ? ERROR_BG : HELPER.bubble}
            borderStyle="round"
            borderColor={isError ? 'error' : HELPER.border}
            paddingX={2}
            paddingY={1}
          >
            {isError ? <Text color="error">⚠ {m.text}</Text> : <Markdown text={m.text} />}
          </Box>,
        )
      } else if (m.kind === 'tool') {
        const isOpen = open.has(key)
        const icon = !m.isAnswered ? '◌' : m.isFailed ? '✗' : '✓'
        const iconColor = !m.isAnswered ? HELPER.color : m.isFailed ? 'error' : 'success'
        helperRow(
          key,
          m.at,
          <Box flexDirection="column" backgroundColor={TOOL_BG} borderStyle="round" borderColor={TOOL_BORDER} paddingX={1}>
            <Button
              key={`tool-${key}`}
              plain
              onPress={async () => {
                await update($, expanded, ids =>
                  ids.includes(key) ? ids.filter(id => id !== key) : [...ids, key].slice(-50),
                )
              }}
            >
              <Text color={iconColor}>{icon} </Text>
              <Text weight="medium" size="footnote">
                {TOOL_NAMES[m.toolName ?? ''] ?? m.toolName}{' '}
              </Text>
              <Text dimColor size="footnote">
                {m.text}
              </Text>
              <Text dimColor size="caption">{isOpen ? '  收起 ▾' : '  详情 ▸'}</Text>
            </Button>
            {isOpen && m.result && (
              <Box paddingX={1} backgroundColor={CODE_BG} borderStyle="round" borderColor={TOOL_BORDER}>
                <Text mono size="footnote" color={m.isFailed ? 'error' : undefined} dimColor={!m.isFailed}>
                  {m.result}
                </Text>
              </Box>
            )}
          </Box>,
        )
      } else {
        lastSide = ''
        rows.push(
          <Box key={key} justifyContent="center" marginY={1}>
            <Text dimColor size="caption">{m.text}</Text>
          </Box>,
        )
      }
    })

    if (!run.isDone) {
      helperRow(
        `${run.id}-typing`,
        run.messages[run.messages.length - 1]?.at ?? 0,
        <Box
          flexDirection="column"
          backgroundColor={HELPER.bubble}
          borderStyle="round"
          borderColor={HELPER.border}
          paddingX={2}
          paddingY={1}
          width={24}
        >
          <Text dimColor size="footnote">正在工作…</Text>
          <Progress label={`${HELPER.name}正在工作`} color={HELPER.color} />
        </Box>,
      )
    }

    return (
      <Box flexDirection="column" paddingX={1}>
        {/* 顶部：两只小螃蟹 + 状态 + 额度和上下文 */}
        <Box
          flexDirection="column"
          gap={1}
          paddingX={1}
          paddingY={1}
          borderStyle="round"
          borderColor={TOOL_BORDER}
          backgroundColor={TOOL_BG}
        >
        <Box flexDirection="row" alignItems="center" gap={1}>
          {avatar('me', 34)}
          <Text dimColor>⇄</Text>
          {avatar('helper', 34)}
          <Box flexDirection="column" flexGrow={1} flexShrink={1} marginLeft={1}>
            <Text weight="semibold" wrap="truncate-end">
              <Text weight="semibold" color={ME.color}>{ME.name}</Text>
              <Text dimColor> 派活给 </Text>
              <Text weight="semibold" color={HELPER.color}>{HELPER.name}</Text>
            </Text>
            <Text size="caption" color={run.isDone ? 'success' : HELPER.color} wrap="truncate-end">
              {run.isDone ? '✓ ' : '● '}
              {statusText}
            </Text>
          </Box>
        </Box>
        <Box flexDirection="row" flexWrap="wrap" columnGap={2} rowGap={1}>
          {contextMeter}
          {quotaMeters as never}
        </Box>
        {quotaFooter}
        </Box>

        {/* 任务切换 */}
        {ordered.length > 1 && (
          <Box flexDirection="row" flexWrap="wrap" columnGap={2} marginTop={1} paddingX={1}>
            {ordered.map(one => {
              const isCurrent = one.id === run.id
              return (
                <Button
                  key={`run-${one.id}`}
                  plain
                  onPress={async () => {
                    await update($, selected, () => one.id)
                    await update($, isFollowing, () => true)
                  }}
                >
                  <Text
                    color={isCurrent ? HELPER.color : undefined}
                    weight={isCurrent ? 'semibold' : 'regular'}
                    underline={isCurrent}
                    dimColor={!isCurrent}
                    size="footnote"
                  >
                    {`${one.isDone ? '✓' : '●'} ${shortTask(one.task)}`}
                  </Text>
                </Button>
              )
            })}
          </Box>
        )}

        <Box paddingX={1}>
          <Text dimColor size="caption" wrap="truncate-end">
            {`工作目录：${baseName(run.cwd) || '—'}`}
          </Text>
        </Box>

        {rows as never}

        {run.isDone && (
          <Box justifyContent="center" marginY={1}>
            <Text dimColor size="caption">
              — {HELPER.name}{statusText} —
            </Text>
          </Box>
        )}

        {!following && (
          <Box justifyContent="center" marginTop={1}>
            <Button
              key="follow"
              variant="secondary"
              onPress={async () => {
                await update($, isFollowing, () => true)
                await $.ui.scroll({ in: PANE, to: 'end' }).catch(() => undefined)
              }}
            >
              ↓ 回到最新
            </Button>
          </Box>
        )}
      </Box>
    )
  })
}
