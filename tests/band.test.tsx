import { expect, test } from 'claude-code/testing'

const NOW = Date.parse('2026-11-04T12:00:00Z')
const HOUR = 3600_000

const BAND = {
  plugin: 'usage-band',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isWorking: false, maxRows: 20, bodyColumns: 120, scroll: { offset: 0, bodyRows: 20 }, view: {} },
} as const

test('the band shows context, both limits with pace, and the session line on every surface', async ($, on) => {
  on('clock.now', () => ({ value: NOW }))
  on('session.usage', () => ({
    value: {
      startedAt: NOW - 3 * 60_000,
      context: { tokens: 114_000, window: 1_000_000, percent: 11 },
      // 5-hour window half gone at 40%: on pace for 80%.
      rateLimits: [
        { kind: 'five_hour', percentUsed: 40, resetsAt: new Date(NOW + 2.5 * HOUR).toISOString() },
        { kind: 'seven_day', percentUsed: 18, resetsAt: new Date(NOW + 137 * HOUR).toISOString() },
      ],
      cost: { usd: 0.86 },
    },
  }))
  on('session.cwd', () => ({ value: 'D:\\Work\\demo' }))
  on('process.run', () => ({ value: { exitCode: 0, stdout: 'feature/demo\n', stderr: '' } }))
  on('clock.every', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: 'D:\\Work\\demo', surface: 'desktop', isInteractive: true })

  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    expect(await ui.find({ type: 'Text', text: /^Context$/ })).toBeDefined()
    expect((await ui.find({ type: 'Text', text: /114k/ }))?.text).toBe('114k / 1M')
    expect((await ui.find({ type: 'Text', text: /^pace/ }))?.text).toBe('pace 80%')
    expect((await ui.find({ type: 'Text', text: /resets 2h/ }))?.text).toBe('resets 2h 30m')
    expect((await ui.find({ type: 'Text', text: /^demo/ }))?.text).toBe('demo  ⎇ feature/demo')
    expect((await ui.find({ type: 'Text', text: /prompts/ }))?.text).toBe('3m · 0 prompts · $0.86')
    await ui.unmount()
  }
})
