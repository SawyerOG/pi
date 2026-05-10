---
name: react-principals
description: Build or refactor React and TypeScript UI code using TanStack Query for server state and Zustand with Immer for client state, following a small, feature-local module structure. Use when creating components, queries, mutations, stores, or reviewing React code against these principles.
---

# React Principals

This document is policy, not suggestion.

Use this skill when writing, refactoring, or reviewing React code for this team. Default to these rules unless a concrete constraint forces an exception. Any exception must be stated explicitly.

## Project Override

In this codebase, feature-local query hooks in a colocated `queries.ts` file are the preferred pattern.

Use:
- `feature/queries.ts` for TanStack Query hooks and query keys
- `feature/types.ts` for related API/domain types
- components for rendering and event wiring

Do not inline `useQuery` in the component when the feature already uses a colocated `queries.ts` convention.

## Core Policy

Classify state before writing code:

1. **Server state** → use **TanStack Query** (`react-query`)
2. **Shared client/UI state** → use **Zustand with Immer**
3. **Purely local component state** → `React.useState` or `React.useReducer`

Do not mix these responsibilities without an explicit reason.

## React Query Rules

### 1. React Query owns all server data

- TanStack Query is the default and expected owner for fetching, caching, background refresh, and mutations
- Do **not** copy query data into local component state just to work with it
- Do **not** mirror server payloads into Zustand unless you are intentionally creating a local draft/edit buffer
- Trust the data returned by the query cache

### 2. Prefer feature-local query hooks in `queries.ts`

In this repo, the preferred pattern is feature-local query hooks in `queries.ts`.

- Keep query hooks in the feature’s `queries.ts`
- Keep query keys colocated there
- Keep related API/domain types in `types.ts`
- Let components focus on rendering, event wiring, and local UI state

Avoid cross-feature abstraction hooks that hide ownership.

Prefer feature-local query hooks in `queries.ts` when:
- the feature already follows that module structure
- query keys need to stay colocated
- multiple components in the feature share the same server-state contract

### 3. Use React Query's memoization instead of rebuilding derived data in render

Use `select` to shape data into the structure the UI needs.

Good uses of `select`:
- build `byId` maps
- build `byNumber` maps
- build ordered `ids` arrays
- precompute small view models
- expose a component-ready shape

Avoid:
- repeated `.find()` over arrays during render when selection is driven by a key
- unnecessary `useMemo` for data that can be derived once in `select`
- copying query data into state just to make lookup easier
- cross-feature hooks that hide data ownership and server-state contracts

### 4. Render-ready query results

Prefer query results that are ready to render.

Good:
- query returns `imageUrl`
- query returns `byId`
- query returns `byNumber`
- query returns filtered/sorted view models
- query returns a component-ready response shape

Avoid:
- query returns raw blob and component converts it later
- query returns array and component repeatedly scans it for active item lookup
- query returns server data that is copied into effect-managed local state

When queried data needs keyed lookup or render-ready post-processing, prefer doing that work in:
1. the query function, or
2. React Query `select`

If queried data needs keyed lookup, shape it in query/select.
If data is already local prop data, keep the rendering path declarative and effect-free.

Do **not** use `useEffect` to transform fetched data into render-ready state.

### 5. Store keys in state, not duplicated objects

If the UI needs a selected entity:
- store `selectedId`, `selectedKey`, or `selectedPageNumber` in local state or Zustand
- read the selected record from query-derived keyed data, ideally from `byId`, `byKey`, or `byNumber`

If UI state stores a selected key/id/page number, render code must read the active record from a keyed structure (`byId`, `byNumber`, etc.), not repeated `.find()` calls.

Prefer this:

```tsx
const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)

const usersQuery = useUsersQuery({
  select: (users) => ({
    ids: users.map((user) => user.id),
    byId: Object.fromEntries(users.map((user) => [user.id, user])),
  }),
})

const activeUserId = selectedUserId ?? usersQuery.data?.ids[0] ?? null
const activeUser = activeUserId ? usersQuery.data?.byId[activeUserId] : null
```

Avoid this:

```tsx
const usersQuery = useUsersQuery()
const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)
const activeUser = usersQuery.data?.find((user) => user.id === selectedUserId)
```

### 6. Mutations must update or invalidate server state cleanly

- Use `useMutation` for writes
- Invalidate or update the relevant query cache after success
- Keep mutation side effects close to the feature that triggers them
- Do not create separate ad-hoc client caches for server responses

## Effects and React 19 Compiler

### 1. `useEffect` should almost never be used

`useEffect` is not a general-purpose data-flow tool.

Do **not** use it for:
- fetching server data
- copying props into state
- copying query data into state
- deriving render data
- transforming fetched data into render-ready state
- reacting to ordinary state changes when the logic can happen directly in an event handler or during render

Before using `useEffect`, justify it explicitly. Valid reasons usually mean synchronizing React with an external system, such as:
- browser APIs
- subscriptions
- timers
- imperative widgets
- manual DOM integration
- non-React libraries with lifecycle requirements

If no external system exists, `useEffect` is almost certainly the wrong tool.

Examples of transformation that belong in query/select, not `useEffect`:
- blob → data URL
- array → `byId` map
- response → component-ready view model
- paged response → `byNumber` structure

