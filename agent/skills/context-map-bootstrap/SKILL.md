---
name: context-map-bootstrap
description: Bootstrap a repo's context structure by discovering likely bounded contexts, proposing a CONTEXT-MAP.md draft, and clarifying boundaries before deep planning. Use before /deep-plan when a project does not yet have an agreed CONTEXT-MAP.md.
---

# Context Map Bootstrap

Use this skill before relying on `/deep-plan` in a multi-context repo.

This skill is responsible for helping the user create and agree on the initial `CONTEXT-MAP.md` structure.

## Default Mode

Draft first.

- Inspect the repo structure and major feature/domain areas
- Infer likely contexts and boundaries
- Draft a proposed `CONTEXT-MAP.md` in chat
- Ask targeted questions about boundaries, ownership, and naming
- Do **not** write the file unless the user explicitly asks for it

## When to Use This Skill

Use this skill when:
- `CONTEXT-MAP.md` does not exist
- the repo appears to have multiple domains or bounded contexts
- the current project language and boundaries are still fuzzy
- the user wants to establish context structure before using `/deep-plan`

Do **not** use this skill when the repo is clearly single-context and a root `CONTEXT.md` is enough.

## Discovery Workflow

1. Explore the repo structure first
2. Identify major domains, feature areas, or subsystems
3. Look for signals of separate contexts, such as:
   - separate top-level modules
   - distinct data models or vocabularies
   - separate APIs, workflows, or business capabilities
   - existing docs that imply different ownership boundaries
4. Draft a proposed context map
5. Ask focused questions only where boundaries or names remain ambiguous
6. Revise the draft until the user agrees

If the answer can be discovered from the codebase, inspect first instead of asking immediately.

## Required Behavior

### 1. Be opinionated but revisable

Propose a concrete structure.
Do not just list possibilities.
If multiple splits are plausible, recommend one default and explain why.

### 2. Prefer domain boundaries over technical layers

Do not create contexts like:
- frontend
- backend
- database
- utilities

unless those are genuinely separate domain contexts.
Prefer contexts aligned to business capabilities or conceptual boundaries.

### 3. Tighten names

Context names should be explicit and stable.
Avoid vague buckets like:
- core
- shared
- common
- misc
- platform

unless they truly describe a meaningful domain boundary.

### 4. Surface uncertainty explicitly

If a boundary is unclear, say exactly what is unclear and what decision needs to be made.

### 5. Do not over-split too early

A context split should be justified by real differences in language, ownership, workflows, or invariants.
If the separation is weak, prefer fewer contexts first.

## Output Format

When enough information is available, produce:

### Proposed Contexts
- context name → what it owns

### Boundary Questions
- focused questions that still need answers

### Proposed Relationships
- context → context relationships

### CONTEXT-MAP.md Draft
A draft such as:

```md
# Context Map

## Contexts

- [Context A](./path/to/CONTEXT.md) — short description
- [Context B](./path/to/CONTEXT.md) — short description

## Relationships

- **Context A → Context B**: short explanation
```

## Guardrails

- Draft in chat first
- Do not create the initial `CONTEXT-MAP.md` automatically
- Prefer the minimum clear set of contexts
- Recommend `context-glossary` next for refining a chosen context's terminology
- Recommend `/deep-plan` after the context map is agreed enough to guide planning
