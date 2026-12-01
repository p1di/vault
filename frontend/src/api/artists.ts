import { get, put, getCSRFToken, getStoredAccessToken } from './client'
import type { ArtistDetails, UpdateArtistRequest } from '../types/api'
import { getApiBaseUrl } from '../lib/serverUrl'

export async function getArtist(name: string): Promise<ArtistDetails> {
  return get<ArtistDetails>(`/api/artists/${encodeURIComponent(name)}`)
}

export async function updateArtist(name: string, data: UpdateArtistRequest): Promise<ArtistDetails> {
  return put<ArtistDetails>(`/api/artists/${encodeURIComponent(name)}`, data)
}

export async function uploadArtistPhoto(name: string, file: File): Promise<ArtistDetails> {
  const formData = new FormData()
  formData.append('photo', file)

  const headers: Record<string, string> = {}
  const csrfToken = getCSRFToken()
  if (csrfToken) {
    headers['X-CSRF-Token'] = csrfToken
  }
  const accessToken = getStoredAccessToken()
  if (accessToken) {
    headers.Authorization = `Bearer ${accessToken}`
  }

  const response = await fetch(`${getApiBaseUrl()}/api/artists/${encodeURIComponent(name)}/photo`, {
    method: 'POST',
    body: formData,
    credentials: 'include',
    headers,
  })

  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Failed to upload photo' }))
    throw new Error(error.error || 'Failed to upload photo')
  }

  return response.json()
}
