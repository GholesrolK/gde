# gde — dev-environment control plane

This repo is the command center for Ahmed's development environment: **pi** (AI coding agent) + **herdr** (GUI terminal multiplexer) + **herdr-core** (`hc`, the terminal/agent CLI). Project code lives in sibling repos under `~/project/`; this repo holds the glue: docs, extensions, conventions.

## How the pieces fit

- **pi** runs inside a herdr terminal and reads this file on start. `$HC_TERMINAL_ID` (set by hc) names the terminal the current pi runs in — for the lead, that's where workers report (see Working rules); for a worker, it's its own terminal.
- **herdr** shows spaces/tabs/panes. Drive the window with the `herdr-app` skill (`herdr-app do space.new / tab.new / pane.split ...`).
- **herdr-core** (`hc`, on PATH) runs and coordinates persistent terminals and agents: `hc run --bg`, `hc send`, `hc wait`, `hc read`, `hc ls`. Drive it with the `herdr-core` skill.
- **Skills** (`~/.agents/skills/`): `herdr-core`, `herdr-app`, `archify`, `archify-pr`.
- **Inline role prompts** (`~/.pi/agent/prompts/`): `/review`, `/explain`, `/test` — role checklists that run in the current session (single-stream friendly; they replace spawned worker agents).
- **`.pi/extensions/herdr.ts`** (here, symlinked into `~/.pi/agent/extensions/`): `herdr` (ls/get/read/send/wait/...) and `herdr_panel` (Changes/Files/sidebar panels) tools; OSC 777 desktop notification when pi settles. The project-local copy needs a one-time trust grant (`/trust`).
- **Diff review + file tree**: the side panel (`panel-body` stack) holds two views — `changes` (live git diff of the focused repo, re-renders as files change) and `files` (project tree with read-only previews). Keys: **`ctrl-shift-d`** shows the diff view, **`ctrl-shift-a`** shows the Files tree — pressing either again hides the panel (first press opens, second toggles; handled by the **`sheet-tabs-gde`** clone's command loop, since herdr keys can't express stateful toggles). The `herdr_panel` tool does the same programmatically. The window runs the personal **`gde` layout** (clone of `main`) with **`changes-vim`**, **`files-vim`**, and **`sheet-tabs-gde`** mod clones: single click previews (diff / file), **double-click (or ctrl/cmd+click) opens the file in a new tab with vim**. Cloned layouts/mods are frozen — they get no herdr updates; re-clone after major upgrades.

## Working rules

- **One inference stream — no worker agents by default.** The local llama-server serves one generation at a time; spawning agents causes prefill thrash that beats any parallelism gain (decided 2026-12-18). This pi works sequentially; roles are the inline prompt templates (`/review`, `/explain`, `/test`), not spawned agents.
- Slow non-inference commands (builds, tests, installs, servers) run in hc terminals (`hc run --bg` + `hc wait`, then `hc read`) so pi stays reachable — programs don't compete for the LLM stream.
- When the person wants to see what you changed, show the `changes` panel (`herdr_panel` show / `ctrl-shift-d`) — it re-renders live as you edit. Summarize diffs inline on request.
- Codebase understanding: build a living atlas with **archify** → `docs/atlas/`; review branches/PRs with **archify-pr**.
- Scratch (`.archify/` candidates) stays untracked; final artifacts get copied into `docs/`.

## Layout

- `docs/` — notes, guides, and the diagram atlas (`docs/atlas/`).
- `.pi/extensions/` — project-local pi extensions (loaded only once the project is trusted, e.g. via `/trust`).

## Environment facts

- pi 1.10.0; local model via llama-server (127.0.0.1:8080); thinking level from `PI_REASONING_LEVEL`.
- herdr-app 0.1.21, herdr-core (`hc`) 0.1.23 (as of 2026-12-18) — hc is on PATH (`~/.local/bin`); note worker shells get that PATH but not `~/.pi/agent/bin`, so template commands use `$HOME/.pi/agent/bin/pi`.
- Single inference stream: no parallel agents by default (prefill thrash outweighs parallelism on one llama-server stream).
- Toolchain: git, node, npm, python3, rg, fd, fzf, jq.