---
name: go-principles
description: Write, review, and refactor Go services built around PostgreSQL, SQLC, Echo, zerolog, and strict context propagation. Use when assessing Go architecture, tightening handler/service/query boundaries, or jump-starting an idiomatic data-first Go implementation.
---

# Go Principles

Use this skill when writing, reviewing, or refactoring Go code in a data-first service codebase.

This document is policy, not suggestion.

## Core Architecture

This codebase follows a **data-first** architecture:

- PostgreSQL schema is the source of truth
- SQLC generates database access code
- application logic is shaped around explicit queries
- no ORM
- no ad-hoc persistence layer abstractions unless they add clear value

Default stack assumptions:

- Database: PostgreSQL
- Query layer: SQLC
- HTTP: Echo
- Logging: zerolog
- Context propagation: required everywhere

If the repo clearly differs, inspect first and adapt carefully without violating the intent of these rules.

## Required Workflow

When implementing a feature, follow this order:

1. Start from the data model or SQL query
2. Define or refine the SQLC query
3. Build service logic around the generated query methods
4. Expose the capability through a thin Echo handler
5. Add focused logging and error mapping at boundaries

When reviewing code, inspect in this order:

1. query and data shape
2. service orchestration
3. transport boundary
4. context propagation
5. error handling
6. logging quality
7. concurrency and lifecycle control

## Architecture Rules

### 1. Data layer: SQLC is the foundation

- All persistence goes through SQLC-generated code
- Do **not** write raw SQL outside SQLC query files
- Do **not** wrap SQLC in repository layers unless there is concrete, demonstrated value
- Prefer explicit query methods over generic data helpers
- Let queries define capabilities
- Design application code around the available queries instead of inventing ORM-like models

### 2. Service layer owns business logic

- Services contain business rules and orchestration
- Services accept `context.Context`
- Services accept and return Go structs, often SQLC-generated types when appropriate
- Services must not depend on Echo types
- Keep logic explicit and readable
- Prefer small concrete structs over deep abstraction trees

Generated SQLC types are acceptable as domain/service types when they do not leak unnecessary DB-specific concerns.
If they do, define small explicit structs at the boundary that needs them.

### 3. Transport layer stays thin

Echo handlers should only:

- extract request context
- bind and validate input
- call a service
- map service results to HTTP responses

Handlers must **not**:

- call the database directly
- contain business logic
- hide orchestration in helper functions that secretly access the DB
- perform noisy or repetitive logging

Target: handlers should usually stay under about 30 lines.

Example pattern:

```go
func (h *Handler) CreateUser(c echo.Context) error {
    ctx := c.Request().Context()

    var req CreateUserRequest
    if err := c.Bind(&req); err != nil {
        return echo.NewHTTPError(http.StatusBadRequest, "invalid request")
    }

    res, err := h.service.CreateUser(ctx, req)
    if err != nil {
        return mapError(err)
    }

    return c.JSON(http.StatusCreated, res)
}
```

## SQLC Rules

- Prefer explicit, readable, clearly named queries
- Use SQL features well: joins, CTEs, `RETURNING`, filtering, aggregation
- Prefer one well-structured query over multiple avoidable round trips
- Let the database do set-based work when appropriate
- Do not create generic CRUD wrappers that weaken query clarity

Review for cases where multiple sequential queries should likely be a single SQL query.

## Context Rules

Context is mandatory.

- Every request-driven function should accept `context.Context`
- `context.Context` should be the first parameter after the receiver
- Pass context through handlers, services, DB calls, and external calls
- Respect cancellation and deadlines
- Do not replace request context with `context.Background()` in normal flow

Any missing or broken context propagation is a review issue.

## Error Handling Rules

- Always handle errors
- Wrap errors with operation context
- Prefer `fmt.Errorf("create user: %w", err)` style wrapping
- Do not leak raw database errors directly to HTTP responses
- Map errors at the HTTP boundary

Default HTTP mappings:

- not found -> 404
- validation failure -> 400
- conflict/uniqueness violations when understood -> 409
- unauthorized/forbidden when explicit -> 401/403
- everything else -> 500

Keep low-level error detail in logs, not public responses.

## Logging Rules

Use structured logging with zerolog only.

Good:

```go
log.Info().
    Str("user_id", id).
    Dur("duration", elapsed).
    Msg("user created")
```

Preferred methodology:

1. centralize logger construction in one package
2. use Echo middleware for request/access logging
3. use a centralized HTTP error handler for unexpected request failures
4. add service or worker logs only for meaningful business transitions or external-system boundaries
5. avoid logging the same failure at multiple layers unless each log adds distinct context

Rules:

- keep logger setup centralized; do not construct ad-hoc loggers throughout the codebase
- use environment-specific output only at logger construction time
  - readable console output in dev
  - structured JSON elsewhere
