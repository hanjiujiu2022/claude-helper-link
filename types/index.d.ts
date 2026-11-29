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
}

declare module 'claude-code' {
  interface PluginState {
    'helper-link': {
      runs: Shaped<Run[]>
      offsets: Shaped<Record<string, number>>
      selected: Shaped<string>
      expanded: Shaped<string[]>
      isFollowing: Shaped<boolean>
    }
  }
}
