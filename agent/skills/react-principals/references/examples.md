# React Principals Examples

Use these examples when implementing or reviewing React code under the `react-principals` skill.

## Example: Feature-local `queries.ts` hook with render-ready data

```tsx
// projects/queries.ts
import { useQuery } from "@tanstack/react-query"
import type { Project } from "./types"

type ProjectsQueryData = {
  ids: string[]
  byId: Record<string, Project>
}

async function fetchProjects(): Promise<Project[]> {
  const response = await fetch("/api/projects")
  return response.json()
}

export function useProjectsQuery() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
    select: (projects): ProjectsQueryData => ({
      ids: projects.map((project) => project.id),
      byId: Object.fromEntries(projects.map((project) => [project.id, project])),
    }),
  })
}
```

```tsx
// projects/ProjectsPane.tsx
import * as React from "react"
import { useProjectsQuery } from "./queries"

export function ProjectsPane() {
  const [selectedProjectId, setSelectedProjectId] = React.useState<string | null>(null)
  const projectsQuery = useProjectsQuery()

  if (projectsQuery.isLoading) return <div>Loading...</div>
  if (projectsQuery.isError) return <div>Failed to load projects</div>
  if (!projectsQuery.data) return null

  const activeProjectId = selectedProjectId ?? projectsQuery.data.ids[0] ?? null
  const activeProject = activeProjectId ? projectsQuery.data.byId[activeProjectId] : null

  return (
    <div>
      <ProjectList
        ids={projectsQuery.data.ids}
        byId={projectsQuery.data.byId}
        selectedProjectId={activeProjectId}
        onSelectProject={setSelectedProjectId}
      />
      <ProjectDetails project={activeProject} />
    </div>
  )
}

type Project = {
  id: string
  name: string
  status: "active" | "paused"
}

type ProjectListProps = {
  ids: string[]
  byId: Record<string, Project>
  selectedProjectId: string | null
  onSelectProject: (id: string) => void
}

function ProjectList({ ids, byId, selectedProjectId, onSelectProject }: ProjectListProps) {
  return (
    <ul>
      {ids.map((id) => {
        const project = byId[id]
        return (
          <li key={id}>
            <button data-active={id === selectedProjectId} onClick={() => onSelectProject(id)}>
              {project.name}
            </button>
          </li>
        )
      })}
    </ul>
  )
}

function ProjectDetails({ project }: { project: Project | null }) {
  if (!project) return <div>No project selected</div>
  return <div>{project.name}</div>
}
```

Why this matches the principles:
- query hook lives in the feature’s `queries.ts`
- query keys stay colocated there
- the query result is render-ready
- local state stores only `selectedProjectId`
- selected lookup uses `byId`, not `.find()`
- no `useEffect` is needed for shaping or selection

## Example: Render-ready transformation in query/select

```tsx
// images/queries.ts
import { useQuery } from "@tanstack/react-query"

type ImagePreview = {
  id: string
  imageUrl: string
}

async function fetchImagePreview(id: string): Promise<ImagePreview> {
  const response = await fetch(`/api/images/${id}`)
  const blob = await response.blob()

  return {
    id,
    imageUrl: URL.createObjectURL(blob),
  }
}

export function useImagePreviewQuery(id: string | null) {
  return useQuery({
    queryKey: ["image-preview", id],
    queryFn: () => fetchImagePreview(id!),
    enabled: id !== null,
  })
}
```

Why this matches the principles:
- post-fetch transformation happens in the query layer
- the component receives render-ready `imageUrl`
- no effect-managed conversion step exists in the component

## Example: Shared UI state with Zustand + Immer

```ts
import { create } from "zustand"
import { immer } from "zustand/middleware/immer"

type ProjectUiStore = {
  ui: {
    filters: {
      search: string
      status: "all" | "active" | "paused"
    }
    layout: {
      detailsOpen: boolean
    }
    selection: {
      selectedProjectId: string | null
    }
  }
  actions: {
    setSearch: (search: string) => void
    setStatus: (status: "all" | "active" | "paused") => void
    setDetailsOpen: (open: boolean) => void
    selectProject: (id: string | null) => void
  }
}

export const useProjectUiStore = create<ProjectUiStore>()(
  immer((set) => ({
    ui: {
      filters: { search: "", status: "all" },
      layout: { detailsOpen: true },
      selection: { selectedProjectId: null },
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
      setDetailsOpen: (open) =>
        set((state) => {
          state.ui.layout.detailsOpen = open
        }),
      selectProject: (id) =>
        set((state) => {
          state.ui.selection.selectedProjectId = id
        }),
    },
  }))
)
```

Why this matches the principles:
- shared client state lives in Zustand
- state is nested by concern
- Immer keeps updates concise
- store contains UI state, not fetched project records

## Anti-patterns to avoid

### Cross-feature abstraction hook that hides ownership

```tsx
function useEntityQuery(entityType: string, id: string) {
  return useQuery({
    queryKey: ["entity", entityType, id],
    queryFn: () => fetch(`/api/${entityType}/${id}`).then((r) => r.json()),
  })
}
```

Why this is bad:
- hides feature ownership
- weakens colocated query-key conventions
- makes the feature’s server-state contract less explicit

### Query transformation in `useEffect`

```tsx
const imageQuery = useImageQuery(imageId)
const [imageUrl, setImageUrl] = React.useState<string | null>(null)

React.useEffect(() => {
  if (!imageQuery.data) return

  const url = URL.createObjectURL(imageQuery.data.blob)
  setImageUrl(url)

  return () => URL.revokeObjectURL(url)
}, [imageQuery.data])
```

Why this is bad:
- uses an effect for post-fetch transformation
- creates effect-managed render state
- the query should return render-ready data instead

### Repeated lookup by array scan

```tsx
const activeProject = projectsQuery.data?.find((project) => project.id === selectedProjectId)
```

Prefer storing `selectedProjectId` and reading from `byId` produced by the query layer.

### Copying query data into component state

```tsx
const projectsQuery = useProjectsQuery()
const [projects, setProjects] = React.useState<Project[]>([])

React.useEffect(() => {
  if (projectsQuery.data) {
    setProjects(Object.values(projectsQuery.data.byId))
  }
}, [projectsQuery.data])
```

Why this is bad:
- duplicates server state
- adds synchronization bugs
- throws away React Query ownership of the data

### Storing server collections in Zustand

```ts
const useProjectStore = create(() => ({
  projects: [],
  setProjects: (projects) => ({ projects }),
}))
```

Why this is bad:
- duplicates React Query cache responsibilities
- introduces multiple sources of truth

### Unnecessary manual memoization in React 19

```tsx
const projectIds = React.useMemo(
  () => projectsQuery.data?.ids ?? [],
  [projectsQuery.data],
)
```

Why this is bad:
- the query should already return render-ready data
- React 19 compiler reduces the need for habitual memoization
- it adds noise without improving ownership or clarity
