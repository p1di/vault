import { get, post, put, del, getCSRFToken, getStoredAccessToken } from './client'
import type { Track, TrackWithShareInfo, CreateTrackRequest, UpdateTrackRequest } from '../types/api'
import { getApiBaseUrl } from '../lib/serverUrl'
import { saveBlobToDevice } from '../lib/localDownload'

export async function getTracks(projectId?: number): Promise<Track[]> {
  const endpoint = projectId
    ? `/api/tracks?project_id=${projectId}`
    : '/api/tracks'
  return get<Track[]>(endpoint)
}

export async function searchTracks(query?: string, limit?: number): Promise<Track[]> {
  const params = new URLSearchParams()
  if (query) params.append('q', query)
  if (limit) params.append('limit', limit.toString())
  const endpoint = params.toString() ? `/api/tracks/search?${params}` : '/api/tracks/search'
  return get<Track[]>(endpoint)
}

export async function getTrack(id: string): Promise<TrackWithShareInfo> {
  return get<TrackWithShareInfo>(`/api/tracks/${id}`)
}

export async function createTrack(data: CreateTrackRequest): Promise<Track> {
  return post<Track>('/api/tracks', data)
}

export async function updateTrack(
  id: string,
  data: UpdateTrackRequest
): Promise<Track> {
  return put<Track>(`/api/tracks/${id}`, data)
}

export async function deleteTrack(id: string): Promise<void> {
  return del<void>(`/api/tracks/${id}`)
}

export async function uploadTrack(
  file: File,
  projectId: number,
  metadata?: {
    title?: string
    artist?: string
    album?: string
  }
): Promise<Track> {
  const formData = new FormData()
  formData.append('file', file)
  formData.append('project_id', String(projectId))

  if (metadata?.title) formData.append('title', metadata.title)
  if (metadata?.artist) formData.append('artist', metadata.artist)
  if (metadata?.album) formData.append('album', metadata.album)

	const uploadHeaders: Record<string, string> = {}
	const csrfToken = getCSRFToken()
	if (csrfToken) uploadHeaders['X-CSRF-Token'] = csrfToken
	const accessToken = getStoredAccessToken()
	if (accessToken) uploadHeaders.Authorization = `Bearer ${accessToken}`

	const response = await fetch(`${getApiBaseUrl()}/api/library/upload`, {
		method: 'POST',
		credentials: 'include',
		headers: uploadHeaders,
		body: formData,
	})

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Upload failed' }))
    throw new Error(error.error || 'Upload failed')
  }

  return response.json()
}


export async function reorderTracks(
  trackOrders: Array<{ id: number; order: number }>
): Promise<void> {
  return post<void>('/api/tracks/reorder', { track_orders: trackOrders })
}

export async function downloadTrack(trackId: string, versionId: number): Promise<{ savedPath: string | null }> {
	const accessToken = getStoredAccessToken()
	const response = await fetch(`${getApiBaseUrl()}/api/tracks/${trackId}/versions/${versionId}/download`, {
		method: 'GET',
		credentials: 'include',
		headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : undefined,
	})

  if (!response.ok) {
    throw new Error('Failed to download track')
  }

  const contentDisposition = response.headers.get('Content-Disposition')
  let filename = 'track.mp3'
  if (contentDisposition) {
    const filenameMatch = contentDisposition.match(/filename="([^"]+)"|filename=([^;]+)/i)
    if (filenameMatch) {
      filename = (filenameMatch[1] || filenameMatch[2]).trim()
    }
  }

  const blob = await response.blob()
  return saveBlobToDevice(blob, filename)
}

export async function duplicateTrack(trackId: string): Promise<Track> {
  return post<Track>(`/api/tracks/${trackId}/duplicate`, {})
}

export async function moveTrack(trackId: string, projectId: number): Promise<Track> {
  return updateTrack(trackId, { project_id: projectId })
}

export async function updateTrackNotes(trackId: string, notes: string, authorName?: string): Promise<Track> {
  return updateTrack(trackId, { notes, notes_author_name: authorName })
}
