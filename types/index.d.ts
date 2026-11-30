// 一条聊天记录：派活（ask）、第二账号的回复（reply）、工具调用（tool，结果挂在上面）、错误、备注
export type MessageKind = 'ask' | 'reply' | 'tool' | 'error' | 'note'

export type Message = {
  kind: MessageKind
  at: number
  text: string
  // 工具调用才有
  toolId?: string
  toolName?: string
  result?: string
  isFailed?: boolean
  isAnswered?: boolean
}

export type Run = {
  id: string
  cwd: string
  task: string
  startedAt: number
  endedAt: number
  touchedAt: number
  isDone: boolean
  costUsd: number
  toolCount: number
  messages: Message[]
  // 上下文：最近一次回复时送进模型的 token 数，和用的型号
  contextTokens: number
  model: string
  // 最近一次压缩上下文的时间（毫秒），0 表示没压缩过
  compactedAt: number
}

// 第二账号的一项限额（5 小时、本周……）
export type Limit = {
  key: string
  label: string
  percent: number
  resetsAt: number
}

export type Names = { me: string; helper: string }

export type Limits = {
  items: Limit[]
  checkedAt: number
  error: string
}

declare module 'claude-code' {
  interface PluginState {
    'helper-link': {
      runs: Shaped<Run[]>
      offsets: Shaped<Record<string, number>>
      selected: Shaped<string>
      expanded: Shaped<string[]>
      isFollowing: Shaped<boolean>
      limits: Shaped<Limits>
      // 在面板里改的名字（空字符串 = 没改，用设置文件里的或默认的）
      names: Shaped<Names>
      isEditingNames: Shaped<boolean>
    }
  }
}
