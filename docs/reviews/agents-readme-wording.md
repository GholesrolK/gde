# Wording/structure review: AGENTS.md and docs/README.md

Scope: wording and structure only; read-only. All factual claims in both files
were verified against the repo and skills (symlink, versions, `hc get --json`
`parent` field, `herdr-app do` syntax, `.archify/` gitignore, OSC 777 in
`.pi/extensions/herdr.ts:262-264`). No errors found in any factual claim.

**Counts: 0 critical / 2 minor / 3 hints**

## Minor

1. **docs/README.md:5-9** — The Atlas section lists two diagrams as if they
   exist ("how pi ↔ herdr ↔ hc ↔ workers fit together (architecture)",
   "the delegate → wait → collect → report loop (workflow)"), but
   `docs/atlas/` is empty. Either generate them with archify or mark them as
   planned (the "more as projects grow" line implies the first two are done).

2. **AGENTS.md:11** — "Inside herdr, `$HC_TERMINAL_ID` is pi's terminal
   address" is imprecise in a way that can mislead: the variable is set by
   herdr-core (hc), not herdr, and it names the terminal the *current process*
   runs in. Workers (also pi) read this same file, and their
   `$HC_TERMINAL_ID` is their own terminal, not the lead's. Suggested:
   "`$HC_TERMINAL_ID` is the address of the terminal you're running in (set by
   hc)".

## Hints

3. **AGENTS.md, Layout section** — "`.pi/extensions/` — project-local pi
   extensions (loaded after project trust)" is awkward; suggest "loaded only
   once the project is trusted (`/trust`)". Same section describes `docs/` as
   holding "notes, guides, and the diagram atlas", but `docs/` currently holds
   only README.md and an empty `atlas/` (same root cause as finding 1).

4. **AGENTS.md, Environment facts** — Hard-pinned versions (pi 1.10.0,
   herdr-app 0.1.21, hc 0.1.23) are accurate today (verified via
   `--version`) but will silently go stale. Consider an "as of <date>" marker
   or dropping the pins.

5. **docs/README.md:11** — `.archify/<type>-<slug>-<timestamp>/` is looser
   than archify's actual convention `<type>-<slug>-<YYYYMMDD-HHMMSS>/`
   (archify SKILL.md:12); align the placeholder. The Notes section's example
   filenames (`herdr-layouts.md`, `worker-templates.md`) don't exist yet —
   fine as "e.g.", but could be labeled as the naming convention for future
   notes.