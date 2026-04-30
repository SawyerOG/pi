---
name: react-principals
description: Build or refactor React and TypeScript UI code using TanStack Query for server state and Zustand with Immer for client state, following a small, feature-local module structure. Use when creating components, queries, mutations, stores, or reviewing React code against these principles.
---

# React Principals

This document is policy, not suggestion.

Use this skill when writing, refactoring, or reviewing React code for this team. Default to these rules unless a concrete constraint forces an exception. Any exception must be stated explicitly.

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

### 2. Call queries where the data is actually used

- `useQuery` and `useMutation` must live in the component that consumes them
- Do **not** wrap React Query in custom hooks as a normal pattern
- Do **not** create `useThingQuery`, `useThingMutation`, or similar abstraction layers unless there is an unusually strong reason and the tradeoff is explicitly justified
- Keep the query definition visible in the component so keys, params, shaping, invalidation, and usage remain local and readable
- Do not fetch high in the tree and drill query results through multiple layers of props
- Passing query results down one level is acceptable only when the child is very small/presentational and has no meaningful state of its own
- Prefer colocated data usage over centralized container components

### 3. Use React Query's memoization instead of rebuilding derived data in render

Use `select` to shape data into the structure the component needs.

Good uses of `select`:
- build `byId` maps
- build ordered `ids` arrays
- precompute small view models
- expose a component-ready shape

Avoid:
- repeated `.find()` over arrays during render when selection is driven by an id
- unnecessary `useMemo` for data that can be derived once in `select`
- copying query data into state just to make lookup easier
- wrapping query definitions in custom hooks that hide data ownership and usage

### 4. Store keys in state, not duplicated objects

If the UI needs a selected entity:
- store `selectedId` in local state or Zustand
- read the selected record from query-derived data, ideally from a `byId` object created in `select`

Prefer this:

```tsx
const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)

const usersQuery = useQuery({
  queryKey: ["users"],
  queryFn: fetchUsers,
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
const usersQuery = useQuery({ queryKey: ["users"], queryFn: fetchUsers })
const [selectedUserId, setSelectedUserId] = React.useState<string | null>(null)
const activeUser = usersQuery.data?.find((user) => user.id === selectedUserId)
```

### 5. Mutations must update or invalidate server state cleanly

- Use `useMutation` for writes
- Invalidate or update the relevant query cache after success
- Keep mutation side effects close to the component that triggers them
- Do not create separate ad-hoc client caches for server responses

## Effects and React 19 Compiler

### 1. `useEffect` should almost never be used

`useEffect` is not a general-purpose data-flow tool.

Do **not** use it for:
- fetching server data
- copying props into state
- copying query data into state
- deriving render data
- reacting to ordinary state changes when the logic can happen directly in an event handler or during render

Before using `useEffect`, justify it explicitly. Valid reasons usually mean synchronizing React with an external system, such as:
- browser APIs
- subscriptions
- timers
- imperative widgets
- manual DOM integration
- non-React libraries with lifecycle requirements

If no external system exists, `useEffect` is almost certainly the wrong tool.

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

Example:

```ts
import { create } from "zustand"
import { immer } from "zustand/middleware/immer"

type UsersStore = {
  ui: {
    filters: {
      search: string
      status: "all" | "active" | "archived"
    }
    selection: {
      selectedUserId: string | null
    }
    dialogs: {
      createOpen: boolean
    }
  }
  actions: {
    setSearch: (search: string) => void
    setStatus: (status: "all" | "active" | "archived") => void
    selectUser: (id: string | null) => void
    setCreateOpen: (open: boolean) => void
  }
}

export const useUsersStore = create<UsersStore>()(
  immer((set) => ({
    ui: {
      filters: { search: "", status: "all" },
      selection: { selectedUserId: null },
      dialogs: { createOpen: false },
    },
    actions: {
      setSearch: (search) =>
        set((state) => {
          state.ui.filters.search = search
        }),
      setStatus: (status) =>
        set((state) => {
          state.ui.filters.status = status
        }),
      selectUser: (id) =>
        set((state) => {
          state.ui.selection.selectedUserId = id
        }),
      setCreateOpen: (open) =>
        set((state) => {
          state.ui.dialogs.createOpen = open
        }),
    },
  }))
)
```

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
  UsersScreen.tsx
  UsersTable.tsx
  UserDetails.tsx
  users-store.ts
```

If several tiny components are closely related and easier to understand together, keeping them in one file is acceptable.

### 2. Keep components small and readable

- Extract subcomponents when it improves readability
- Keep similar tiny presentational components together when that is clearer
- Avoid giant files that mix fetching, mutation logic, view state, rendering branches, and unrelated helpers all in one place
- Prefer composition of small focused pieces

### 3. Group by feature, not by technical type alone

Favor local cohesion over global folders full of disconnected files.

## Required Implementation Workflow

When asked to build React code, follow this order:

1. Inspect the existing feature/module shape first
2. Decide what is server state, shared client state, and local component state
3. Put query/mutation hooks in the component that truly uses them
4. Do not hide React Query behind custom hooks unless there is a clearly justified exception
5. Use query `select` to shape server data for the UI
6. Store ids/keys in state instead of storing selected objects
7. Use Zustand with Immer for shared nested UI state
8. Avoid `useEffect` unless synchronizing with an external system and the reason is explicit
9. Avoid unnecessary manual memoization; React 19 compiler and query `select` should do most of the work
10. Split large rendering blocks into small colocated subcomponents
11. Keep prop APIs narrow and plain; avoid prop-drilling query objects through multiple layers

## Required Review Checklist

When reviewing or refactoring, actively look for and fix these anti-patterns:

- query data copied into `useState`
- query definitions hidden behind custom hooks without strong justification
- query results passed through many component layers
- repeated `.find()` or array scans for selected item lookup
- `useEffect` used for data flow, derivation, or synchronization that should not be an effect
- unnecessary `useMemo` / `useCallback`, especially where React 19 compiler or query `select` already covers the need
- Zustand storing fetched server payloads
- flat global stores with weak domain grouping
- large components that should be split into tighter feature-local pieces
- mutation flows that do not invalidate or update the query cache

## Default Verdicts

Apply these default decisions unless a concrete constraint is stated:

- custom React Query hook for ordinary component data access → **reject**
- `useEffect` used for derivation, syncing props to state, or reacting to normal render data → **reject**
- server data copied from React Query into `useState` or Zustand → **reject**
- repeated `.find()` / array scanning for selected queried records → **refactor to query `select` + id/key-based lookup**
- `useMemo` / `useCallback` added without a clear reason in React 19 → **remove**
- query results passed through multiple component layers → **refactor to colocated query usage**
- flat Zustand store for feature UI state → **refactor to nested store shape**
- large mixed-responsibility component → **split into tightly grouped subcomponents/modules**
- mutation without cache invalidation or cache update plan → **incomplete; fix before accepting**

## Enforcement

When producing code with this skill:

- Prefer concrete implementation over abstract commentary
- Follow existing naming/style conventions unless they conflict with this policy
- If the current codebase conflicts with these rules, move it toward compliance with the smallest clean change
- If you must deviate, state the reason explicitly
- Any `useEffect`, custom React Query hook, or manual memoization must come with a clear justification
- If two possible implementations exist, choose the one that better preserves these rules

For additional examples, see [references/examples.md](references/examples.md).
