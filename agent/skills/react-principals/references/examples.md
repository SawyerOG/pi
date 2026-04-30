# React Principals Examples

Use these examples when implementing or reviewing React code under the `react-principals` skill.

## Example: Query data shaped for selection

```tsx
import * as React from "react"
import { useQuery } from "@tanstack/react-query"

type Project = {
  id: string
  name: string
  status: "active" | "paused"
}

type ProjectsData = {
  ids: string[]
  byId: Record<string, Project>
}

async function fetchProjects(): Promise<Project[]> {
  const response = await fetch("/api/projects")
  return response.json()
}

export function ProjectsPane() {
  const [selectedProjectId, setSelectedProjectId] = React.useState<string | null>(null)

  const projectsQuery = useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
    select: (projects): ProjectsData => ({
      ids: projects.map((project) => project.id),
      byId: Object.fromEntries(projects.map((project) => [project.id, project])),
    }),
  })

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
            <button
              data-active={id === selectedProjectId}
              onClick={() => onSelectProject(id)}
            >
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
- query is called in the component that uses the data
- the query is not hidden behind a custom hook
- query `select` shapes the server response into `ids` + `byId`
- local state stores only `selectedProjectId`
- no repeated `.find()` in render
- no `useEffect` is needed for selection or data shaping
- child components receive plain data, not the full query object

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

### Hiding React Query inside a custom hook

```tsx
function useProjectsQuery() {
  return useQuery({
    queryKey: ["projects"],
    queryFn: fetchProjects,
  })
}

export function ProjectsPane() {
  const projectsQuery = useProjectsQuery()
  return <div>{projectsQuery.data?.length}</div>
}
```

Why this is bad:
- hides query ownership from the component using the data
- makes keys, params, shaping, and invalidation less obvious
- encourages abstraction before it is needed

### Copying query data into component state

```tsx
const projectsQuery = useQuery({ queryKey: ["projects"], queryFn: fetchProjects })
const [projects, setProjects] = React.useState<Project[]>([])

React.useEffect(() => {
  if (projectsQuery.data) {
    setProjects(projectsQuery.data)
  }
}, [projectsQuery.data])
```

Why this is bad:
- duplicates server state
- adds synchronization bugs
- throws away React Query's ownership of the data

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

### Repeated lookup by array scan

```tsx
const activeProject = projectsQuery.data?.find((project) => project.id === selectedProjectId)
```

Prefer storing `selectedProjectId` and reading from a `byId` map produced by query `select`.

### Using `useEffect` for ordinary data flow

```tsx
const [activeProject, setActiveProject] = React.useState<Project | null>(null)

React.useEffect(() => {
  if (!projectsQuery.data || !selectedProjectId) {
    setActiveProject(null)
    return
  }

  setActiveProject(
    projectsQuery.data.find((project) => project.id === selectedProjectId) ?? null,
  )
}, [projectsQuery.data, selectedProjectId])
```

Why this is bad:
- uses an effect for derivation that should happen during render
- creates duplicate state
- adds synchronization complexity for no benefit

### Unnecessary manual memoization in React 19

```tsx
const projectIds = React.useMemo(
  () => projectsQuery.data?.map((project) => project.id) ?? [],
  [projectsQuery.data],
)
```

Why this is bad:
- this shaping belongs in query `select`
- React 19 compiler already reduces the need for habitual memoization
- it adds noise without improving ownership or clarity
