import { getApiBaseUrl } from '../lib/serverUrl'

export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
    public data?: any
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export interface RequestOptions extends RequestInit {
  requiresAuth?: boolean
  timeoutMs?: number
}

const ACCESS_TOKEN_STORAGE_KEY = 'vault-access-token'
const REFRESH_TOKEN_STORAGE_KEY = 'vault-refresh-token'

export function getStoredAccessToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function getStoredRefreshToken(): string | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage.getItem(REFRESH_TOKEN_STORAGE_KEY)
  } catch {
    return null
  }
}

export function setStoredAuthTokens(accessToken?: string | null, refreshToken?: string | null): void {
  if (typeof window === 'undefined') return
  try {
    if (accessToken) {
      window.localStorage.setItem(ACCESS_TOKEN_STORAGE_KEY, accessToken)
    }
    if (refreshToken) {
      window.localStorage.setItem(REFRESH_TOKEN_STORAGE_KEY, refreshToken)
    }
  } catch {
    // Ignore storage quota errors
  }
}

export function clearStoredAuthTokens(): void {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_STORAGE_KEY)
    window.localStorage.removeItem(REFRESH_TOKEN_STORAGE_KEY)
  } catch {
    // Ignore storage errors
  }
}


function getCookieValue(name: string): string | null {
	if (typeof document === 'undefined') return null
	const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`))
	return match ? decodeURIComponent(match[1]) : null
}

export function getCSRFToken(): string | null {
	return getCookieValue('csrf_token')
}

let inFlightRefresh: Promise<boolean> | null = null

async function tryRefreshAuthToken(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (inFlightRefresh) return inFlightRefresh

  inFlightRefresh = (async () => {
    try {
      const storedRefresh = getStoredRefreshToken()
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      }
      if (storedRefresh) {
        headers['X-Refresh-Token'] = storedRefresh
      }
      const csrfToken = getCSRFToken()
      if (csrfToken) {
        headers['X-CSRF-Token'] = csrfToken
      }

      const controller =
        typeof AbortController !== 'undefined' ? new AbortController() : null
      const timeoutId = controller
        ? window.setTimeout(() => controller.abort(), 5000)
        : undefined

      try {
        const res = await fetch(`${getApiBaseUrl()}/api/auth/refresh`, {
          method: 'POST',
          headers,
          credentials: 'include',
          body: JSON.stringify(storedRefresh ? { refresh_token: storedRefresh } : {}),
          signal: controller?.signal,
        })
        if (!res.ok) {
          if (res.status === 401 || res.status === 403) {
            clearStoredAuthTokens()
            window.dispatchEvent(new CustomEvent('vault-auth-expired'))
          }
          return false
        }
        const data = await res.json().catch(() => null)
        if (data?.access_token || data?.refresh_token) {
          setStoredAuthTokens(data.access_token, data.refresh_token)
        }
        return true
      } finally {
        if (timeoutId !== undefined) {
          window.clearTimeout(timeoutId)
        }
      }
    } catch {
      return false
    } finally {
      inFlightRefresh = null
    }
  })()

  return inFlightRefresh
}

async function apiClient<T>(
  endpoint: string,
  options: RequestOptions = {},
  hasRetriedAuth = false
): Promise<T> {
  const { requiresAuth = true, timeoutMs, headers = {}, ...restOptions } = options

  const url = `${getApiBaseUrl()}${endpoint}`

	const requestHeaders: Record<string, string> = {
		'Content-Type': 'application/json',
		...(headers as Record<string, string>),
	}

	const accessToken = getStoredAccessToken()
	if (accessToken && !requestHeaders.Authorization) {
		requestHeaders.Authorization = `Bearer ${accessToken}`
	}

	const method = (restOptions.method || 'GET').toUpperCase()
	if (method !== 'GET' && method !== 'HEAD' && method !== 'OPTIONS') {
		const csrfToken = getCSRFToken()
		if (csrfToken) {
			requestHeaders['X-CSRF-Token'] = csrfToken
		}
	}

  const effectiveTimeoutMs =
    timeoutMs ?? (endpoint.startsWith('/api/auth/') ? 5000 : undefined)
  const controller =
    typeof AbortController !== 'undefined' && !restOptions.signal && effectiveTimeoutMs
      ? new AbortController()
      : null
  const timeoutId =
    controller && effectiveTimeoutMs
      ? window.setTimeout(() => controller.abort(), effectiveTimeoutMs)
      : undefined

  try {
		const response = await fetch(url, {
			...restOptions,
			headers: requestHeaders,
			credentials: 'include',
			signal: restOptions.signal ?? controller?.signal,
		})

		if (response.status === 401) {
			const isAuthEndpoint =
				endpoint.startsWith('/api/auth/login') ||
				endpoint.startsWith('/api/auth/register') ||
				endpoint.startsWith('/api/auth/refresh') ||
				endpoint.startsWith('/api/auth/check-users')

			if (!isAuthEndpoint && !hasRetriedAuth && requiresAuth) {
				const refreshed = await tryRefreshAuthToken()
				if (refreshed) {
					return apiClient<T>(endpoint, options, true)
				}
				if (typeof navigator === 'undefined' || navigator.onLine) {
					clearStoredAuthTokens()
					window.dispatchEvent(new CustomEvent('vault-auth-expired'))
				}
			}

			if (!endpoint.startsWith('/api/auth/me') && !endpoint.startsWith('/api/auth/refresh')) {
				const pathname = window.location.pathname
				if (pathname.startsWith('/profile') || pathname.startsWith('/admin')) {
					window.location.href = '/login'
				}
			}
			throw new ApiError('Unauthorized', 401)
		}

    if (!response.ok) {
      let errorMessage = `HTTP ${response.status}: ${response.statusText || 'Error'}`
      let errorData: any

      try {
        const text = await response.text()
        try {
          errorData = JSON.parse(text)
          errorMessage = errorData.error || errorData.message || errorMessage
        } catch {
          if (text && text.trim()) {
            errorMessage = text.trim()
          }
        }
      } catch {
      }

      throw new ApiError(errorMessage, response.status, errorData)
    }

    if (response.status === 204 || response.headers.get('content-length') === '0') {
      return undefined as T
    }

    return await response.json()
  } catch (error) {
    if (error instanceof ApiError) {
      throw error
    }

    throw new ApiError(
      error instanceof Error ? error.message : 'Network error',
      0
    )
  } finally {
    if (timeoutId !== undefined) {
      window.clearTimeout(timeoutId)
    }
  }
}

export async function get<T>(endpoint: string, options?: RequestOptions): Promise<T> {
  return apiClient<T>(endpoint, { ...options, method: 'GET' })
}

export async function post<T>(
  endpoint: string,
  data?: any,
  options?: RequestOptions
): Promise<T> {
  return apiClient<T>(endpoint, {
    ...options,
    method: 'POST',
    body: data ? JSON.stringify(data) : undefined,
  })
}

export async function put<T>(
  endpoint: string,
  data?: any,
  options?: RequestOptions
): Promise<T> {
  return apiClient<T>(endpoint, {
    ...options,
    method: 'PUT',
    body: data ? JSON.stringify(data) : undefined,
  })
}

export async function del<T>(endpoint: string, options?: RequestOptions): Promise<T> {
  return apiClient<T>(endpoint, { ...options, method: 'DELETE' })
}

export async function patch<T>(
  endpoint: string,
  data?: any,
  options?: RequestOptions
): Promise<T> {
  return apiClient<T>(endpoint, {
    ...options,
    method: 'PATCH',
    body: data ? JSON.stringify(data) : undefined,
  })
}

// debugAuth helpers removed with cookie-based auth
