import type { ExtensionContext, Theme } from "@mariozechner/pi-coding-agent";
import { matchesKey, visibleWidth, wrapTextWithAnsi } from "@mariozechner/pi-tui";

export interface PlanningTodoItem {
  step: number;
  text: string;
  completed: boolean;
}

function wrapWithPrefix(
  prefix: string,
  content: string,
  width: number,
  continuationPrefix = " ".repeat(Math.max(visibleWidth(prefix), 2)),
): string[] {
  const contentWidth = Math.max(20, width - visibleWidth(prefix));
  const wrapped = wrapTextWithAnsi(content, contentWidth);

  return wrapped.map((line, index) => `${index === 0 ? prefix : continuationPrefix}${line}`);
}

interface PlanningTodoListComponentOptions {
  todos: PlanningTodoItem[];
  theme: Theme;
  title: string;
  onClose?: () => void;
  showHelp?: boolean;
}

class PlanningTodoListComponent {
  private readonly todos: PlanningTodoItem[];
  private readonly theme: Theme;
  private readonly title: string;
  private readonly onClose?: () => void;
  private readonly showHelp: boolean;
  private cachedWidth?: number;
  private cachedLines?: string[];

  constructor({ todos, theme, title, onClose, showHelp = false }: PlanningTodoListComponentOptions) {
    this.todos = todos;
    this.theme = theme;
    this.title = title;
    this.onClose = onClose;
    this.showHelp = showHelp;
  }

  handleInput(data: string): void {
    if (!this.onClose) return;
    if (matchesKey(data, "escape") || matchesKey(data, "ctrl+c")) {
      this.onClose();
    }
  }

  render(width: number): string[] {
    if (this.cachedLines && this.cachedWidth === width) return this.cachedLines;

    const th = this.theme;
    const lines: string[] = [];
    const safeWidth = Math.max(width, 20);
    const titleText = ` ${this.title} `;
    const titleWidth = visibleWidth(titleText);
    const borderWidth = Math.max(0, safeWidth - titleWidth);
    const leftBorder = Math.floor(borderWidth / 2);
    const rightBorder = Math.max(0, borderWidth - leftBorder);

    lines.push(
      th.fg("borderMuted", "─".repeat(leftBorder)) +
        th.fg("accent", titleText) +
        th.fg("borderMuted", "─".repeat(rightBorder)),
    );

    if (this.todos.length === 0) {
      lines.push(...wrapWithPrefix("", th.fg("dim", "No plan steps."), safeWidth));
    } else {
      const completed = this.todos.filter((todo) => todo.completed).length;
      lines.push(th.fg("muted", `${completed}/${this.todos.length} completed`));
      lines.push("");

      for (const todo of this.todos) {
        const marker = todo.completed ? th.fg("success", "☑") : th.fg("dim", "☐");
        const step = th.fg("accent", `${todo.step}.`);
        const prefix = `${marker} ${step} `;
        const text = todo.completed ? th.fg("muted", th.strikethrough(todo.text)) : th.fg("text", todo.text);
        lines.push(...wrapWithPrefix(prefix, text, safeWidth));
      }
    }

    if (this.showHelp) {
      lines.push("");
      lines.push(th.fg("dim", "Press Escape to close"));
    }

    this.cachedWidth = width;
    this.cachedLines = lines;
    return lines;
  }

  invalidate(): void {
    this.cachedWidth = undefined;
    this.cachedLines = undefined;
  }
}

export function createPlanningTodoWidget(title: string, todos: PlanningTodoItem[]) {
  return (_tui: unknown, theme: Theme) =>
    new PlanningTodoListComponent({
      todos,
      theme,
      title,
      showHelp: false,
    });
}

export async function showPlanningTodoList(
  ctx: ExtensionContext,
  title: string,
  todos: PlanningTodoItem[],
): Promise<void> {
  if (!ctx.hasUI) {
    const list = todos.map((todo) => `${todo.step}. ${todo.completed ? "✓" : "○"} ${todo.text}`).join("\n");
    ctx.ui.notify(`${title}\n${list || "No plan steps."}`, "info");
    return;
  }

  await ctx.ui.custom<void>((_tui, theme, _kb, done) =>
    new PlanningTodoListComponent({
      todos,
      theme,
      title,
      onClose: () => done(),
      showHelp: true,
    }),
  );
}