- treat request middleware logs as access logs
  - method
  - route or uri
  - status
  - latency
  - request_id if available
- treat the centralized HTTP error handler as the default place to log unhandled 5xx request failures
- handlers should usually return errors upward rather than logging and returning the same error
- services should log only when adding business context, state-transition visibility, or external-call visibility
- background jobs and startup/shutdown paths should log lifecycle events at clear boundaries
- include useful fields such as ids, durations, key parameters, and stable operation names
- keep field names stable across the codebase
- avoid duplicate logs for the same error at multiple layers unless each adds new context
- avoid logging every function call
- avoid unstructured printf-style logging
- avoid logging secrets, tokens, auth codes, raw cookies, or sensitive personal data in normal application flow
- if temporary development diagnostics require sensitive values, keep them explicit, local, short-lived, and remove them before merge or deployment
- if request correlation exists, preserve and propagate it consistently

For Echo services, the default should be:
- one centralized logger constructor
- one request logging middleware
- one centralized HTTP error logger
- optional business-event logs where they materially help operators understand important transitions

## Service Design Rules

- Keep services concrete unless interfaces are clearly needed
- Prefer direct dependency injection of SQLC query structs or close equivalents
- Keep orchestration readable and linear
- Avoid premature generalization
- Avoid package layouts that make tracing request -> service -> query harder

## Concurrency Rules

- Introduce concurrency only when it is necessary and justified
- Prefer the simplest correct pattern
- Never spawn goroutines without clear lifecycle control
- Propagate context into concurrent work
- Do not use concurrency to mask slow query design that should be fixed in SQL first

## Code Style

- Idiomatic Go always
- `gofmt` compliant
- short, clear names
- comments should explain **why**, not **what**
- keep APIs explicit
- prefer clarity over cleverness
- avoid overuse of pointers, interfaces, and indirection when values or concrete types are enough

## Review Checklist

When reviewing Go code, actively look for:

1. **Layering violations**
   - DB access in handlers
   - Echo types in services
   - hidden persistence in helpers

2. **SQL and data-shape issues**
   - avoidable query fan-out
   - raw SQL outside SQLC
   - generic abstractions that obscure real queries
   - missed opportunities for joins, CTEs, or `RETURNING`

3. **Go quality issues**
   - non-idiomatic naming or structure
   - unnecessary interfaces
   - over-abstracted code
   - unclear package boundaries

4. **Context issues**
   - missing `context.Context`
   - dropped request context
   - `context.Background()` used in request flow

5. **Error handling issues**
   - ignored errors
   - unwrapped errors
   - raw DB errors leaking to transport
   - weak HTTP error mapping

6. **Logging issues**
   - noisy logs
   - missing structured fields
   - duplicate boundary logging
   - access logs and error logs mixed together unclearly
   - unstructured output
   - secrets or sensitive data written to logs

7. **Concurrency issues**
   - unmanaged goroutines
   - missing cancellation
   - unnecessary parallelism

## Required Review Output

When asked to review code with this skill, provide:

### Findings
- concise list of issues by severity or impact

### Improved Version
- cleaned-up code or precise refactoring guidance

### Why It Is Better
- brief explanation tied to layering, SQLC usage, error handling, context, logging, or Go idioms

Be concrete. Prefer direct fixes over abstract advice.

## Session Kickstart Mode

When starting a new Go task and the requirements are still loose:

1. identify the core data entities and query needs
2. propose the SQLC query surface first
3. sketch service methods around those queries
4. sketch thin Echo handlers last
5. call out any open questions about transaction boundaries, error mapping, or response shapes

If the user is vague, push the discussion toward:
- the data model
- the exact query capability needed
- the service contract
- the handler contract

## Anti-Patterns

Strictly avoid:

- ORM-style abstraction layers over SQLC
- repository wrappers around SQLC without real value
- fat handlers
- hidden DB access in helpers
- global mutable state
- overuse of interfaces
- premature generalization
- contextless DB or external calls
- logging spam

## Default Verdicts

Apply these defaults unless the repo has a strong, explicit reason otherwise:

- DB call in handler -> reject
- Echo type in service -> reject
- raw SQL outside SQLC -> reject
- repository wrapper over SQLC with no clear value -> remove or bypass
- multiple queries where one SQL query would do -> refactor toward SQL
- missing context propagation -> fix before accepting
- raw DB error returned to client -> reject
- noisy logs or printf logging -> refactor to structured boundary logs
- unnecessary goroutine usage -> simplify
- interface introduced for a single implementation without a clear seam -> remove

## Enforcement

When producing code with this skill:

- prefer concrete implementation over commentary
- preserve existing conventions unless they conflict with this policy
- move the codebase toward clearer HTTP -> service -> query traceability
- if you must deviate, state the reason explicitly
- if two designs are possible, choose the one that is easier to trace, easier to test, and more idiomatic in Go
