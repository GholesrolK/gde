# SETUP — recreating this environment

This repo is the control plane for the pi + herdr development environment. On a fresh machine (or a fresh pi + herdr session), clone it and run:

```sh
git clone https://github.com/GholesrolK/gde.git ~/project/gde
cd ~/project/gde && bash scripts/setup.sh
```

Then:
1. **Restart herdr** (or `herdr-app do layout.switch '{"name":"gde"}'`) — loads the gde layout, panel mods, and keys. The script never switches your layout on its own.
2. **Start pi in this repo** and approve the project-trust prompt (or run `/trust`) — that's what loads `.pi/extensions/herdr.ts`.
3. **`/reload`** in any active pi session to pick up the prompt templates.

## What the script does

- **Skills**: regenerates `herdr-core` + `herdr-app` SKILL.md in `~/.agents/skills/` from `hc --skill` / `herdr-app --skill` (always current for the installed versions).
- **Prompt templates**: copies `env/prompts/` → `~/.pi/agent/prompts/` (`/review`, `/explain`, `/test`).
- **Extension**: symlinks `.pi/extensions/herdr.ts` → `~/.pi/agent/extensions/` (global — every project gets the `herdr` + `herdr_panel` tools).
- **herdr config** (only while herdr-app is running):
  - `keys.json`: binds `ctrl-shift-a` (Files panel) / `ctrl-shift-d` (diff panel) — first press opens the view, second press hides it.
  - Mods: clones + installs `changes-vim`, `files-vim`, `sheet-tabs-gde` from `env/herdr/mods/` — double-click (or ctrl/cmd+click) a file → vim tab; panel hotkey commands. **Repo version wins on re-runs.**
  - Layout: clones `main` → `gde` and patches it (mod refs, Changes as default view, panel visible).

## What the script does NOT do

- Install **pi**, **herdr-app**, **herdr-core**, or the **llama-server** provider — install those first (versions in use: see AGENTS.md → Environment facts).
- Install the **archify** skills — get them from archify.si (the well-known skill source) if you want diagrams in `docs/atlas/`.
- Configure the **git credential helper** — see below.
- Switch your herdr layout automatically — it won't steal your window.

## GitHub credentials

Pushes authenticate via a git credential helper: `credential.helper` in `~/.gitconfig` points at a script that prints `username=x-access-token` plus a PAT when asked for `github.com`. Keep the PAT **out of this repo** — store it only in the helper (`chmod 600`). A token with `Contents: write` on the gde repo is enough.

## Repo layout

- `AGENTS.md` — the project brain pi reads on start (conventions, working rules).
- `.pi/extensions/herdr.ts` — pi tools: `herdr` (hc actions), `herdr_panel` (panel control).
- `env/prompts/` — `/review`, `/explain`, `/test` prompt templates.
- `env/herdr/mods/` — patched mod sources (clones of herdr's shipped `changes`, `files`, `sheet-tabs`): double-click → vim in the Changes/Files views; panel hotkey commands.
- `scripts/setup.sh` — this script.
- `docs/` — notes + the archify atlas (`docs/atlas/`).

## Single-stream note

The environment is built for **one** llama-server inference stream: no worker agents by default (prefill thrash outweighs any parallelism gain). Roles run inline via the prompt templates; slow non-inference commands (builds, tests) run in hc terminals so pi stays reachable. See AGENTS.md.

## After herdr upgrades

Cloned layouts/mods are frozen — they get no herdr updates. After a major herdr upgrade: re-clone (`layout.clone` / `mod.clone`) and re-run `scripts/setup.sh` to re-apply the patches. The repo's mod versions win — if upstream changed those mods substantially, diff first.