import { atom, read, update } from 'claude-code'
import type { ElementTable, EngineInterface as Engine, Register } from 'claude-code'

import type { Limit, Stats, Usage, Workspace } from '../types'

const usageAtom = atom({ plugin: 'usage-band', key: 'usage' } as const, null)
const statsAtom = atom({ plugin: 'usage-band', key: 'stats' } as const, {
  prompts: 0,
  lastTurnSec: null,
  lastModel: null,
  compacts: 0,
  cacheRead: 0,
  cacheTotal: 0,
} as Stats)
const nowAtom = atom({ plugin: 'usage-band', key: 'now' } as const, 0)
const workspaceAtom = atom({ plugin: 'usage-band', key: 'workspace' } as const, null)

const WINDOW_MS: Record<string, number> = {
  five_hour: 5 * 3600_000,
  seven_day: 7 * 86400_000,
}

// Redraws idle time and reset countdowns between events.
const TICK_MS = 60_000

type Level = 'success' | 'warning' | 'error'

const LEVEL_HEX: Record<Level, string> = { success: '#3fb950', warning: '#d29922', error: '#f85149' }

function level(percent: number): Level {
  if (percent >= 90) return 'error'
  if (percent >= 70) return 'warning'
  return 'success'
}

function clamp(percent: number): number {
  return Math.max(0, Math.min(100, percent))
}

function duration(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  if (totalSec < 60) return `${totalSec}s`
  const totalMin = Math.floor(totalSec / 60)
  const d = Math.floor(totalMin / 1440)
  const h = Math.floor((totalMin % 1440) / 60)
  const m = totalMin % 60
  if (d > 0) return `${d}d ${h}h`
  if (h > 0) return `${h}h ${m}m`
  return `${m}m`
}

function tokens(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`
  if (n >= 1000) return `${Math.round(n / 1000)}k`
  return `${n}`
}

function label(kind: string): string {
  if (kind === 'five_hour') return '5-hour'
  if (kind === 'seven_day') return 'Weekly'
  return kind
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`
}

// Where usage lands at reset if the rest of the window goes at the pace so far.
// Null in the first tenth of a window, where the pace says nothing yet.
function projected(l: Limit, now: number): number | null {
  const windowMs = WINDOW_MS[l.kind]
  if (!windowMs || !l.resetsAt) return null
  const elapsed = windowMs - (Date.parse(l.resetsAt) - now)
  if (elapsed < windowMs * 0.1) return null
  return Math.round((l.percentUsed * windowMs) / elapsed)
}

function toUsage(u: {
  context: { tokens?: number; window: number; percent?: number }
  rateLimits: Limit[]
  cost?: { usd: number }
}, startedAt: number): Usage {
  return {
    startedAt,
    contextTokens: u.context.tokens,
    contextWindow: u.context.window,
    contextPercent: u.context.percent,
    limits: u.rateLimits.map(l => ({ kind: l.kind, percentUsed: l.percentUsed, resetsAt: l.resetsAt })),
    costUsd: u.cost?.usd,
  }
}

async function refresh($: Engine) {
  const u = await $.session.usage()
  await update($, usageAtom, () => toUsage(u, u.startedAt))
  const now = await $.clock.now()
  await update($, nowAtom, () => now)
}

function folderName(cwd: string): string {
  const parts = cwd.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? cwd
}

// Branch is null outside a git repository, or when git cannot run.
async function refreshWorkspace($: Engine) {
  const cwd = await $.session.cwd()
  let branch: string | null = null
  try {
    const r = await $.process.run(['git', 'rev-parse', '--abbrev-ref', 'HEAD'], { cwd, timeoutMs: 3000 })
    if (r.exitCode === 0) branch = r.stdout.trim() || null
  } catch {}
  const workspace: Workspace = { folder: folderName(cwd), branch }
  await update($, workspaceAtom, () => workspace)
}

type Metric = { key: string; title: string; percent: number; detail: string; note?: { text: string; level: Level | 'dim' } }

function svgBar(percent: number): string {
  const fill = clamp(percent)
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 6" preserveAspectRatio="none">'
    + '<rect width="100" height="6" rx="3" fill="#8b949e" fill-opacity="0.25"/>'
    + `<rect width="${fill}" height="6" rx="3" fill="${LEVEL_HEX[level(percent)]}"/></svg>`
}

function textBar(percent: number, width: number): string {
  const filled = Math.round((clamp(percent) / 100) * width)
  return '━'.repeat(filled) + '─'.repeat(width - filled)
}

// Bar width: CSS pixels on graphic surfaces, columns on the terminal.
const BAR_PX = 96
const BAR_COLS = 10

// Two rows per column: title, percent and note; then the bar and its detail.
function metricColumn(ui: ElementTable, m: Metric, isGraphic: boolean) {
  const { Box, Text } = ui
  const Svg = 'Svg' in ui ? ui.Svg : undefined
  return (
    <Box key={m.key} flexDirection="column" flexShrink={0}>
      <Box flexDirection="row" gap={1}>
        <Text dimColor size="footnote">{m.title}</Text>
        <Text size="footnote" weight="semibold" color={level(m.percent)}>{`${m.percent}%`}</Text>
        {m.note
          ? m.note.level === 'dim'
            ? <Text dimColor size="footnote">{m.note.text}</Text>
            : <Text size="footnote" color={m.note.level}>{m.note.text}</Text>
          : null}
      </Box>
      <Box flexDirection="row" gap={1} alignItems="center">
        {isGraphic && Svg
          ? <Svg source={svgBar(m.percent)} alt={`${m.title} ${m.percent}%`} width={BAR_PX} height={4} />
          : <Text color={level(m.percent)}>{textBar(m.percent, BAR_COLS)}</Text>}
        {m.detail ? <Text dimColor size="footnote">{m.detail}</Text> : null}
      </Box>
    </Box>
  )
}

