import type { EngineInterface } from 'claude-code'

import type { Limit } from '../types'

// 第二账号的 5 小时 / 周限额：在它的配置目录下执行 `claude -p /usage --no-session-persistence`。
// /usage 只查用量、不调用模型，所以不耗额度，也不留会话记录。

const MONTHS: Record<string, number> = {
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5, Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
}

const labelFor = (name: string): string => {
  const lower = name.toLowerCase()
  if (lower.includes('session')) return '5 小时'
  if (lower.includes('week')) {
    const scope = /\(([^)]*)\)/.exec(name)?.[1] ?? ''
    if (!scope || /all models/i.test(scope)) return '本周'
    return `本周 · ${scope}`
  }
  return name
}

// 「Nov 30, 6:40am」→ 当地时间的毫秒数（/usage 用的是这台电脑的时区）
const parseResetText = (text: string, now: number): number => {
  const m = /([A-Z][a-z]{2})\s+(\d{1,2}),\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text)
  if (!m) return 0
  const month = MONTHS[m[1] ?? '']
  if (month === undefined) return 0
  let hour = Number(m[3]) % 12
  if ((m[5] ?? '').toLowerCase() === 'pm') hour += 12
  const year = new Date(now).getFullYear()
  let at = new Date(year, month, Number(m[2]), hour, Number(m[4] ?? 0)).getTime()
  if (at < now - 180 * 24 * 3600 * 1000) at = new Date(year + 1, month, Number(m[2]), hour, Number(m[4] ?? 0)).getTime()
  return at
}

/** 解析 /usage 的文字输出，例如「Current week (all models): 100% used · resets Nov 30, 9am (America/Los_Angeles)」 */
export const parseUsageText = (text: string, now: number): Limit[] => {
  const out: Limit[] = []
  for (const line of text.split('\n')) {
    const m = /^\s*(Current [^:]+):\s*(\d+(?:\.\d+)?)%\s*used(?:\s*·\s*resets\s*(.+))?$/i.exec(line)
    if (!m) continue
    const name = m[1] ?? ''
    out.push({
      key: name.toLowerCase().includes('session') ? 'session' : name,
      label: labelFor(name),
      percent: Number(m[2]),
      resetsAt: parseResetText(m[3] ?? '', now),
    })
  }
  return out
}

/** 解析记录里 /usage 留下的结构化数据（usageReport.rate_limits.limits） */
export const limitsFromReport = (report: unknown): Limit[] => {
  const limits = (report as { rate_limits?: { limits?: unknown } } | undefined)?.rate_limits?.limits
  if (!Array.isArray(limits)) return []
  return limits
    .filter(one => one && typeof one === 'object' && typeof (one as { percent?: unknown }).percent === 'number')
    .map(one => {
      const item = one as { kind?: string; group?: string; percent: number; resets_at?: string; scope?: string | null }
      const kind = String(item.kind ?? item.group ?? '')
      const label =
        kind === 'session'
          ? '5 小时'
          : kind.startsWith('weekly')
            ? item.scope
              ? `本周 · ${item.scope}`
              : '本周'
            : kind
      return {
        key: kind === 'session' ? 'session' : kind,
        label,
        percent: item.percent,
        resetsAt: item.resets_at ? Date.parse(item.resets_at) || 0 : 0,
      }
    })
}

/** 各型号的上下文窗口大小（token） */
export const contextWindowFor = (model: string): number => {
  if (/\[1m\]/i.test(model)) return 1_000_000
  if (/claude-(opus|sonnet|fable|haiku)-5/i.test(model)) return 1_000_000
  return 200_000
}

export const formatTokens = (n: number): string => {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(n >= 100_000 ? 0 : 1)}k`
  return String(n)
}

export const formatReset = (at: number, now: number): string => {
  if (!at) return ''
  const date = new Date(at)
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = `${pad(date.getHours())}:${pad(date.getMinutes())}`
  const left = at - now
  const day = new Date(now).toDateString() === date.toDateString() ? '今天' : `${date.getMonth() + 1}月${date.getDate()}日`
  if (left <= 0) return `${day} ${time} 已重置`
  const hours = Math.floor(left / 3_600_000)
  const minutes = Math.floor((left % 3_600_000) / 60_000)
  const remain = hours >= 24 ? `${Math.floor(hours / 24)} 天 ${hours % 24} 小时` : hours > 0 ? `${hours} 小时 ${minutes} 分` : `${minutes} 分钟`
  return `${day} ${time} 重置（还有 ${remain}）`
}

/** 找第二账号用的 claude 程序：默认装在 ~/.local/bin */
export async function findClaude($: EngineInterface, home: string, configured: string): Promise<string> {
  if (configured.trim()) return configured.trim()
  for (const candidate of [`${home}/.local/bin/claude.exe`, `${home}/.local/bin/claude`]) {
    if (await $.fs.exists(candidate).catch(() => false)) return candidate
  }
  return 'claude'
}