If the component already receives local prop data in the correct shape, render from it directly instead of introducing effect-managed derived state.

### 2. React 19 compiler reduces manual memoization needs

Because this team uses React 19 with the compiler:
- do not add `useMemo` or `useCallback` by habit
- add manual memoization only when there is a clear need and you can justify it
- prefer plain readable code first
- prefer React Query `select` for server-data shaping before reaching for local memoization

## Zustand + Immer Rules

### 1. Zustand is the default shared client-state tool

Use Zustand when state is shared across multiple components or represents UI/workflow state that outlives a single component.

### 2. Prefer nested store state

Organize store state by feature/domain instead of flattening everything at the top level.

Prefer shapes like:

```ts
{
  filters: { search: "", status: "all" },
  selection: { selectedId: null },
  dialogs: { createOpen: false }
}
```

instead of a wide flat object with many unrelated keys.

### 3. Use Immer for updates

- Mutate drafts inside store actions
- Keep actions in the store
- Select only the smallest slice needed in each component

### 4. Do not put server payloads in Zustand by default

Good Zustand contents:
- selected ids
- filters
- sort/view preferences
- dialog open state
- wizard progress
- optimistic local-only UI state

Avoid storing:
- fetched collections already owned by React Query
- duplicated query results
- normalized server caches that should stay in TanStack Query

## Component and Module Structure

### 1. Build small, tightly grouped feature modules

Prefer a feature folder with closely related files, for example:

```text
users/
  queries.ts
  types.ts
  UsersScreen.tsx
  UsersTable.tsx
  UserDetails.tsx
  users-store.ts
```

If several tiny components are closely related and easier to understand together, keeping them in one file is acceptable.

### 2. Keep components small and readable

- Extract subcomponents when it improves readability
- Keep similar tiny presentational components together when that is clearer
- Avoid giant files that mix rendering, view state, and unrelated helpers all in one place
- Prefer composition of small focused pieces

### 3. Group by feature, not by technical type alone

Favor local cohesion over global folders full of disconnected files.

## Required Implementation Workflow

When asked to build React code, follow this order:

1. Inspect the existing feature/module shape first
2. Decide what is server state, shared client state, and local component state
3. Put feature query hooks and query keys in the feature’s `queries.ts`
4. Keep related API/domain types in the feature’s `types.ts`
5. Use the query function or query `select` to produce render-ready data
6. Store ids/keys/page numbers in state instead of storing selected objects
7. Read selected records from keyed structures, not repeated `.find()` calls
8. Use Zustand with Immer for shared nested UI state
9. Avoid `useEffect` unless synchronizing with an external system and the reason is explicit
10. Avoid unnecessary manual memoization; React 19 compiler and query `select` should do most of the work
11. Split large rendering blocks into small colocated subcomponents
12. Keep prop APIs narrow and plain; avoid prop-drilling query objects through multiple layers

## Required Review Checklist

When reviewing or refactoring, actively look for and fix these anti-patterns:

- query data copied into `useState`
- query logic moved out of the feature’s `queries.ts` without a strong reason
- query keys separated from the feature’s query hooks
- repeated `.find()` or array scans for selected item lookup
- `useEffect` used for data flow, derivation, or post-fetch transformation that should not be an effect
- unnecessary `useMemo` / `useCallback`, especially where React 19 compiler or query `select` already covers the need
- Zustand storing fetched server payloads
- flat global stores with weak domain grouping
- large components that should be split into tighter feature-local pieces
- mutation flows that do not invalidate or update the query cache

### Repo-specific review checks

- Is the query in the feature’s `queries.ts` file?
- Are query keys colocated there?
- Is selected entity/page lookup keyed rather than `.find()` based?
- Is post-fetch transformation happening in the query function or `select` instead of `useEffect`?

## Default Verdicts

Apply these default decisions unless a concrete constraint is stated:

- cross-feature abstraction hook that hides feature ownership → **reject**
- query outside the feature’s `queries.ts` without a good reason → **refactor back to feature-local query hook**
- `useEffect` used for derivation, syncing props to state, or reacting to normal render data → **reject**
- post-fetch transformation in `useEffect` instead of query/select → **refactor into query function or `select`**
- server data copied from React Query into `useState` or Zustand → **reject**
- repeated `.find()` / array scanning for selected queried records → **refactor to keyed lookup**
- `useMemo` / `useCallback` added without a clear reason in React 19 → **remove**
- query results passed through multiple component layers → **refactor to tighter feature-local ownership**
- flat Zustand store for feature UI state → **refactor to nested store shape**
- large mixed-responsibility component → **split into tightly grouped subcomponents/modules**
- mutation without cache invalidation or cache update plan → **incomplete; fix before accepting**

## Enforcement

When producing code with this skill:

- Prefer concrete implementation over abstract commentary
- Follow existing naming/style conventions unless they conflict with this policy
- If the current codebase conflicts with these rules, move it toward compliance with the smallest clean change
- If you must deviate, state the reason explicitly
- Any `useEffect`, manual memoization, or deviation from the feature-local `queries.ts` pattern must come with a clear justification
- If two possible implementations exist, choose the one that better preserves these rules

For additional examples, see [references/examples.md](references/examples.md).
