import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { AgentMessage } from "@mariozechner/pi-agent-core";
import type { AssistantMessage, TextContent } from "@mariozechner/pi-ai";
import type { ExtensionAPI, ExtensionContext } from "@mariozechner/pi-coding-agent";
import { createPlanningTodoWidget, showPlanningTodoList } from "../lib/planning-ui.js";
import { extractTodoItems, isSafeCommand, markCompletedSteps, type TodoItem } from "../plan-mode/utils.js";

type DeepPlanPhase = "discover" | "grill" | "synthesize" | "execute";

const DEEP_PLAN_TOOLS = ["read", "bash", "grep", "find", "ls", "questionnaire"];
const NORMAL_MODE_TOOLS = ["read", "bash", "edit", "write"];

function isAssistantMessage(m: AgentMessage): m is AssistantMessage {
  return m.role === "assistant" && Array.isArray(m.content);
}

function getTextContent(message: AssistantMessage): string {
  return message.content
    .filter((block): block is TextContent => block.type === "text")
    .map((block) => block.text)
    .join("\n");
}

function getRemainingTodos(todoItems: TodoItem[]): TodoItem[] {
  return todoItems.filter((item) => !item.completed);
}

function getRemainingTodoList(todoItems: TodoItem[]): string {
  return getRemainingTodos(todoItems)
    .map((item) => `${item.step}. ${item.text}`)
    .join("\n");
}

function findFileUp(startDir: string, fileName: string): string | null {
  let current = resolve(startDir);

  while (true) {
    const candidate = join(current, fileName);
    if (existsSync(candidate)) return candidate;

    const gitDir = join(current, ".git");
    const parent = dirname(current);
    if (existsSync(gitDir) || parent === current) return null;
    current = parent;
  }
}

