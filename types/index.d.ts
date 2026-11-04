export type Limit = { kind: string; percentUsed: number; resetsAt?: string }

export type Usage = {
  startedAt: number
  contextTokens?: number
  contextWindow: number
  contextPercent?: number
  limits: Limit[]
  costUsd?: number
}

export type Stats = {
  prompts: number
  lastTurnSec: number | null
  // Absent in values stored before idle time was tracked.
  lastTurnEndedAt?: number
  lastModel: string | null
  // Absent in values stored before compactions were counted.
  compacts?: number
  cacheRead: number
  cacheTotal: number
}

export type Workspace = { folder: string; branch: string | null }

declare module 'claude-code' {
  interface PluginState {
    'usage-band': { usage: Usage | null; stats: Stats; now: number; workspace: Workspace | null }
  }
}
