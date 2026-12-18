#!/usr/bin/env bash
# gde environment setup — idempotent. Run from anywhere:
#   bash scripts/setup.sh
#
# Sets up pi + herdr on this machine: skills, prompt templates, the extension
# symlink, and (if herdr-app is running) the gde layout with the panel mods,
# keys, and defaults. Safe to re-run; the repo is the source of truth for the
# files it installs. See SETUP.md for what it does NOT do.
set -uo pipefail

REPO="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
AGENTS_SKILLS="$HOME/.agents/skills"
PI_PROMPTS="$HOME/.pi/agent/prompts"
PI_EXTENSIONS="$HOME/.pi/agent/extensions"
HERDR_APPS="$HOME/.config/herdr-app"

say()  { printf '\n== %s ==\n' "$1"; }
ok()   { printf '  ok: %s\n' "$1"; }
warn() { printf '  WARN: %s\n' "$1"; }

say "dependencies"
for bin in pi herdr-app herdr-core; do
	if command -v "$bin" >/dev/null 2>&1; then ok "$bin"; else warn "$bin not on PATH — install it first"; fi
done

say "skills: herdr-core + herdr-app (regenerated from --skill)"
mkdir -p "$AGENTS_SKILLS/herdr-core" "$AGENTS_SKILLS/herdr-app"
if command -v herdr-core >/dev/null 2>&1; then
	{	printf -- '---\nname: herdr-core\ndescription: "Drive herdr-core (hc): run programs and coding agents in persistent herdr terminals, delegate tasks to named worker agents, send messages, wait, read output, collect results, kill/clean up, run slow commands without blocking, list templates, and use remote machines. Use whenever work should run in a herdr terminal or another agent should be delegated a task."\nmetadata:\n  source: "herdr-core --skill"\n---\n\n'
		herdr-core --skill
	} >"$AGENTS_SKILLS/herdr-core/SKILL.md" && ok "herdr-core skill written"
else
	warn "herdr-core missing — skipped herdr-core skill"
fi
if command -v herdr-app >/dev/null 2>&1; then
	{	printf -- '---\nname: herdr-app\ndescription: "Drive the person'"'"'s Herdr window: create, name, rename, close and switch spaces, tabs and panes; split, zoom, swap, resize and move panes; open terminals; focus and select agents; send keys and text; open overlays, windows and layouts; show or hide things. Use when the person asks to open panes or windows, rearrange the screen, or show something in Herdr."\nmetadata:\n  source: "herdr-app --skill"\n---\n\n'
		herdr-app --skill
	} >"$AGENTS_SKILLS/herdr-app/SKILL.md" && ok "herdr-app skill written"
else
	warn "herdr-app missing — skipped herdr-app skill"
fi

say "prompt templates (/review, /explain, /test)"
mkdir -p "$PI_PROMPTS"
cp "$REPO"/env/prompts/*.md "$PI_PROMPTS"/ && ok "copied to $PI_PROMPTS"

say "pi extension (herdr.ts, global symlink)"
mkdir -p "$PI_EXTENSIONS"
ln -sf "$REPO/.pi/extensions/herdr.ts" "$PI_EXTENSIONS/herdr.ts" && ok "$PI_EXTENSIONS/herdr.ts"

say "herdr config (keys, mods, layout)"
if herdr-app status >/dev/null 2>&1; then
	K="$HERDR_APPS/keys.json"
	if [ -f "$K" ]; then
		tmp="$(mktemp)"
		jq '.global["ctrl-shift-d"] = "sheet-tabs-gde.panel_changes"
		    | .global["ctrl-shift-a"] = "sheet-tabs-gde.panel_files"' "$K" >"$tmp" && mv "$tmp" "$K" && ok "keys.json: ctrl-shift-a/d bound"
	fi

	# Clone the base mod if missing, then install the repo's main.js (repo wins).
	install_mod() {
		local name="$1" base="$2"
		if [ ! -d "$HERDR_APPS/mods/$name" ]; then
			herdr-app do mod.clone "{\"name\":\"$base\",\"as\":\"$name\"}" >/dev/null 2>&1 \
				&& ok "cloned $base -> $name" || { warn "could not clone $base (missing from this herdr version?)"; return 1; }
		fi
		cp "$REPO/env/herdr/mods/$name/main.js" "$HERDR_APPS/mods/$name/main.js" && ok "$name main.js installed"
	}
	install_mod changes-vim changes
	install_mod files-vim files
	install_mod sheet-tabs-gde sheet-tabs

	if [ ! -f "$HERDR_APPS/layouts/gde.json" ]; then
		herdr-app do layout.clone '{"name":"main","as":"gde"}' >/dev/null 2>&1 && ok "cloned layout main -> gde" || warn "could not clone layout"
	fi
	if [ -f "$HERDR_APPS/layouts/gde.json" ]; then
		tmp="$(mktemp)"
		jq 'walk(
			if type == "object" then
				(if .mod? == "files"      then .mod = "files-vim"
				 elif .mod? == "changes"    then .mod = "changes-vim"
				 elif .mod? == "sheet-tabs" then .mod = "sheet-tabs-gde"
				 else . end)
				| (if .id? == "panel-body" then .active = "changes" else . end)
				| (if .id? == "panel"      then .hidden = false     else . end)
			else . end)' "$HERDR_APPS/layouts/gde.json" >"$tmp" && mv "$tmp" "$HERDR_APPS/layouts/gde.json" && ok "gde.json patched (mod refs, Changes default, panel visible)"
	fi

	say "next steps"
	echo "  - restart herdr (or: herdr-app do layout.switch '{\"name\":\"gde\"}') to load layout + keys"
else
	warn "herdr-app not reachable — skipped keys/mods/layout (start herdr, then re-run)"
fi

say "done"
echo "  - pi inside this repo: approve the project-trust prompt (or /trust) to load .pi/extensions"
echo "  - /reload in active pi sessions to pick up new prompt templates"
echo "  - single-stream by design: no worker agents (see AGENTS.md)"