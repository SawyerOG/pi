---
name: deep-plan
description: Deep planning companion for codebase discovery, terminology tightening, and drafting CONTEXT-OUTPUT.md content in chat before implementation. Use when the user wants a deeper planning pass with glossary/context awareness.
---

# Deep Plan Skill

This skill complements the `/deep-plan` extension workflow.

Use it when you need to:
- build a stronger understanding of the project before implementation
- tighten domain language and scope boundaries
- challenge vague naming or conflicting terminology
- draft context/glossary output in chat before writing any project docs

## Default Mode

Draft only.

- Read the codebase and any existing context docs first
- Draft `CONTEXT-OUTPUT.md` content in chat
- Do **not** write files unless the user explicitly asks for it
- Do **not** create the first `CONTEXT-MAP.md` from this skill

## Discovery Order

1. Read `CONTEXT-MAP.md` if it exists
2. Read the relevant `CONTEXT.md` files
3. Read relevant ADRs in `docs/adr/`
4. Cross-check important terminology against the code
5. Use the format in [CONTEXT-FORMAT.md](./CONTEXT-FORMAT.md) for any context output you draft

If context docs do not exist, say so clearly.

If `CONTEXT-MAP.md` does not exist and the repo appears multi-context:
- treat that as degraded mode
- recommend using `context-map-bootstrap` first
- you may draft a proposed `CONTEXT-MAP.md` in chat only if it helps the discussion
- do **not** write the initial map automatically

## Required Behavior

- If a question can be answered from code or docs, explore instead of asking
- Tighten fuzzy terms into explicit canonical terms
- Surface conflicts between user language, docs, and code
- Use concrete scenarios to test boundaries and relationships
- Ask focused follow-up questions only where meaningful ambiguity remains
- Keep implementation details out of glossary definitions unless they are domain-significant
- If a context update seems justified, draft the update in chat first and only propose writing it after explicit confirmation

## Evidence Gathering + Context Mode

When gathering evidence for planning, follow context-mode routing rules.

- For grep, find, git history, tests, build output, logs, API responses, dependency scans, and large file analysis, prefer `ctx_batch_execute`, `ctx_execute`, `ctx_execute_file`, `ctx_search`, and `ctx_fetch_and_index`
- Do **not** use raw `bash` or repeated `read` calls for large-output exploration when a context-mode tool fits
- Ask for summaries, patterns, failures, counts, and anomalies — not raw output dumps
- Read files with `read` when preparing to edit or when a small targeted code/doc read is actually needed
- Treat context-mode as the default evidence-gathering path; treat this planning skill as the reasoning/workflow layer on top

## Output Shape

When enough information is available, produce:

### Context Scan
- What the code/docs already establish

### Terminology Conflicts
- Ambiguous or conflicting terms
- Proposed resolution

### CONTEXT-OUTPUT.md Draft
A draft following [CONTEXT-FORMAT.md](./CONTEXT-FORMAT.md)

### ADR Candidates
Only when the decision is hard to reverse, surprising without context, and the result of a real trade-off
