import { get, post, getCSRFToken, getStoredAccessToken } from './client'
import { getApiBaseUrl } from '../lib/serverUrl'
import { saveBlobToDevice } from '../lib/localDownload'

export async function getExportSize(): Promise<number> {
  const res = await get<{ size_bytes: number }>('/api/admin/instance/export/size')
  return res.size_bytes
}

export interface ExportResult {
  filename: string
  sizeBytes: number
}

export async function exportInstance(): Promise<ExportResult> {
	try {
		const token = getStoredAccessToken()
		const response = await fetch(`${getApiBaseUrl()}/api/admin/instance/export`, {
			method: 'GET',
			credentials: 'include',
			headers: token ? { Authorization: `Bearer ${token}` } : undefined,
		})

    if (!response.ok) {
      throw new Error('Failed to export instance')
    }

    const contentDisposition = response.headers.get('content-disposition')
    let filename = 'vault-backup.zip'
    if (contentDisposition) {
      const match = contentDisposition.match(/filename="(.+?)"/)
      if (match) {
        filename = match[1]
      }
    }

    const blob = await response.blob()
    await saveBlobToDevice(blob, filename)

    return { filename, sizeBytes: blob.size }
  } catch (error) {
    console.error('Failed to export instance:', error)
    throw error
  }
}

export async function importInstance(file: File): Promise<void> {
	const formData = new FormData()
	formData.append('backup', file)

	const headers: Record<string, string> = {}
	const csrfToken = getCSRFToken()
	if (csrfToken) headers['X-CSRF-Token'] = csrfToken
	const token = getStoredAccessToken()
	if (token) headers.Authorization = `Bearer ${token}`

	const response = await fetch(`${getApiBaseUrl()}/api/admin/instance/import`, {
		method: 'POST',
		credentials: 'include',
		headers,
		body: formData,
	})

  if (!response.ok) {
    const error = await response.text()
    throw new Error(error || 'Failed to import instance')
  }

  return await response.json()
}

export async function resetInstance(
  confirmName: string,
  newAdmin: { username: string; email: string; password: string }
): Promise<void> {
  return post('/api/admin/instance/reset', {
    confirm_name: confirmName,
    new_admin: newAdmin,
  })
}
