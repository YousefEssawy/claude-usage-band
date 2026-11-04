# usage-band

A compact band above the Claude Code prompt that shows how much of your context and plan limits you have used, and where the session stands, in three rows.

```
Context 19%                5-hour 20%  pace 41%        Weekly 18%  pace 96%
━━━──────────  189k / 1M   ━━━─────────  resets 2h 34m  ━━──────────  resets 5d 16h
my-project  ⎇ feature/login   40m · 10 prompts · $3.98 · idle 2m · last 6s · cache 98%
```

On the desktop app the bars are drawn as graphics; in the terminal they are text.

## What it shows

| Item | Meaning |
|---|---|
| Context | Context window used, tokens used / window size. Shows `compact soon` from 70%, otherwise the number of compactions in this session |
| 5-hour, Weekly | Plan limit used, time until it resets, and `pace`: where usage lands at reset if you keep the pace so far (shown once a tenth of the window has passed and only when it is above the current value) |
| Folder and branch | The session's folder and its git branch (no branch outside a git repository) |
| Session line | Session length, prompts sent, cost, idle time since the last turn ended (`working` while a turn runs), the last turn's length and the prompt cache hit rate |

Colours: green below 70%, yellow from 70%, red from 90%. A toast warns when a limit reaches 80% and again at 95%.

Subagent turns and compactions of subagents are not counted.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install usage-band --marketplace YousefEssawy/claude-usage-band
```

Answer `y` to add the marketplace, then pick a scope (user scope keeps it on in every session).

From a shell:

```bash
claude plugin install usage-band --marketplace YousefEssawy/claude-usage-band
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `YousefEssawy/claude-usage-band`, then **Add plugin**.

## Develop

```bash
claude plugin validate .
claude plugin test .
```

Run it from a local checkout with `claude --plugin-dir <this folder>`.

## License

MIT
