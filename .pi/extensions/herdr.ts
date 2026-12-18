/**
 * herdr.ts — pi <-> herdr bridge for the gde dev environment.
 *
 * Tools:
 * - herdr: typed actions over live terminals: ls, get, read, send, wait,
 *   interrupt, kill, rm, templates — thin wrappers over herdr-core (hc).
 * - herdr_panel: show/hide/toggle the Changes (live git diff), Files, and
 *   sidebar panels.
 *
 * Single-stream design: no worker-spawning tool — the local llama-server
 * serves one generation at a time, so extra agents cause prefill thrash.
 * Roles run inline via prompt templates (/review, /explain, /test).
 *
 * Also:
 * - OSC 777 desktop notification when pi settles (herdr's terminals are
 *   Ghostty-based). Herdr also tracks pi's working/blocked/done state
 *   natively (OSC 7501), so attention toasts mostly work out of the box.
 * - Startup check that herdr-core is reachable.
 *
 * Source of truth: gde/.pi/extensions/herdr.ts (version-controlled),
 * symlinked into ~/.pi/agent/extensions/ so every pi session can use it.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { readFileSync } from "node:fs";

const execFileAsync = promisify(execFile);

// herdr-core and herdr-app are on PATH (~/.local/bin); fall back to absolute
// paths in case the extension host's PATH is stripped.
const BIN_CACHE = new Map<string, string>();

async function resolveBin(name: string): Promise<string | null> {
	const cached = BIN_CACHE.get(name);
	if (cached) return cached;
	for (const candidate of [name, `${process.env.HOME}/.local/bin/${name}`]) {
		const r = await tryExec(candidate, ["--version"], 10_000);
		if (r.code === 0) {
			BIN_CACHE.set(name, candidate);
			return candidate;
		}
	}
	return null;
}

interface HcResult {
	code: number;
	stdout: string;
	stderr: string;
}

async function tryExec(bin: string, args: string[], timeoutMs: number): Promise<HcResult> {
	try {
		const { stdout, stderr } = await execFileAsync(bin, args, { maxBuffer: 8 * 1024 * 1024, timeout: timeoutMs });
		return { code: 0, stdout, stderr };
	} catch (err) {
		const e = err as { code?: number | string; stdout?: string; stderr?: string; message?: string };
		return {
			code: typeof e.code === "number" ? e.code : 1,
			stdout: e.stdout ?? "",
			stderr: e.stderr ?? e.message ?? String(err),
		};
	}
}

async function hc(args: string[], timeoutMs = 60_000): Promise<HcResult> {
	const bin = await resolveBin("herdr-core");
	if (!bin) return { code: 127, stdout: "", stderr: "herdr-core (hc) not found on PATH or ~/.local/bin" };
	return tryExec(bin, args, timeoutMs);
}

async function herdrApp(args: string[], timeoutMs = 30_000): Promise<HcResult> {
	const bin = await resolveBin("herdr-app");
	if (!bin) return { code: 127, stdout: "", stderr: "herdr-app not found on PATH or ~/.local/bin" };
	return tryExec(bin, args, timeoutMs);
}

// Best-effort: is the side panel currently showing this child? Reads the
// active layout's saved click state; defaults to "show" when unreadable.
async function panelToggleState(panel: string): Promise<boolean> {
	try {
		const status = await herdrApp(["status"], 10_000);
		const layoutName = parseJson(status.stdout)?.layout;
		if (typeof layoutName !== "string") return true;
		const statePath = `${process.env.HOME}/.config/herdr-app/layouts/.state/${layoutName}.json`;
		const nodes = parseJson(readFileSync(statePath, "utf8"))?.nodes as
			| Record<string, { hidden?: boolean; active?: string }>
			| undefined;
		if (!nodes) return true;
		const showing = nodes.panel?.hidden === false && nodes["panel-body"]?.active === panel;
		return !showing;
	} catch {
		return true;
	}
}

function result(text: string) {
	return { content: [{ type: "text" as const, text }], details: {} };
}

function parseJson(s: string): Record<string, unknown> | null {
	try {
		const v = JSON.parse(s);
		return v !== null && typeof v === "object" ? (v as Record<string, unknown>) : null;
} catch {
		return null;
	}
}


export default function herdrExtension(pi: ExtensionAPI) {
	pi.registerTool({
		name: "herdr",
		label: "Herdr",
		description:
			"Typed actions over herdr terminals (herdr-core CLI): ls (list live terminals, JSON), " +
			"get (one terminal's state), read (screen + history), send (paste text + Enter), " +
			"wait (until it stops working, a message arrives, or check-in timeout; children=all|any " +
			"waits on child terminals instead), interrupt (stop its current turn), kill (end it), " +
			"rm (remove its record), templates (list hc templates).",
		parameters: Type.Object({
			action: Type.String({ description: "ls | get | read | send | wait | interrupt | kill | rm | templates" }),
			terminal: Type.Optional(Type.String({ description: "Terminal id (t7), name, or machine/t7. Required except for ls and templates." })),
			text: Type.Optional(Type.String({ description: "Message for send." })),
			lines: Type.Optional(Type.Number({ description: "read: history lines (default 120)." })),
			children: Type.Optional(Type.String({ description: "wait: all | any — wait on child terminals instead of one terminal." })),
			output: Type.Optional(Type.String({ description: "wait: end when this text appears in new output (plain programs)." })),
			timeout_s: Type.Optional(Type.Number({ description: "wait: check-in seconds (default 180)." })),
		}),
		async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
			const t = params.terminal;
			switch (params.action) {
				case "ls": {
					const r = await hc(["ls", "--json"]);
					return result(r.code === 0 ? r.stdout.trim() : `hc ls failed: ${r.stderr.trim()}`);
				}
				case "templates": {
					const r = await hc(["templates"]);
					return result((r.stdout || r.stderr).trim());
				}
				case "get": {
					if (!t) return result("herdr: action=get needs a terminal.");
					const r = await hc(["get", t, "--json"]);
					return result(r.code === 0 ? r.stdout.trim() : `hc get failed: ${r.stderr.trim()}`);
				}
				case "read": {
					if (!t) return result("herdr: action=read needs a terminal.");
					const r = await hc(["read", t, "--lines", String(params.lines ?? 120)], 60_000);
					return result(r.code === 0 ? r.stdout : `hc read failed: ${r.stderr.trim()}`);
				}
				case "send": {
					if (!t) return result("herdr: action=send needs a terminal.");
					if (!params.text) return result("herdr: action=send needs text.");
					const r = await hc(["send", t, params.text], 120_000);
					return result(r.code === 0 ? `sent to ${t}` : `hc send failed: ${r.stderr.trim()}`);
				}
				case "wait": {
					if (params.children !== undefined) {
						if (params.children !== "all" && params.children !== "any") {
							return result("herdr: children must be 'all' or 'any'.");
						}
						const r = await hc(["wait", "--children", params.children, "--json"], 300_000);
						return result((r.stdout || r.stderr).trim());
					}
					if (!t) return result("herdr: action=wait needs a terminal, or children=all|any.");
					const args = ["wait", t, "--json"];
					if (params.timeout_s) args.push("--timeout", String(params.timeout_s));
					if (params.output) args.push("--output", params.output);
					const r = await hc(args, ((params.timeout_s ?? 180) + 60) * 1000);
					return result((r.stdout || r.stderr).trim());
				}
				case "interrupt": {
					if (!t) return result("herdr: action=interrupt needs a terminal.");
					const r = await hc(["interrupt", t], 60_000);
					return result(r.code === 0 ? `interrupted ${t}` : `hc interrupt: ${r.stderr.trim()}`);
				}
				case "kill": {
					if (!t) return result("herdr: action=kill needs a terminal.");
					const r = await hc(["kill", t], 30_000);
					return result(r.code === 0 ? `killed ${t}` : `hc kill: ${r.stderr.trim()}`);
				}
				case "rm": {
					if (!t) return result("herdr: action=rm needs a terminal.");
					const r = await hc(["rm", t], 30_000);
					return result(r.code === 0 ? `removed ${t}` : `hc rm: ${r.stderr.trim()}`);
				}
				default:
					return result(`herdr: unknown action "${params.action}". Use: ls, get, read, send, wait, interrupt, kill, rm, templates.`);
			}
		},
	});

	// -------------------------------------------------------- window panels
	pi.registerTool({
		name: "herdr_panel",
		label: "Herdr Panel",
		description:
			"Show, hide, or toggle a Herdr window panel beside the terminals: " +
			"changes (live git diff of the focused repo — re-renders as files change), " +
			"files (file browser), sidebar. changes/files open the side panel with that " +
			"view; show it when the person wants to review edits.",
		parameters: Type.Object({
			action: Type.String({ description: "show | hide | toggle" }),
			panel: Type.Optional(Type.String({ description: "changes (default) | files | sidebar" })),
		}),
		async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
			const action = params.action;
			if (action !== "show" && action !== "hide" && action !== "toggle") {
				return result("herdr_panel: action must be show, hide, or toggle.");
			}
			const panel = params.panel ?? "changes";
			if (!["changes", "files", "sidebar"].includes(panel)) {
				return result(`herdr_panel: unknown panel "${panel}". Use: changes, files, sidebar.`);
			}

			// The sidebar is a top-level node; changes/files live inside the "panel"
			// column's "panel-body" stack — select the child, then show the column.
			if (panel === "sidebar") {
				const r = await herdrApp(["do", `layout.${action}`, JSON.stringify({ id: "sidebar" })]);
				if (r.code !== 0) return result(`herdr_panel failed: ${(r.stderr || r.stdout).trim()}`);
				return result(`layout.${action} {id:"sidebar"} ok`);
			}

			const show = action === "show" || (action === "toggle" && (await panelToggleState(panel)));
			const calls = show
				? [
						herdrApp(["do", "layout.select", JSON.stringify({ stack: "panel-body", child: panel })]),
						herdrApp(["do", "layout.show", JSON.stringify({ id: "panel" })]),
				]
				: [herdrApp(["do", "layout.hide", JSON.stringify({ id: "panel" })])];
			const outs = await Promise.all(calls);
			const bad = outs.find((o) => o.code !== 0);
			if (bad) return result(`herdr_panel failed: ${(bad.stderr || bad.stdout).trim()}`);
			return result(`panel "${panel}" ${show ? "shown" : "hidden"}`);
		},
	});

	// ------------------------------------------------------------- misc bits
	pi.on("agent_settled", async () => {
		// Desktop notification via OSC 777 (herdr's terminals are Ghostty-based).
		if (process.stdout.isTTY) {
			process.stdout.write("\x1b]777;notify;Pi;Ready for input\x07");
		}
	});

	pi.on("session_start", async (_event, ctx) => {
		const bin = await resolveBin("herdr-core");
		if (!bin) {
			ctx.ui.notify("herdr-core (hc) not found — herdr tools will fail", "warning");
		}
	});
}