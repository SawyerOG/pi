import type { ExtensionAPI } from "@mariozechner/pi-coding-agent";
import {
  Editor,
  type EditorTheme,
  Key,
  matchesKey,
  Text,
  truncateToWidth,
  visibleWidth,
  wrapTextWithAnsi,
} from "@mariozechner/pi-tui";
import { Type, type Static } from "@sinclair/typebox";

interface QuestionOption {
  value: string;
  label: string;
  description?: string;
}

type RenderOption = QuestionOption & { isOther?: boolean };

interface Question {
  id: string;
  label: string;
  prompt: string;
  options: QuestionOption[];
  allowOther: boolean;
}

interface Answer {
  id: string;
  value: string;
  label: string;
  wasCustom: boolean;
  index?: number;
}

interface QuestionnaireResult {
  questions: Question[];
  answers: Answer[];
  cancelled: boolean;
}

const QuestionOptionSchema = Type.Object({
  value: Type.String({ description: "The value returned when selected" }),
  label: Type.String({ description: "Display label for the option" }),
  description: Type.Optional(Type.String({ description: "Optional description shown below label" })),
});

const QuestionSchema = Type.Object({
  id: Type.String({ description: "Unique identifier for this question" }),
  label: Type.Optional(
    Type.String({
      description: "Short contextual label for tab bar, e.g. 'Scope', 'Priority' (defaults to Q1, Q2)",
    }),
  ),
  prompt: Type.String({ description: "The full question text to display" }),
  options: Type.Array(QuestionOptionSchema, { description: "Available options to choose from" }),
  allowOther: Type.Optional(Type.Boolean({ description: "Allow 'Type something' option (default: true)" })),
});

const QuestionnaireParams = Type.Object({
  questions: Type.Array(QuestionSchema, { description: "Questions to ask the user" }),
});

type QuestionnaireToolParams = Static<typeof QuestionnaireParams>;

function errorResult(
  message: string,
  questions: Question[] = [],
): { content: { type: "text"; text: string }[]; details: QuestionnaireResult } {
  return {
    content: [{ type: "text", text: message }],
    details: { questions, answers: [], cancelled: true },
  };
}

