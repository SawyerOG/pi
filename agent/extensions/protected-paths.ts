/**
 * Protected Paths Extension
 *
 * Blocks direct access to sensitive paths.
 * In particular, any file matching *.env* must never be read.
 */

import { basename, resolve, sep } from "node:path";
import { createLocalBashOperations } from "@mariozechner/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";

function normalizePath(rawPath: string, cwd: string): string {
  const cleaned = rawPath.startsWith("@") ? rawPath.slice(1) : rawPath;
  return resolve(cwd, cleaned);
}

function isEnvPath(rawPath: string, cwd: string): boolean {
  const resolved = normalizePath(rawPath, cwd);
  const parts = resolved.split(sep).filter(Boolean);
  const name = basename(resolved);

  return parts.some((part) => part.includes(".env")) || name.includes(".env");
}

function isWriteProtectedPath(rawPath: string, cwd: string): boolean {
  const resolved = normalizePath(rawPath, cwd);
  const parts = resolved.split(sep).filter(Boolean);
  return parts.some((part) => part === ".git" || part === "node_modules") || isEnvPath(rawPath, cwd);
}

function commandTouchesEnvPath(command: string): boolean {
  return /(^|[\s"'`=])([^\s"'`]*\.env[^\s"'`]*)/i.test(command);
}

function commandLooksLikeFileRead(command: string): boolean {
  return /\b(cat|grep|rg|sed|awk|head|tail|less|more|bat|find|fd|eza|exa|tree|wc|sort|uniq|diff|file|stat)\b/i.test(command);
}

function commandUsesSearch(command: string): boolean {
  return /(^|[^\w])(rg|grep)([^\w]|$)/i.test(command);
}

function wrapSearchCommand(command: string): string {
  const prefix = [
    "rg() { command rg --glob '!**/*.env*' --glob '!**/.env*' \"$@\"; }",
    "grep() { command grep --exclude='*.env*' --exclude='.env*' --exclude-dir=.git --exclude-dir=node_modules \"$@\"; }",
  ].join("; ");

  return `${prefix}; ${command}`;
}

function hasEnvExclusion(text: string): boolean {
  return (
    /!\*\*\/\*\.env\*/i.test(text) ||
    /!\*\.env\*/i.test(text) ||
    /!\.env\*/i.test(text) ||
    /--glob(?:=|\s+)["'`]?!?[^"'`\s]*\.env\*/i.test(text) ||
    /--exclude(?:=|\s+)["'`]?[^"'`\s]*\.env\*/i.test(text)
  );
}

function globProbablyCannotMatchEnv(glob: string): boolean {
  const basenamePattern = glob.split("/").pop() ?? glob;

  if (/\.env/i.test(basenamePattern)) return false;

  if (!/(?:\*|\?|\[|\]|\{|\}|!)/.test(basenamePattern)) {
    return true;
  }

  if (/\*\.[a-z0-9][a-z0-9._-]*$/i.test(basenamePattern) && !/\.env/i.test(basenamePattern)) {
    return true;
  }

  if (/\*\.\{[^}]+\}$/i.test(basenamePattern) && !/env/i.test(basenamePattern)) {
    return true;
  }

  return false;
}

function sanitizeOutput(text: string): { text: string; changed: boolean } {
  const lines = text.split("\n");
  const filtered = lines.filter((line) => !line.includes(".env"));
  const changed = filtered.length !== lines.length;
  return {
    text: filtered.join("\n"),
    changed,
  };
}

export default function protectedPaths(pi: ExtensionAPI) {
  function updateIndicator(ctx: ExtensionContext): void {
    ctx.ui.setStatus("protected-paths", ctx.ui.theme.fg("warning", "🔒 env-guard"));
  }

  pi.on("session_start", async (_event, ctx) => {
    updateIndicator(ctx);
    if (ctx.hasUI) {
      ctx.ui.notify(
        "Protected paths active: *.env* is fully blocked; .git and node_modules are read-only",
        "info",
      );
    }
  });

  pi.on("tool_call", async (event, ctx) => {
    const input = event.input as Record<string, unknown>;
    const pathValue = typeof input.path === "string" ? input.path : undefined;

    updateIndicator(ctx);

    const isWriteLikeTool = event.toolName === "write" || event.toolName === "edit";

    if (pathValue && isEnvPath(pathValue, ctx.cwd)) {
      if (ctx.hasUI) {
        ctx.ui.notify(`Blocked ${event.toolName} on env path: ${pathValue}`, "warning");
      }
      return { block: true, reason: `Path "${pathValue}" is protected` };
    }

    if (isWriteLikeTool && pathValue && isWriteProtectedPath(pathValue, ctx.cwd)) {
      if (ctx.hasUI) {
        ctx.ui.notify(`Blocked ${event.toolName} on write-protected path: ${pathValue}`, "warning");
      }
      return { block: true, reason: `Path "${pathValue}" is write-protected` };
    }

    if (event.toolName === "grep") {
      const globValue = typeof input.glob === "string" ? input.glob : undefined;

      if (!globValue) {
        input.glob = "!**/*.env*";
      } else if (/\.env/i.test(globValue)) {
        if (ctx.hasUI) {
          ctx.ui.notify("Blocked grep targeting env-like files", "warning");
        }
        return {
          block: true,
          reason: "grep cannot target protected files like *.env*",
        };
      } else if (!hasEnvExclusion(globValue) && !globProbablyCannotMatchEnv(globValue)) {
        if (ctx.hasUI) {
          ctx.ui.notify("Blocked grep with env-risky glob", "warning");
        }
        return {
          block: true,
          reason: "grep glob is broad enough to include *.env* files; add an exclusion or use a safer glob",
        };
      }
    }

    if (event.toolName === "bash") {
      const command = typeof input.command === "string" ? input.command : "";
      if (commandTouchesEnvPath(command) && commandLooksLikeFileRead(command)) {
        if (ctx.hasUI) {
          ctx.ui.notify("Blocked bash read on env path", "warning");
        }
        return {
          block: true,
          reason: "Bash command attempts to read a protected env path (.env*)",
        };
      }

      if (commandUsesSearch(command) && !hasEnvExclusion(command)) {
        input.command = wrapSearchCommand(command);
      }
    }

    return undefined;
  });

  pi.on("tool_result", async (event, ctx) => {
    updateIndicator(ctx);
    const content = event.content;
    const first = content[0];
    if (!first || first.type !== "text") return undefined;

    if (event.toolName === "ls" || event.toolName === "find" || event.toolName === "bash") {
      const sanitized = sanitizeOutput(first.text);
      if (!sanitized.changed) return undefined;
      if (ctx.hasUI) {
        ctx.ui.notify(`Redacted protected env output from ${event.toolName}`, "warning");
      }
      return {
        content: [{ ...first, text: sanitized.text }],
      };
    }

    return undefined;
  });

  pi.on("user_bash", async (event, ctx) => {
    updateIndicator(ctx);
    const command = event.command;

    if (commandTouchesEnvPath(command) && commandLooksLikeFileRead(command)) {
      if (ctx.hasUI) {
        ctx.ui.notify("Blocked user bash read on env path", "warning");
      }
      return {
        result: {
          output: "Blocked: bash command attempts to read a protected env path (.env*)",
          exitCode: 1,
          cancelled: false,
          truncated: false,
        },
      };
    }

    const local = createLocalBashOperations();
    return {
      operations: {
        async exec(userCommand, cwd, options) {
          const chunks: Buffer[] = [];
          const guardedCommand = commandUsesSearch(userCommand) && !hasEnvExclusion(userCommand)
            ? wrapSearchCommand(userCommand)
            : userCommand;

          const result = await local.exec(guardedCommand, cwd, {
            ...options,
            onData: (data) => {
              chunks.push(Buffer.from(data));
            },
          });

          const output = Buffer.concat(chunks).toString("utf8");
          const sanitized = sanitizeOutput(output);
          if (sanitized.text.length > 0) {
            options.onData(Buffer.from(sanitized.text));
          }
          if (sanitized.changed && ctx.hasUI) {
            ctx.ui.notify("Redacted protected env output from user bash", "warning");
          }
          return result;
        },
      },
    };
  });
}
