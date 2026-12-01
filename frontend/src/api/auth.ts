import {
  get,
  post,
  put,
  del,
  getStoredRefreshToken,
  setStoredAuthTokens,
  clearStoredAuthTokens,
} from './client'
import type { User, LoginRequest, RegisterRequest, AuthResponse } from '../types/api'

export async function register(data: RegisterRequest): Promise<AuthResponse> {
  const response = await post<AuthResponse>('/api/auth/register', data, { requiresAuth: false })
  setStoredAuthTokens(response.access_token, response.refresh_token)
  return response
}

export async function login(credentials: LoginRequest): Promise<AuthResponse> {
	const response = await post<AuthResponse>('/api/auth/login', credentials, { requiresAuth: false })
	setStoredAuthTokens(response.access_token, response.refresh_token)
	return response
}

export async function refresh(): Promise<AuthResponse> {
	const storedRefresh = getStoredRefreshToken()
	const response = await post<AuthResponse>(
		'/api/auth/refresh',
		storedRefresh ? { refresh_token: storedRefresh } : {},
		{
			requiresAuth: false,
			timeoutMs: 5000,
			headers: storedRefresh ? { 'X-Refresh-Token': storedRefresh } : undefined,
		},
	)
	setStoredAuthTokens(response.access_token, response.refresh_token)
	return response
}

export async function getMe(): Promise<User> {
  return get<User>('/api/auth/me')
}

export async function checkUsersExist(): Promise<{ users_exist: boolean }> {
  return get<{ users_exist: boolean }>('/api/auth/check-users', {
    requiresAuth: false,
  })
}

export async function updateUsername(username: string): Promise<User> {
  return put<User>('/api/auth/username', { username })
}

export async function deleteAccount(password: string): Promise<void> {
	return del<void>('/api/auth/me', { body: JSON.stringify({ password }) })
}

export async function logout(): Promise<{ status: string }> {
	try {
		return await post<{ status: string }>('/api/auth/logout', {})
	} finally {
		clearStoredAuthTokens()
	}
}