export default function deepPlanExtension(pi: ExtensionAPI): void {
  let deepPlanEnabled = false;
  let executionMode = false;
  let todoItems: TodoItem[] = [];
  let phase: DeepPlanPhase = "discover";
  let contextMapPath: string | null = null;
  let contextDocPath: string | null = null;

  function persistState(): void {
    pi.appendEntry("deep-plan", {
      enabled: deepPlanEnabled,
      executing: executionMode,
      todos: todoItems,
      phase,
    });
  }

  function updateStatus(ctx: ExtensionContext): void {
    if (executionMode && todoItems.length > 0) {
      const completed = todoItems.filter((item) => item.completed).length;
      ctx.ui.setStatus("deep-plan", ctx.ui.theme.fg("accent", `🧠📋 ${completed}/${todoItems.length}`));
      ctx.ui.setWidget("deep-plan-todos", createPlanningTodoWidget("Deep Plan Steps", todoItems));
      return;
    }

    ctx.ui.setWidget("deep-plan-todos", undefined);

    if (deepPlanEnabled) {
      ctx.ui.setStatus("deep-plan", ctx.ui.theme.fg("accent", `🧠 deep-plan:${phase}`));
    } else {
      ctx.ui.setStatus("deep-plan", undefined);
    }
  }

  function toggleDeepPlan(ctx: ExtensionContext): void {
    deepPlanEnabled = !deepPlanEnabled;
    executionMode = false;
    todoItems = [];
    phase = "discover";

    if (deepPlanEnabled) {
      pi.setActiveTools(DEEP_PLAN_TOOLS);
      ctx.ui.notify(`Deep plan enabled. Tools: ${DEEP_PLAN_TOOLS.join(", ")}`);
    } else {
      pi.setActiveTools(NORMAL_MODE_TOOLS);
      ctx.ui.notify("Deep plan disabled. Full access restored.");
    }

    updateStatus(ctx);
    persistState();
  }

  pi.registerCommand("deep-plan", {
    description: "Toggle deep planning mode with codebase discovery and grilling",
    handler: async (_args, ctx) => toggleDeepPlan(ctx),
  });

  pi.registerCommand("deep-plan-todos", {
    description: "Show the current deep-plan todo list",
    handler: async (_args, ctx) => {
      if (todoItems.length === 0) {
        ctx.ui.notify("No deep-plan steps yet. Start with /deep-plan", "info");
        return;
      }
      await showPlanningTodoList(ctx, "Deep Plan Progress", todoItems);
    },
  });

  pi.on("tool_call", async (event) => {
    if (!deepPlanEnabled || event.toolName !== "bash") return;

    const command = event.input.command as string;
    if (!isSafeCommand(command)) {
      return {
        block: true,
        reason: `Deep plan mode: command blocked (not allowlisted). Use /deep-plan to disable deep planning first.\nCommand: ${command}`,
      };
    }
  });

  pi.on("context", async (event) => {
    if (deepPlanEnabled || executionMode) return;

    return {
      messages: event.messages.filter((message) => {
        const msg = message as AgentMessage & { customType?: string };
        if (msg.customType === "deep-plan-context" || msg.customType === "deep-plan-execution-context") {
          return false;
        }
        if (msg.role !== "user") return true;

        const content = msg.content;
        if (typeof content === "string") {
          return !content.includes("[DEEP PLAN MODE ACTIVE]");
        }
        if (Array.isArray(content)) {
          return !content.some((block) => block.type === "text" && (block as TextContent).text?.includes("[DEEP PLAN MODE ACTIVE]"));
        }
        return true;
      }),
    };
  });

  pi.on("before_agent_start", async () => {
    if (deepPlanEnabled) {
      const contextStatus = contextMapPath
        ? `Context structure:\n- CONTEXT-MAP.md found at ${contextMapPath}\n- Root CONTEXT.md ${contextDocPath ? `found at ${contextDocPath}` : "not found"}`
        : `Context structure:\n- CONTEXT-MAP.md not found\n- Root CONTEXT.md ${contextDocPath ? `found at ${contextDocPath}` : "not found"}\n\nDegraded mode rules:\n- Do NOT create the first CONTEXT-MAP.md from this workflow\n- Explicitly tell the user that context structure is not formalized yet\n- Recommend using /skill:context-map-bootstrap before relying heavily on /deep-plan\n- You may draft a proposed CONTEXT-MAP.md in chat only if it would help, but do not write files automatically`;

      return {
        message: {
          customType: "deep-plan-context",
          content: `[DEEP PLAN MODE ACTIVE]
You are in deep-plan mode: a read-only planning workflow that must build shared understanding before implementation.

Restrictions:
- You can only use: read, bash, grep, find, ls, questionnaire
- You CANNOT use: edit, write
- Bash is restricted to an allowlist of read-only commands

Primary goals:
1. Build a real understanding of the codebase and project context
2. Tighten terminology and scope before planning
3. Stress-test the plan against code, docs, and concrete scenarios
4. Only produce a final plan when major ambiguity has been resolved

${contextStatus}

Required behavior:
- If a question can be answered from the codebase or docs, explore instead of asking
- Look for CONTEXT-MAP.md, CONTEXT.md, and docs/adr/ when relevant
- If those files do not exist, say so plainly
- Batch related questions with the questionnaire tool when possible
- Use single follow-up questions only when a branch still needs clarification
- Challenge fuzzy or overloaded terms and propose a tighter canonical name
- Cross-check user claims against the code and surface contradictions
- Use concrete scenarios to test domain boundaries and edge cases
- Draft glossary/context findings in chat only; do not create or update files in this mode
- If a context file update seems justified, draft the change in chat first and only propose writing it after explicit confirmation

Decision rules:
- High-impact decisions: must be confirmed with questionnaire before producing a final plan
- Medium-impact decisions: propose a default, then ask for confirmation
- Low-impact decisions: proceed with an explicit assumption

Output rules:
- If high-impact questions remain unresolved, use questionnaire and do NOT produce a final plan yet
- When enough is known, produce these sections in order:

Context Scan:
- What the code/docs show

Terminology Draft:
- Candidate canonical terms
- Conflicts or fuzzy names that need tightening

Assumptions:
- Explicit assumptions you are making

Proposed Decisions:
- Decision: <description>
  Default: <proposed answer>
  Alternatives: <brief list>

Plan:
1. First step description
2. Second step description
...

The final plan must be actionable, deterministic where possible, and reflect the shared understanding you established first.
Do NOT attempt to make changes in this mode.`,
          display: false,
        },
      };
    }

    if (executionMode && todoItems.length > 0) {
      const todoList = getRemainingTodoList(todoItems);
      return {
        message: {
          customType: "deep-plan-execution-context",
          content: `[EXECUTING DEEP PLAN - Full tool access enabled]

Remaining steps:
${todoList}

Execution requirements:
- Treat the plan holistically, not as isolated single-step restarts
- Keep the whole remaining plan in mind while making changes
- You may complete multiple steps in one turn when it is efficient and correct
- After completing each step, include a [DONE:n] tag in your response`,
          display: false,
        },
      };
    }
  });

  pi.on("turn_end", async (event, ctx) => {
    if (!executionMode || todoItems.length === 0) return;
    if (!isAssistantMessage(event.message)) return;

    const text = getTextContent(event.message);
    if (markCompletedSteps(text, todoItems) > 0) {
      updateStatus(ctx);
    }
    persistState();
  });

  pi.on("agent_end", async (event, ctx) => {
    if (executionMode && todoItems.length > 0) {
      if (todoItems.every((todo) => todo.completed)) {
        const completedList = todoItems.map((todo) => `~~${todo.text}~~`).join("\n");
        pi.sendMessage(
          {
            customType: "deep-plan-complete",
            content: `**Deep Plan Complete!** ✓\n\n${completedList}`,
            display: true,
          },
          { triggerTurn: false },
        );
        executionMode = false;
        todoItems = [];
        phase = "discover";
        pi.setActiveTools(NORMAL_MODE_TOOLS);
        updateStatus(ctx);
        persistState();
      }
      return;
    }

    if (!deepPlanEnabled || !ctx.hasUI) return;

    const lastAssistant = [...event.messages].reverse().find(isAssistantMessage);
    if (lastAssistant) {
      const text = getTextContent(lastAssistant);
      const extracted = extractTodoItems(text);
      if (extracted.length > 0) {
        todoItems = extracted;
        phase = "synthesize";
      } else if (text.includes("Context Scan:") || text.includes("Terminology Draft:")) {
        phase = "grill";
      }
    }

    if (todoItems.length > 0) {
      const todoListText = todoItems.map((item) => `${item.step}. ☐ ${item.text}`).join("\n");
      pi.sendMessage(
        {
          customType: "deep-plan-todo-list",
          content: `**Deep Plan Steps (${todoItems.length}):**\n\n${todoListText}`,
          display: true,
        },
        { triggerTurn: false },
      );
    }

    updateStatus(ctx);
    persistState();

    const choice = await ctx.ui.select("Deep plan - what next?", [
      todoItems.length > 0 ? "Execute the deep plan holistically" : "Continue discovering before planning",
      "Stay in deep-plan mode",
      "Refine the deep plan",
    ]);

    if (choice?.startsWith("Execute")) {
      deepPlanEnabled = false;
      executionMode = todoItems.length > 0;
      phase = "execute";
      pi.setActiveTools(NORMAL_MODE_TOOLS);
      updateStatus(ctx);
      persistState();

      const execMessage =
        todoItems.length > 0
          ? `Execute the deep plan holistically. Keep the full remaining plan in mind and complete as many steps as make sense safely. Remaining steps:\n${getRemainingTodoList(todoItems)}`
          : "Continue with implementation based on the shared understanding you established.";
      pi.sendMessage(
        {
          customType: "deep-plan-execute",
          content: execMessage,
          display: true,
        },
        { triggerTurn: true },
      );
    } else if (choice === "Refine the deep plan") {
      const refinement = await ctx.ui.editor("Refine the deep plan:", "");
      if (refinement?.trim()) {
        phase = todoItems.length > 0 ? "synthesize" : "grill";
        persistState();
        pi.sendUserMessage(refinement.trim());
      }
    }
  });

  pi.on("session_start", async (_event, ctx) => {
    contextMapPath = findFileUp(ctx.cwd, "CONTEXT-MAP.md");
    contextDocPath = findFileUp(ctx.cwd, "CONTEXT.md");

    const entries = ctx.sessionManager.getEntries();
    const deepPlanEntry = entries
      .filter((entry: { type: string; customType?: string }) => entry.type === "custom" && entry.customType === "deep-plan")
      .pop() as { data?: { enabled?: boolean; executing?: boolean; todos?: TodoItem[]; phase?: DeepPlanPhase } } | undefined;

    if (deepPlanEntry?.data) {
      deepPlanEnabled = deepPlanEntry.data.enabled ?? deepPlanEnabled;
      executionMode = deepPlanEntry.data.executing ?? executionMode;
      todoItems = deepPlanEntry.data.todos ?? todoItems;
      phase = deepPlanEntry.data.phase ?? phase;
    }

    if (executionMode && todoItems.length > 0) {
      let executeIndex = -1;
      for (let i = entries.length - 1; i >= 0; i--) {
        const entry = entries[i] as { type: string; customType?: string };
        if (entry.customType === "deep-plan-execute") {
          executeIndex = i;
          break;
        }
      }

      const messages: AssistantMessage[] = [];
      for (let i = executeIndex + 1; i < entries.length; i++) {
        const entry = entries[i];
        if (entry.type === "message" && "message" in entry && isAssistantMessage(entry.message as AgentMessage)) {
          messages.push(entry.message as AssistantMessage);
        }
      }
      const allText = messages.map(getTextContent).join("\n");
      markCompletedSteps(allText, todoItems);
    }

    if (deepPlanEnabled) {
      pi.setActiveTools(DEEP_PLAN_TOOLS);
    }
    if (executionMode) {
      pi.setActiveTools(NORMAL_MODE_TOOLS);
    }
    updateStatus(ctx);
  });
}
