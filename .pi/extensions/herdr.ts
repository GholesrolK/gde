/**
 * herdr.ts — pi <-> herdr bridge for the gde dev environment.
 *
 * Tools:
 * - herdr_worker: delegate a task to a worker agent in a persistent herdr
 *   terminal (hc template: reviewer / tester / explainer, or plain pi).
 *   collect=true (default) waits for the worker, returns its final screen,
 *   then kills+removes it unless keep=true.
 * - herdr: typed actions over live terminals: ls, get, read, send, wait,
 *   interrupt, kill, rm, templates — thin wrappers over herdr-core (hc).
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

const NAME_RE = /^[a-z0-9_-]{1,32}$/;

export default function herdrExtension(pi: ExtensionAPI) {
	// ---------------------------------------------------------------- worker
	pi.registerTool({
		name: "herdr_worker",
		label: "Herdr Worker",
		description:
			"Delegate a task to a worker agent running in a persistent herdr terminal. " +
			"Launches `hc run --bg` with a template (reviewer, tester, explainer) or plain pi. " +
			"collect=true (default) waits for the worker to settle, returns its final screen output, " +
			"then kills and removes the terminal unless keep=true. The worker is told to report back " +
			"via hc send when done or stuck; with collect=true you get its output directly.",
		parameters: Type.Object({
			task: Type.String({
				description:
					"Exact, tightly-scoped task: what to do, which files/area, what to report. " +
					"Do not include report-address instructions; the tool adds them.",
			}),
			name: Type.Optional(Type.String({ description: "Terminal name: 1-32 chars of a-z 0-9 - _ . Default: auto-generated." })),
			template: Type.Optional(Type.String({ description: "hc template name: reviewer | tester | explainer. Omit for a plain pi worker." })),
			cwd: Type.Optional(Type.String({ description: "Working directory for the worker. Default: current directory." })),
			collect: Type.Optional(Type.Boolean({ description: "Wait for the worker and return its output. Default: true." })),
			timeout_s: Type.Optional(Type.Number({ description: "Hard deadline in seconds when collect=true. Default: 300, max 1800." })),
			keep: Type.Optional(Type.Boolean({ description: "Keep the terminal alive after collecting, for follow-up turns. Default: false." })),
		}),
		async execute(_toolCallId, params, _signal, _onUpdate, _ctx) {
			if (params.name && !NAME_RE.test(params.name)) {
				return result("herdr_worker: name must be 1-32 chars of a-z 0-9 - _ (no spaces, no uppercase).");
			}
			const name = params.name ?? `w-${Date.now().toString(36).slice(-5)}`;
			const cwd = params.cwd ?? process.cwd();

			// Tell the worker how to report back to us (this pi's herdr terminal),
			// matching the hc manual's delegate pattern.
			let task = params.task;
			const lead = process.env.HC_TERMINAL_ID;
			if (lead && !task.includes("hc send")) {
				task += ` Report with hc send ${lead} when done or stuck.`;
			}

			const runArgs = params.template
				? ["run", "--bg", "--json", "--name", name, "--cwd", cwd, params.template, task]
				: ["run", "--bg", "--json", "--name", name, "--cwd", cwd, "pi", "--approve", task];

			const launch = await hc(runArgs, 120_000);
			if (launch.code !== 0) {
				return result(`herdr_worker: launch failed (exit ${launch.code}).\n${(launch.stderr || launch.stdout).trim()}`);
			}

			let warning = "";
			const info = parseJson(launch.stdout);
			const fm = info?.first_message as { sent?: boolean; reason?: string } | undefined;
			if (fm && fm.sent === false) {
				warning =
					`\nWARNING: the first message was NOT sent (${fm.reason ?? "unknown reason"}). ` +
					`The worker may be sitting at a dialog: inspect with herdr {action:"read", terminal:"${name}"}, ` +
					`resolve it, then send the task with herdr {action:"send", ...}. Do not blindly resend.`;
			}

			if (params.collect === false) {
				return result(
					`Worker "${name}" started in the background.${warning}\n` +
						`Watch it with herdr {action:"wait", terminal:"${name}"} then {action:"read", terminal:"${name}"}, ` +
						`or wait for its report to arrive tagged <hc from="${name}">.`,
				);
			}

			// Wait in bounded check-in slices until the worker settles or the deadline hits.
			const timeoutS = Math.max(30, Math.min(params.timeout_s ?? 300, 1800));
			const deadline = Date.now() + timeoutS * 1000;
			let reason = "unknown";
			while (Date.now() < deadline) {
				const remain = Math.max(15, Math.ceil((deadline - Date.now()) / 1000));
				const wait = await hc(["wait", name, "--json", "--timeout", String(remain)], (remain + 60) * 1000);
				const w = parseJson(wait.stdout);
				reason = typeof w?.reason === "string" ? w.reason : "unknown";
				if (reason !== "timeout") break; // done / message / exit / error / ...
			}

			const read = await hc(["read", name, "--lines", "150"], 60_000);
			const screen = (read.stdout || read.stderr).trim();

			let out = `Worker "${name}" settled (wait reason: ${reason}).\n--- final screen ---\n${screen || "(empty screen)"}`;
			if (params.keep !== true) {
				await hc(["kill", name], 30_000);
				await hc(["rm", name], 30_000);
				out += "\n(terminal killed and removed; pass keep=true to retain it for follow-up turns)";
			}
			return result(out + warning);
		},
	});

	// ------------------------------------------------------------- herdr ops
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
			"files (file browser), sidebar. Show the changes panel when the person " +
			"wants to review edits; it updates live while you edit.",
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
			const r = await herdrApp(["do", `layout.${action}`, JSON.stringify({ id: panel })]);
			if (r.code !== 0) return result(`herdr_panel failed: ${(r.stderr || r.stdout).trim()}`);
			return result(`layout.${action} {id:"${panel}"} ok`);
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