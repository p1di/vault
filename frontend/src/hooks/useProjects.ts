import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { Project, UpdateProjectRequest } from '../types/api'
import * as projectsApi from '../api/projects'
import { getOfflineProject, getOfflineProjects } from '../lib/offlineStorage'
import { saveBlobToDevice } from '../lib/localDownload'

export const projectKeys = {
  all: ['projects'] as const,
  lists: () => [...projectKeys.all, 'list'] as const,
  list: (folderId?: number | 'root') => [...projectKeys.lists(), { folderId }] as const,
  details: () => [...projectKeys.all, 'detail'] as const,
  detail: (id: string) => [...projectKeys.details(), id] as const,
}

function getOfflineFallbackProjects(folderId?: number | 'root'): Project[] {
  const offline = getOfflineProjects()
  if (typeof folderId === 'number') {
    return offline.filter((p) => p.folder_id === folderId)
  }
  return offline
}

/** @param folderId - If 'root', returns root-level projects. If number, returns projects in that folder. If undefined, returns all. */
export function useProjects(folderId?: number | 'root', options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: projectKeys.list(folderId),
    queryFn: async () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const offline = getOfflineFallbackProjects(folderId)
        if (offline.length > 0) return offline
      }
      try {
        return await projectsApi.getProjects(folderId)
      } catch (err) {
        const status = (err as any)?.status ?? (err as any)?.response?.status ?? 0
        const offline = getOfflineFallbackProjects(folderId)
        if ((status === 0 || (typeof navigator !== 'undefined' && !navigator.onLine)) && offline.length > 0) {
          return offline
        }
        throw err
      }
    },
    enabled: options?.enabled ?? true,
  })
}

export function useProject(id: string | undefined) {
  return useQuery({
    queryKey: projectKeys.detail(id as string),
    queryFn: async () => {
      if (id && typeof navigator !== 'undefined' && !navigator.onLine) {
        const offline = getOfflineProject(id)
        if (offline) return offline
      }
      try {
        return await projectsApi.getProject(id as string)
      } catch (err) {
        if (id) {
          const offline = getOfflineProject(id)
          if (offline) return offline
        }
        throw err
      }
    },
    enabled: !!id,
  })
}

export function useCreateProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: projectsApi.createProject,
    onSuccess: (newProject) => {
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.setQueryData(projectKeys.detail(newProject.public_id), newProject)
    },
  })
}

export function useUpdateProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, data }: { id: string; data: UpdateProjectRequest }) =>
      projectsApi.updateProject(id, data),
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: projectKeys.detail(id) })
      const previousProject = queryClient.getQueryData<Project>(
        projectKeys.detail(id)
      )
      if (previousProject) {
        queryClient.setQueryData<Project>(projectKeys.detail(id), {
          ...previousProject,
          ...data,
          updated_at: new Date().toISOString(),
        })
      }
      return { previousProject }
    },
    onError: (_err, { id }, context) => {
      if (context?.previousProject) {
        queryClient.setQueryData(projectKeys.detail(id), context.previousProject)
      }
    },
    onSettled: (_data, _error, { id }) => {
      queryClient.invalidateQueries({ queryKey: projectKeys.detail(id) })
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ["tracks"] })
      queryClient.invalidateQueries({ queryKey: ["project-tracks"] })
      queryClient.invalidateQueries({ queryKey: ["plain-tracks"] })
    },
  })
}

export function useDeleteProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: projectsApi.deleteProject,
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: projectKeys.lists() })
      const previousProjects = queryClient.getQueryData<Project[]>(
        projectKeys.list()
      )
      if (previousProjects) {
        queryClient.setQueryData<Project[]>(
          projectKeys.list(),
          previousProjects.filter((p) => p.public_id !== id)
        )
      }
      return { previousProjects }
    },
    onError: (_err, _id, context) => {
      if (context?.previousProjects) {
        queryClient.setQueryData(projectKeys.list(), context.previousProjects)
      }
    },
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ['folders'] })
    },
  })
}

export function useMoveProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, folderId }: { id: string; folderId: number | null }) =>
      projectsApi.moveProject(id, { folder_id: folderId }),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ['folders'] })
    },
  })
}

export function useMoveProjectsToFolder() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (params: {
      projectIds?: string[]
      projects?: projectsApi.ProjectWithOrder[]
      folderId: number
    }) => projectsApi.moveProjectsToFolder(params),
    onSettled: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ['folders'] })
    },
  })
}

export function useDuplicateProject() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (id: string) => projectsApi.duplicateProject(id),
    onSuccess: (newProject) => {
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ['folders'] })
      queryClient.setQueryData(projectKeys.detail(newProject.public_id), newProject)
    },
  })
}

export function useExportProject() {
  return useMutation({
    mutationFn: async ({ id, projectName }: { id: string; projectName: string }) => {
      const blob = await projectsApi.exportProject(id)
      const { savedPath } = await saveBlobToDevice(blob, `${projectName}.zip`)
      return { blob, savedPath }
    },
  })
}

export function useUpdateProjectNotes() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ id, notes, authorName }: { id: string; notes: string; authorName?: string }) =>
      projectsApi.updateProjectNotes(id, notes, authorName),
    onSuccess: (updatedProject) => {
      queryClient.setQueryData(projectKeys.detail(updatedProject.public_id), updatedProject)
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
    },
  })
}

export function usePrefetchProjects() {
  const queryClient = useQueryClient()

  return () => {
    queryClient.prefetchQuery({
      queryKey: projectKeys.list(),
      queryFn: () => projectsApi.getProjects(),
    })
  }
}

export function useReorderProjects() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (items: projectsApi.ReorderProjectItem[]) => projectsApi.reorderProjects(items),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: projectKeys.lists() })
      queryClient.invalidateQueries({ queryKey: ['folders'] })
    },
  })
}