export const register: Register = on => {
  const warned = new Set<string>()

  on('session.start', async ($, e, next) => {
    const result = await next(e)
    await refresh($)
    await refreshWorkspace($)
    $.clock.every(TICK_MS, async () => {
      const now = await $.clock.now()
      await update($, nowAtom, () => now)
    })
    return result
  })

  // One main-loop turn per prompt; subagent turns (e.agentId set) are left out everywhere.
  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      await update($, statsAtom, s => ({ ...s, prompts: s.prompts + 1 }))
    }
    return next(e)
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    const usage = e.usage
    const now = await $.clock.now()
    await update($, statsAtom, s => ({
      ...s,
      lastTurnSec: Math.round(e.durationMs / 1000),
      lastTurnEndedAt: now,
      lastModel: usage?.model ?? s.lastModel,
      cacheRead: s.cacheRead + (usage?.cache_read_input_tokens ?? 0),
      cacheTotal: s.cacheTotal + (usage
        ? usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
        : 0),
    }))
    await refresh($)
    // A turn may have switched branches.
    await refreshWorkspace($)
    return result
  })

  // Counts the main conversation's compactions that happened: not a precompute, not a skip.
  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && !('skip' in result)) {
      await update($, statsAtom, s => ({ ...s, compacts: (s.compacts ?? 0) + 1 }))
    }
    return result
  })

  on('session.measure', async ($, e, next) => {
    const prev = await read($, usageAtom)
    const startedAt = prev?.startedAt ?? (await $.session.usage()).startedAt
    await update($, usageAtom, () => toUsage(e, startedAt))
    const now = await $.clock.now()
    await update($, nowAtom, () => now)

    for (const l of e.rateLimits) {
      for (const threshold of [80, 95]) {
        const key = `${l.kind}:${threshold}:${l.resetsAt ?? ''}`
        if (l.percentUsed >= threshold && !warned.has(key)) {
          warned.add(key)
          $.ui.toast(`${label(l.kind)} limit at ${l.percentUsed}%`)
        }
      }
    }
    return next(e)
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const usage = await read($, usageAtom)
    if (e.props.hasSurvey || usage === null) return next(e)

    const stats = await read($, statsAtom)
    const workspace = await read($, workspaceAtom)
    const now = (await read($, nowAtom)) || (await $.clock.now())
    const ui = $.ui.resolve(e)
    const { Box, Text } = ui
    const isGraphic = e.surface !== 'terminal'

    const ctxPct = usage.contextPercent ?? 0
    const compacts = stats.compacts ?? 0
    const metrics: Metric[] = [{
      key: 'context',
      title: 'Context',
      percent: ctxPct,
      detail: usage.contextTokens !== undefined
        ? `${tokens(usage.contextTokens)} / ${tokens(usage.contextWindow)}`
        : `${tokens(usage.contextWindow)} window`,
      note: ctxPct >= 70
        ? { text: 'compact soon', level: level(ctxPct) }
        : compacts > 0 ? { text: plural(compacts, 'compact'), level: 'dim' } : undefined,
    }]
    for (const l of usage.limits.filter(x => WINDOW_MS[x.kind])) {
      const proj = projected(l, now)
      metrics.push({
        key: l.kind,
        title: label(l.kind),
        percent: l.percentUsed,
        detail: l.resetsAt ? `resets ${duration(Date.parse(l.resetsAt) - now)}` : '',
        note: proj !== null && proj > l.percentUsed
          ? { text: `pace ${proj > 100 ? '100%+' : `${proj}%`}`, level: level(proj) }
          : undefined,
      })
    }

    const cacheRate = stats.cacheTotal > 0 ? Math.round((stats.cacheRead / stats.cacheTotal) * 100) : null
    const activity = e.props.isWorking
      ? 'working'
      : stats.lastTurnEndedAt !== undefined ? `idle ${duration(now - stats.lastTurnEndedAt)}` : null
    const placeLine = workspace
      ? [workspace.folder, workspace.branch ? `⎇ ${workspace.branch}` : null].filter(Boolean).join('  ')
      : null
    const sessionLine = [
      duration(now - usage.startedAt),
      plural(stats.prompts, 'prompt'),
      usage.costUsd !== undefined ? `$${usage.costUsd.toFixed(2)}` : null,
      activity,
      stats.lastTurnSec !== null ? `last ${duration(stats.lastTurnSec * 1000)}` : null,
      cacheRate !== null ? `cache ${cacheRate}%` : null,
    ].filter(Boolean).join(' · ')

    return (
      <Box flexDirection="column" paddingX={1} rowGap={isGraphic ? 'xs' : 0}>
        <Box flexDirection="row" columnGap={isGraphic ? 'xl' : 3}>
          {metrics.map(m => metricColumn(ui, m, isGraphic))}
        </Box>
        <Box flexDirection="row" gap={2}>
          {placeLine ? <Box flexShrink={0}><Text size="footnote">{placeLine}</Text></Box> : null}
          <Text dimColor size="footnote" wrap="truncate-end">{sessionLine}</Text>
        </Box>
      </Box>
    )
  })
}
