---
name: context-glossary
description: Discover and tighten project terminology by reading CONTEXT-MAP.md, CONTEXT.md, ADRs, and code, then draft glossary/context updates in chat. Use when the user is vague about domain terms, scope, boundaries, or naming.
---

# Context Glossary

This skill is for domain clarification and terminology tightening.

## Default Mode

Phase 1 is **draft-only**.

- Read existing context files and ADRs when they exist
- Compare user language with code and documentation
- Draft glossary/context updates in chat
- Do **not** create or edit files unless the user explicitly asks for it

## Discovery Order

1. If `CONTEXT-MAP.md` exists at the repo root, read it first
2. Then read the relevant `CONTEXT.md` files it points to
3. Read relevant `docs/adr/` files when they exist
4. Cross-check important terminology against the code

If no context files exist, say so clearly.

If `CONTEXT-MAP.md` does not exist in a repo that appears multi-context, recommend starting with `context-map-bootstrap` before expecting `deep-plan` to rely on stable context boundaries.

## Required Behavior

### 1. Tighten terminology

When the user uses fuzzy or overloaded language:
- call it out immediately
- propose a more precise canonical term
- explain why the distinction matters

Examples:
- "account" → do you mean `User`, `Customer`, or `Organization`?
- "status" → status of what aggregate or workflow stage?
- "cancel" → cancel the whole entity, a line item, or future processing only?

### 2. Challenge conflicts with existing language

If the user uses a term differently from existing docs or code:
- surface the conflict explicitly
- ask which meaning should be canonical
- do not silently blend the meanings together

### 3. Use concrete scenarios

Stress-test terminology and boundaries with specific examples:
- normal flow
- edge case flow
- partial failure flow
- boundary-crossing flow between concepts or contexts

### 4. Check code when the answer may already exist

If the user states how something works, verify it against the codebase when practical.
If code and stated behavior disagree, surface the contradiction.

## Output Format

When enough information is available, respond with sections like:

### Existing Terms
- term → current meaning from docs/code

### Conflicts or Fuzzy Terms
- term → why it is ambiguous or conflicting

### Proposed Canonical Terms
- term → proposed meaning
- term → proposed rename or boundary clarification

### Draft Glossary Additions
- bullet list of candidate entries for `CONTEXT.md`
- if a deep-planning context draft is needed, format it as a `CONTEXT-OUTPUT.md` draft using [../deep-plan/CONTEXT-FORMAT.md](../deep-plan/CONTEXT-FORMAT.md)

### ADR Candidates
Only include this section when the issue appears:
1. hard to reverse
2. surprising without context
3. the result of a real trade-off

## Guardrails

- Do not couple glossary definitions to incidental implementation details
- Prefer domain language over internal code jargon when the two differ
- Keep boundaries explicit
- If uncertainty remains, ask focused follow-up questions before finalizing the draft
- Do not create the initial `CONTEXT-MAP.md` automatically from this skill
