/**
 * Permission Gate Extension
 *
 * Prompts for confirmation before running potentially dangerous shell commands
 * or commands that install/update project dependencies.
 */

import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";

const dangerousPatterns = [
  /\brm\s+(-rf?|--recursive)/i,
  /\bsudo\b/i,
  /\b(chmod|chown)\b.*777/i,
];

const packageInstallPatterns = [
  /\bnpm\s+(?:install|i|update|upgrade)\b/i,
  /\byarn\s+(?:add|install|up|upgrade)\b/i,
  /\bpnpm\s+(?:add|install|update|up)\b/i,
  /\bbun\s+(?:add|install|update|up)\b/i,
  /\bgo\s+get\b/i,
  /\bgo\s+install\b/i,
  /\bgo\s+mod\s+(?:tidy|download)\b/i,
  /\bpip(?:3)?\s+install\b/i,
  /\bpython(?:3(?:\.\d+)?)?\s+-m\s+pip\s+install\b/i,
  /\buv\s+pip\s+install\b/i,
];

type CommandClassification = {
  label: string;
  headlessReason: string;
};

function classifyCommand(command: string): CommandClassification | null {
  if (dangerousPatterns.some((pattern) => pattern.test(command))) {
    return {
      label: "Dangerous command",
      headlessReason: "Dangerous command blocked (no UI for confirmation)",
    };
  }

  if (packageInstallPatterns.some((pattern) => pattern.test(command))) {
    return {
      label: "Package install command",
      headlessReason: "Package install command blocked (no UI for confirmation)",
    };
  }

  return null;
}

async function confirmCommand(
  ctx: ExtensionContext,
  command: string,
  classification: CommandClassification,
): Promise<boolean> {
  const choice = await ctx.ui.select(
    `⚠️ ${classification.label}:\n\n  ${command}\n\nAllow?`,
    ["Yes", "No"],
  );

  return choice === "Yes";
}

export default function permissionGate(pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return undefined;

    const command = String(event.input.command ?? "");
    const classification = classifyCommand(command);
    if (!classification) return undefined;

    if (!ctx.hasUI) {
      return {
        block: true,
        reason: classification.headlessReason,
      };
    }

    const allowed = await confirmCommand(ctx, command, classification);
    if (!allowed) {
      return { block: true, reason: "Blocked by user" };
    }

    return undefined;
  });

  pi.on("user_bash", async (event, ctx) => {
    const command = event.command;
    const classification = classifyCommand(command);
    if (!classification) return undefined;

    if (!ctx.hasUI) {
      return {
        result: {
          output: classification.headlessReason,
          exitCode: 1,
          cancelled: false,
          truncated: false,
        },
      };
    }

    const allowed = await confirmCommand(ctx, command, classification);
    if (!allowed) {
      return {
        result: {
          output: "Blocked by user",
          exitCode: 1,
          cancelled: false,
          truncated: false,
        },
      };
    }

    return undefined;
  });
}