export default function questionnaire(pi: ExtensionAPI) {
  pi.registerTool({
    name: "questionnaire",
    label: "Questionnaire",
    description:
      "Ask the user one or more questions. Use for clarifying requirements, getting preferences, or confirming decisions. For single questions, shows a simple option list. For multiple questions, shows a tab-based interface.",
    parameters: QuestionnaireParams as never,

    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      if (!ctx.hasUI) {
        return errorResult("Error: UI not available (running in non-interactive mode)");
      }

      const typedParams = params as QuestionnaireToolParams;
      if (typedParams.questions.length === 0) {
        return errorResult("Error: No questions provided");
      }

      const questions: Question[] = typedParams.questions.map((q, i) => ({
        ...q,
        label: q.label || `Q${i + 1}`,
        allowOther: q.allowOther !== false,
      }));

      const isMulti = questions.length > 1;
      const totalTabs = questions.length + 1;

      const result = await ctx.ui.custom<QuestionnaireResult>((tui, theme, _kb, done) => {
        let currentTab = 0;
        let optionIndex = 0;
        let inputMode = false;
        let inputQuestionId: string | null = null;
        let cachedLines: string[] | undefined;
        const answers = new Map<string, Answer>();

        const editorTheme: EditorTheme = {
          borderColor: (s) => theme.fg("accent", s),
          selectList: {
            selectedPrefix: (t) => theme.fg("accent", t),
            selectedText: (t) => theme.fg("accent", t),
            description: (t) => theme.fg("muted", t),
            scrollInfo: (t) => theme.fg("dim", t),
            noMatch: (t) => theme.fg("warning", t),
          },
        };
        const editor = new Editor(tui, editorTheme);

        function refresh() {
          cachedLines = undefined;
          tui.requestRender();
        }

        function submit(cancelled: boolean) {
          done({ questions, answers: Array.from(answers.values()), cancelled });
        }

        function currentQuestion(): Question | undefined {
          return questions[currentTab];
        }

        function currentOptions(): RenderOption[] {
          const q = currentQuestion();
          if (!q) return [];
          const options: RenderOption[] = [...q.options];
          if (q.allowOther) {
            options.push({ value: "__other__", label: "Type something.", isOther: true });
          }
          return options;
        }

        function allAnswered(): boolean {
          return questions.every((question) => answers.has(question.id));
        }

        function advanceAfterAnswer() {
          if (!isMulti) {
            submit(false);
            return;
          }

          if (currentTab < questions.length - 1) {
            currentTab++;
          } else {
            currentTab = questions.length;
          }
          optionIndex = 0;
          refresh();
        }

        function saveAnswer(questionId: string, value: string, label: string, wasCustom: boolean, index?: number) {
          answers.set(questionId, { id: questionId, value, label, wasCustom, index });
        }

        editor.onSubmit = (value) => {
          if (!inputQuestionId) return;
          const trimmed = value.trim() || "(no response)";
          saveAnswer(inputQuestionId, trimmed, trimmed, true);
          inputMode = false;
          inputQuestionId = null;
          editor.setText("");
          advanceAfterAnswer();
        };

        function handleInput(data: string) {
          if (inputMode) {
            if (matchesKey(data, Key.escape)) {
              inputMode = false;
              inputQuestionId = null;
              editor.setText("");
              refresh();
              return;
            }
            editor.handleInput(data);
            refresh();
            return;
          }

          const question = currentQuestion();
          const options = currentOptions();

          if (isMulti) {
            if (matchesKey(data, Key.tab) || matchesKey(data, Key.right)) {
              currentTab = (currentTab + 1) % totalTabs;
              optionIndex = 0;
              refresh();
              return;
            }
            if (matchesKey(data, Key.shift("tab")) || matchesKey(data, Key.left)) {
              currentTab = (currentTab - 1 + totalTabs) % totalTabs;
              optionIndex = 0;
              refresh();
              return;
            }
          }

          if (currentTab === questions.length) {
            if (matchesKey(data, Key.enter) && allAnswered()) submit(false);
            else if (matchesKey(data, Key.escape)) submit(true);
            return;
          }

          if (matchesKey(data, Key.up)) {
            optionIndex = Math.max(0, optionIndex - 1);
            refresh();
            return;
          }
          if (matchesKey(data, Key.down)) {
            optionIndex = Math.min(options.length - 1, optionIndex + 1);
            refresh();
            return;
          }

          if (matchesKey(data, Key.enter) && question) {
            const option = options[optionIndex];
            if (option.isOther) {
              inputMode = true;
              inputQuestionId = question.id;
              editor.setText("");
              refresh();
              return;
            }
            saveAnswer(question.id, option.value, option.label, false, optionIndex + 1);
            advanceAfterAnswer();
            return;
          }

          if (matchesKey(data, Key.escape)) {
            submit(true);
          }
        }

        function render(width: number): string[] {
          if (cachedLines) return cachedLines;

          const lines: string[] = [];
          const question = currentQuestion();
          const options = currentOptions();

          const add = (s: string) => lines.push(truncateToWidth(s, width));
          const addWrapped = (s: string) => {
            for (const line of wrapTextWithAnsi(s, width)) lines.push(truncateToWidth(line, width));
          };
          const addWrappedWithPrefix = (
            prefix: string,
            content: string,
            continuationPrefix = " ".repeat(Math.max(visibleWidth(prefix), 2)),
          ) => {
            const contentWidth = Math.max(20, width - visibleWidth(prefix));
            const wrapped = wrapTextWithAnsi(content, contentWidth);
            wrapped.forEach((line, index) => {
              lines.push(truncateToWidth(`${index === 0 ? prefix : continuationPrefix}${line}`, width));
            });
          };

          add(theme.fg("accent", "─".repeat(width)));

          if (isMulti) {
            const tabs: string[] = ["← "];
            for (let i = 0; i < questions.length; i++) {
              const isActive = i === currentTab;
              const isAnswered = answers.has(questions[i].id);
              const box = isAnswered ? "■" : "□";
              const color = isAnswered ? "success" : "muted";
              const label = ` ${box} ${questions[i].label} `;
              const styled = isActive ? theme.bg("selectedBg", theme.fg("text", label)) : theme.fg(color, label);
              tabs.push(`${styled} `);
            }
            const canSubmit = allAnswered();
            const isSubmitTab = currentTab === questions.length;
            const submitText = " ✓ Submit ";
            const submitStyled = isSubmitTab
              ? theme.bg("selectedBg", theme.fg("text", submitText))
              : theme.fg(canSubmit ? "success" : "dim", submitText);
            tabs.push(`${submitStyled} →`);
            add(` ${tabs.join("")}`);
            lines.push("");
          }

          function renderOptions() {
            for (let i = 0; i < options.length; i++) {
              const option = options[i];
              const selected = i === optionIndex;
              const prefix = selected ? theme.fg("accent", "> ") : "  ";
              const color = selected ? "accent" : "text";
              const label = option.isOther && inputMode ? `${i + 1}. ${option.label} ✎` : `${i + 1}. ${option.label}`;
              addWrappedWithPrefix(prefix, theme.fg(color, label));
              if (option.description) {
                addWrappedWithPrefix("     ", theme.fg("muted", option.description));
              }
            }
          }

          if (inputMode && question) {
            addWrapped(theme.fg("text", ` ${question.prompt}`));
            lines.push("");
            renderOptions();
            lines.push("");
            add(theme.fg("muted", " Your answer:"));
            for (const line of editor.render(width - 2)) add(` ${line}`);
            lines.push("");
            add(theme.fg("dim", " Enter to submit • Esc to cancel"));
          } else if (currentTab === questions.length) {
            add(theme.fg("accent", theme.bold(" Ready to submit")));
            lines.push("");
            for (const item of questions) {
              const answer = answers.get(item.id);
              if (answer) {
                const prefix = answer.wasCustom ? "(wrote) " : "";
                addWrappedWithPrefix(theme.fg("muted", ` ${item.label}: `), theme.fg("text", prefix + answer.label));
              }
            }
            lines.push("");
            if (allAnswered()) {
              add(theme.fg("success", " Press Enter to submit"));
            } else {
              const missing = questions.filter((q) => !answers.has(q.id)).map((q) => q.label).join(", ");
              addWrapped(theme.fg("warning", ` Unanswered: ${missing}`));
            }
          } else if (question) {
            addWrapped(theme.fg("text", ` ${question.prompt}`));
            lines.push("");
            renderOptions();
          }

          lines.push("");
          if (!inputMode) {
            const help = isMulti
              ? " Tab/←→ navigate • ↑↓ select • Enter confirm • Esc cancel"
              : " ↑↓ navigate • Enter select • Esc cancel";
            add(theme.fg("dim", help));
          }
          add(theme.fg("accent", "─".repeat(width)));

          cachedLines = lines;
          return lines;
        }

        return {
          render,
          invalidate: () => {
            cachedLines = undefined;
          },
          handleInput,
        };
      });

      if (result.cancelled) {
        return {
          content: [{ type: "text", text: "User cancelled the questionnaire" }],
          details: result,
        };
      }

      const answerLines = result.answers.map((answer) => {
        const questionLabel = questions.find((q) => q.id === answer.id)?.label || answer.id;
        if (answer.wasCustom) return `${questionLabel}: user wrote: ${answer.label}`;
        return `${questionLabel}: user selected: ${answer.index}. ${answer.label}`;
      });

      return {
        content: [{ type: "text", text: answerLines.join("\n") }],
        details: result,
      };
    },

    renderCall(args, theme, _context) {
      const typedArgs = args as QuestionnaireToolParams;
      const questions = (typedArgs.questions as Question[]) || [];
      const count = questions.length;
      const labels = questions.map((q) => q.label || q.id).join(", ");
      let text = theme.fg("toolTitle", theme.bold("questionnaire "));
      text += theme.fg("muted", `${count} question${count !== 1 ? "s" : ""}`);
      if (labels) text += theme.fg("dim", ` (${truncateToWidth(labels, 40)})`);
      return new Text(text, 0, 0);
    },

    renderResult(result, _options, theme, _context) {
      const details = result.details as QuestionnaireResult | undefined;
      if (!details) {
        const text = result.content[0];
        return new Text(text?.type === "text" ? text.text : "", 0, 0);
      }
      if (details.cancelled) return new Text(theme.fg("warning", "Cancelled"), 0, 0);
      const lines = details.answers.map((answer) => {
        if (answer.wasCustom) {
          return `${theme.fg("success", "✓ ")}${theme.fg("accent", answer.id)}: ${theme.fg("muted", "(wrote) ")}${answer.label}`;
        }
        const display = answer.index ? `${answer.index}. ${answer.label}` : answer.label;
        return `${theme.fg("success", "✓ ")}${theme.fg("accent", answer.id)}: ${display}`;
      });
      return new Text(lines.join("\n"), 0, 0);
    },
  });
}
