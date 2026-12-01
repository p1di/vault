import { createContext, useContext, useState, useEffect } from "react";
import type { ReactNode } from "react";
import type {
  User,
  LoginRequest,
  RegisterRequest,
  AuthResponse,
} from "../types/api";
import * as authApi from "../api/auth";
import { clearStoredAuthTokens, setStoredAuthTokens } from "../api/client";
import { clearPersistedQueryCache } from "../integrations/tanstack-query/root-provider";

const CACHED_USER_KEY = "vault-cached-user";

function readCachedUser(): User | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(CACHED_USER_KEY);
    return raw ? (JSON.parse(raw) as User) : null;
  } catch {
    return null;
  }
}

function writeCachedUser(user: User | null) {
  if (typeof window === "undefined") return;
  try {
    if (user) {
      window.localStorage.setItem(CACHED_USER_KEY, JSON.stringify(user));
    } else {
      window.localStorage.removeItem(CACHED_USER_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

interface AuthContextType {
	user: User | null;
	isAuthenticated: boolean;
	isLoading: boolean;
	login: (credentials: LoginRequest) => Promise<void>;
	register: (data: RegisterRequest) => Promise<void>;
	setAuthFromResponse: (response: AuthResponse) => void;
	logout: () => Promise<void>;
	refreshUser: () => Promise<void>;
	updateUsername: (username: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

interface AuthProviderProps {
  children: ReactNode;
}

export function AuthProvider({ children }: AuthProviderProps) {
	const [user, setUser] = useState<User | null>(() => readCachedUser());
	const [isLoading, setIsLoading] = useState(() => !readCachedUser());

	const updateUser = (nextUser: User | null) => {
		setUser(nextUser);
		writeCachedUser(nextUser);
	};

	useEffect(() => {
		let cancelled = false;
		const safetyTimer = window.setTimeout(() => {
			if (!cancelled) {
				setIsLoading(false);
			}
		}, 4500);

		const initAuth = async () => {
			try {
				await authApi.refresh();
				const userData = await authApi.getMe();
				if (!cancelled) {
					updateUser(userData);
				}
			} catch (error: any) {
				const status = error?.status ?? error?.response?.status;
				if (!cancelled) {
					if (status === 401 || status === 403) {
						clearStoredAuthTokens();
						updateUser(null);
					} else if (typeof navigator === "undefined" || navigator.onLine) {
						if (!readCachedUser()) {
							updateUser(null);
						}
					}
				}
			}
			window.clearTimeout(safetyTimer);
			if (!cancelled) {
				setIsLoading(false);
			}
		};

    initAuth();
    const handleAuthExpired = () => {
      if (!cancelled) {
        updateUser(null);
        setIsLoading(false);
      }
    };
    window.addEventListener("vault-auth-expired", handleAuthExpired);
    return () => {
      cancelled = true;
      window.clearTimeout(safetyTimer);
      window.removeEventListener("vault-auth-expired", handleAuthExpired);
    };
  }, []);

	const login = async (credentials: LoginRequest) => {
		const response: AuthResponse = await authApi.login(credentials);
		setStoredAuthTokens(response.access_token, response.refresh_token);
		updateUser(response.user);
	};

	const register = async (data: RegisterRequest) => {
		const response: AuthResponse = await authApi.register(data);
		setStoredAuthTokens(response.access_token, response.refresh_token);
		updateUser(response.user);
	};

	const setAuthFromResponse = (response: AuthResponse) => {
		setStoredAuthTokens(response.access_token, response.refresh_token);
		updateUser(response.user);
	};

	const logout = async () => {
		try {
			await authApi.logout();
		} catch {
		}
		clearStoredAuthTokens();
		updateUser(null);
		clearPersistedQueryCache();
	};

  const refreshUser = async () => {
		try {
			const userData = await authApi.getMe();
			updateUser(userData);
		} catch (error) {
			await logout();
		}
	};

  const updateUsername = async (username: string) => {
    try {
      const updatedUser = await authApi.updateUsername(username);
      updateUser(updatedUser);
    } catch (error) {
      throw error;
    }
  };

	const value: AuthContextType = {
		user,
		isAuthenticated: !!user,
		isLoading,
		login,
		register,
		setAuthFromResponse,
    logout,
    refreshUser,
    updateUsername,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
