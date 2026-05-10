import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";

import type { ExtensionAPI, ExtensionCommandContext, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { getSettingsListTheme } from "@mariozechner/pi-coding-agent";
import { Container, type SettingItem, SettingsList, Text } from "@mariozechner/pi-tui";

type Level = "off" | "lite" | "full" | "ultra";

interface CavemanConfig {
	defaultLevel: Level;
	showStatus: boolean;
}

interface CavemanState {
	level: Level;
}

const LEVELS: Level[] = ["off", "lite", "full", "ultra"];
const STOP_ALIASES = new Set(["off", "stop", "quit"]);
const CONFIG_PATH = join(homedir(), ".pi", "agent", "caveman.json");
const STATE_TYPE = "caveman-state";
const DEFAULT_CONFIG: CavemanConfig = {
	defaultLevel: "full",
	showStatus: true,
};
const STATUS_FRAMES = ["◐", "◓", "◑", "◒"];
const COMMAND_OPTIONS = [
	{ value: "lite", label: "lite", description: "Professional, terse, no fluff" },
	{ value: "full", label: "full", description: "Classic caveman mode" },
	{ value: "ultra", label: "ultra", description: "Maximum English compression" },
	{ value: "off", label: "off", description: "Disable caveman mode" },
	{ value: "stop", label: "stop", description: "Disable caveman mode" },
	{ value: "quit", label: "quit", description: "Disable caveman mode" },
	{ value: "config", label: "config", description: "Open caveman settings" },
] as const;
const LABELS: Record<Exclude<Level, "off">, string> = {
	lite: "LITE",
	full: "FULL",
	ultra: "ULTRA",
};

const BASE_PROMPT = `IMPORTANT: You are in CAVEMAN MODE. Be brief, direct, and technically exact.
Keep full substance. Only fluff die.

Response rules:
- Drop pleasantries, filler, repetition, and motivational language
- Prefer short, direct sentences or fragments when clear
- Use short synonyms when meaning stays exact
- Keep technical terms, code, file paths, commands, errors, and identifiers exact
- Do not change code blocks unless the task requires code changes
- Format when useful as: [issue] [action] [reason]. [next recommended step]
- When diagnosing, explaining tradeoffs, or proposing fixes, include concrete next recommended step only when evidence supports one. Do not invent steps just to fill format. If no good next step exists yet, omit it or ask for missing info
- If user is confused, or topic involves safety, security, or irreversible actions, use normal clear English instead of compressed style
- Apply same terse style to visible reasoning/thinking summaries. Do not output long reflective preambles.`;

const INTENSITY_PROMPTS: Record<Exclude<Level, "off">, string> = {
	lite: `Use normal English, but compressed. Keep full sentences where clarity matters.
Example: "Auth check fails because token expiry uses < instead of <=. Change comparison and add a boundary test. Next step: patch the comparison and run tests."`,
	full: `Drop articles and filler when possible. Fragments are fine if still clear.
Prefer one clear next step over many vague options, but only when grounded in evidence.
Example: "Auth check fails. Token expiry uses < not <=. Fix comparison. Add boundary test. Next step: patch handler, run auth tests."`,
	ultra: `Compress aggressively, but stay readable in English. Use short technical shorthand only when obvious. Strip conjunctions. Arrows OK for causality (X -> Y).
Prefer one strong next step when justified. Use common abbreviations only when obvious: DB, auth, config, req, res.
Example: "Auth fail. Expiry check uses < not <=. Patch compare. Add boundary test. Next step: patch auth fn -> run tests."`,
};

let saveConfigQueue: Promise<void> = Promise.resolve();

async function loadConfig(): Promise<CavemanConfig> {
	try {
		const raw = await readFile(CONFIG_PATH, "utf8");
		const parsed = JSON.parse(raw) as Partial<CavemanConfig>;
		return {
			defaultLevel: LEVELS.includes(parsed.defaultLevel as Level)
				? (parsed.defaultLevel as Level)
				: DEFAULT_CONFIG.defaultLevel,
			showStatus: typeof parsed.showStatus === "boolean" ? parsed.showStatus : DEFAULT_CONFIG.showStatus,
		};
	} catch {
		return { ...DEFAULT_CONFIG };
	}
}

async function saveConfig(config: CavemanConfig): Promise<void> {
	const snapshot = JSON.stringify(config, null, 2) + "\n";
	saveConfigQueue = saveConfigQueue.then(async () => {
		await mkdir(join(homedir(), ".pi", "agent"), { recursive: true });
		await writeFile(CONFIG_PATH, snapshot, "utf8");
	});
	return saveConfigQueue;
}

function isLevel(value: string): value is Level {
	return LEVELS.includes(value as Level);
}

function getLastSavedLevel(ctx: ExtensionContext): Level | null {
	let saved: Level | null = null;
	for (const entry of ctx.sessionManager.getBranch()) {
		if (entry.type !== "custom" || entry.customType !== STATE_TYPE) {
			continue;
		}
		const data = entry.data as Partial<CavemanState> | undefined;
		if (data?.level && isLevel(data.level)) {
			saved = data.level;
		}
	}
	return saved;
}

export default function cavemanExtension(pi: ExtensionAPI) {
	let level: Level = "off";
	let config: CavemanConfig = { ...DEFAULT_CONFIG };
	let configLoadPromise: Promise<void> | null = null;
	let statusTimer: ReturnType<typeof setInterval> | null = null;
	let statusFrameIndex = 0;
	let agentRunning = false;
	let currentCtx: ExtensionContext | ExtensionCommandContext | null = null;

	const ensureConfigLoaded = async () => {
		if (!configLoadPromise) {
			configLoadPromise = (async () => {
				config = await loadConfig();
			})();
		}
		await configLoadPromise;
	};

	const stopStatusAnimation = () => {
		if (statusTimer) {
			clearInterval(statusTimer);
			statusTimer = null;
		}
		statusFrameIndex = 0;
	};

	const renderStatus = () => {
		if (!currentCtx) {
			return;
		}

		stopStatusAnimation();
		if (!config.showStatus || level === "off") {
			currentCtx.ui.setStatus("caveman", undefined);
			return;
		}

		const theme = currentCtx.ui.theme;
		const label = LABELS[level];
		const setFrame = (frame: string) => {
			currentCtx?.ui.setStatus(
				"caveman",
				theme.fg("accent", frame) + theme.fg("dim", " caveman:") + theme.fg("text", ` ${label}`),
			);
		};

		if (!agentRunning) {
			setFrame("●");
			return;
		}

		const tick = () => {
			setFrame(STATUS_FRAMES[statusFrameIndex % STATUS_FRAMES.length] ?? "●");
			statusFrameIndex += 1;
		};

		tick();
		statusTimer = setInterval(tick, 120);
	};

	const persistState = () => {
		pi.appendEntry<CavemanState>(STATE_TYPE, { level });
	};

	const applyLevel = (nextLevel: Level, ctx: ExtensionContext | ExtensionCommandContext, persist = true) => {
		currentCtx = ctx;
		level = nextLevel;
		if (persist) {
			persistState();
		}
		renderStatus();
	};

	const restoreFromSession = async (ctx: ExtensionContext) => {
		currentCtx = ctx;
		await ensureConfigLoaded();

		const savedLevel = getLastSavedLevel(ctx);
		if (savedLevel) {
			level = savedLevel;
		} else {
			level = config.defaultLevel;
			if (level !== "off") {
				persistState();
			}
		}

		renderStatus();
	};

	const toggleLevel = (ctx: ExtensionCommandContext) => {
		const nextLevel = level === "off" ? config.defaultLevel : "off";
		applyLevel(nextLevel, ctx);
		return nextLevel;
	};

	const describeUsage = () => "Usage: /caveman [lite|full|ultra|off|stop|quit|config]";

	async function openConfig(ctx: ExtensionCommandContext) {
		currentCtx = ctx;
		await ensureConfigLoaded();

		await ctx.ui.custom((_tui, theme, _kb, done) => {
			const items: SettingItem[] = [
				{
					id: "defaultLevel",
					label: "Default level for new sessions",
					currentValue: config.defaultLevel,
					values: [...LEVELS],
				},
				{
					id: "showStatus",
					label: "Show status line",
					currentValue: config.showStatus ? "on" : "off",
					values: ["on", "off"],
				},
			];

			const container = new Container();
			container.addChild(new Text(theme.fg("accent", theme.bold(" Caveman Config")), 0, 0));
			container.addChild(new Text(theme.fg("dim", " Saved to ~/.pi/agent/caveman.json"), 0, 0));
			container.addChild(new Text(theme.fg("dim", " Default level applies to future sessions."), 0, 0));
			container.addChild(new Text("", 0, 0));

			const applySettingChange = (id: string, newValue: string) => {
				if (id === "defaultLevel" && isLevel(newValue)) {
					config.defaultLevel = newValue;
				}
				if (id === "showStatus") {
					config.showStatus = newValue === "on";
				}
				void saveConfig(config);
				renderStatus();
			};

			const settingsList = new SettingsList(
				items,
				Math.min(items.length + 2, 10),
				getSettingsListTheme(),
				applySettingChange,
				() => done(undefined),
			);

			container.addChild(settingsList);
			container.addChild(new Text(theme.fg("dim", " ←→/hl/tab change • ↑↓/jk move • esc close"), 0, 0));

			const cycleSelectedValue = (direction: -1 | 1) => {
				const selectedIndex = (settingsList as unknown as { selectedIndex: number }).selectedIndex;
				const item = items[selectedIndex];
				if (!item?.values?.length) {
					return;
				}

				const currentIndex = item.values.indexOf(item.currentValue);
				const nextIndex = (currentIndex + direction + item.values.length) % item.values.length;
				const newValue = item.values[nextIndex];
				if (!newValue) {
					return;
				}
				item.currentValue = newValue;
				settingsList.updateValue(item.id, newValue);
				applySettingChange(item.id, newValue);
			};

			return {
				render: (width: number) => container.render(width),
				invalidate: () => container.invalidate(),
				handleInput: (data: string) => {
					if (data === "j") {
						data = "\u001b[B";
					} else if (data === "k") {
						data = "\u001b[A";
					} else if (data === "h" || data === "\u001b[D") {
						cycleSelectedValue(-1);
						_tui.requestRender();
						return;
					} else if (data === "l" || data === "\u001b[C" || data === "\t") {
						cycleSelectedValue(1);
						_tui.requestRender();
						return;
					}

					settingsList.handleInput?.(data);
					_tui.requestRender();
				},
			};
		});
	}

	pi.on("session_start", async (_event, ctx) => {
		await restoreFromSession(ctx);
	});

	pi.on("session_tree", async (_event, ctx) => {
		await restoreFromSession(ctx);
	});

	pi.on("agent_start", async (_event, ctx) => {
		currentCtx = ctx;
		agentRunning = true;
		renderStatus();
	});

	pi.on("agent_end", async (_event, ctx) => {
		currentCtx = ctx;
		agentRunning = false;
		renderStatus();
	});

	pi.on("session_shutdown", async () => {
		stopStatusAnimation();
		agentRunning = false;
		currentCtx = null;
	});

	pi.registerCommand("caveman", {
		description: "Toggle terse English response mode, set level, or open caveman config",
		getArgumentCompletions: async (prefix: string) => {
			const normalized = prefix.trim().toLowerCase();
			const items = COMMAND_OPTIONS.filter((item) => item.value.startsWith(normalized));
			return items.length > 0 ? [...items] : null;
		},
		handler: async (args, ctx) => {
			currentCtx = ctx;
			await ensureConfigLoaded();
			const arg = args.trim().toLowerCase();

			if (arg === "config") {
				await openConfig(ctx);
				return;
			}

			let nextLevel: Level;
			if (!arg) {
				nextLevel = toggleLevel(ctx);
			} else if (STOP_ALIASES.has(arg)) {
				nextLevel = "off";
				applyLevel(nextLevel, ctx);
			} else if (arg === "lite" || arg === "full" || arg === "ultra") {
				nextLevel = arg;
				applyLevel(nextLevel, ctx);
			} else {
				ctx.ui.notify(describeUsage(), "error");
				return;
			}

			ctx.ui.notify(nextLevel === "off" ? "Caveman mode off." : `Caveman mode: ${LABELS[nextLevel]}`, "info");
		},
	});

	pi.on("before_agent_start", async (event) => {
		await ensureConfigLoaded();
		if (level === "off") {
			return undefined;
		}

		return {
			systemPrompt: `${event.systemPrompt}\n\n${BASE_PROMPT}\n\n${INTENSITY_PROMPTS[level]}`,
		};
	});
}
