import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query'
import type { UpdateArtistRequest } from '../types/api'
import * as artistsApi from '../api/artists'

export const artistKeys = {
  all: ['artists'] as const,
  detail: (name: string) => [...artistKeys.all, 'detail', name.toLowerCase()] as const,
}

export function useArtist(name: string | undefined) {
  return useQuery({
    queryKey: artistKeys.detail(name || ''),
    queryFn: () => artistsApi.getArtist(name as string),
    enabled: !!name && name.trim().length > 0,
  })
}

export function useUpdateArtist() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ name, data }: { name: string; data: UpdateArtistRequest }) =>
      artistsApi.updateArtist(name, data),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(artistKeys.detail(variables.name), data)
      queryClient.invalidateQueries({ queryKey: artistKeys.detail(variables.name) })
    },
  })
}

export function useUploadArtistPhoto() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ name, file }: { name: string; file: File }) =>
      artistsApi.uploadArtistPhoto(name, file),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(artistKeys.detail(variables.name), data)
      queryClient.invalidateQueries({ queryKey: artistKeys.detail(variables.name) })
    },
  })
}
