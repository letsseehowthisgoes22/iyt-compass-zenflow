import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useRef,
  ReactNode,
} from 'react';
import * as SecureStore from 'expo-secure-store';
import { User, AuthContextType } from '../types';
import * as authApi from '../api/auth';
import { STORAGE_KEYS } from '../constants';
import {
  registerForPushNotificationsAsync,
  registerDeviceToken,
  unregisterDeviceToken,
} from '../services/notificationService';

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const pushTokenRef = useRef<string | null>(null);

  // Register push token with backend after authentication
  const setupPushNotifications = useCallback(async () => {
    try {
      const pushToken = await registerForPushNotificationsAsync();
      if (pushToken) {
        pushTokenRef.current = pushToken;
        await registerDeviceToken(pushToken);
      }
    } catch (error) {
      console.warn('Failed to set up push notifications:', error);
    }
  }, []);

  // Restore session from secure storage on mount
  useEffect(() => {
    (async () => {
      try {
        const storedToken = await SecureStore.getItemAsync(
          STORAGE_KEYS.AUTH_TOKEN,
        );
        if (storedToken) {
          // Set token first so the API client interceptor can use it
          setToken(storedToken);

          // Validate token by fetching current user
          const currentUser = await authApi.getMe();
          setUser(currentUser);
        }
      } catch {
        // Token invalid or network error — clear stored credentials
        await SecureStore.deleteItemAsync(STORAGE_KEYS.AUTH_TOKEN);
        await SecureStore.deleteItemAsync(STORAGE_KEYS.USER_DATA);
        setToken(null);
        setUser(null);
      } finally {
        setIsLoading(false);
      }
    })();
  }, []);

  // Register push token whenever user becomes authenticated
  useEffect(() => {
    if (user && token) {
      setupPushNotifications();
    }
  }, [user, token, setupPushNotifications]);

  const login = useCallback(async (email: string, password: string) => {
    const response = await authApi.login(email, password);
    await SecureStore.setItemAsync(STORAGE_KEYS.AUTH_TOKEN, response.token);
    await SecureStore.setItemAsync(
      STORAGE_KEYS.USER_DATA,
      JSON.stringify(response.user),
    );
    setToken(response.token);
    setUser(response.user);
  }, []);

  const logout = useCallback(async () => {
    // Unregister push token before clearing auth state
    if (pushTokenRef.current) {
      try {
        await unregisterDeviceToken(pushTokenRef.current);
      } catch {
        // Ignore — we're logging out anyway
      }
      pushTokenRef.current = null;
    }

    try {
      await authApi.logout();
    } catch {
      // Ignore logout API errors — clear local state regardless
    }
    await SecureStore.deleteItemAsync(STORAGE_KEYS.AUTH_TOKEN);
    await SecureStore.deleteItemAsync(STORAGE_KEYS.USER_DATA);
    setToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider value={{ user, token, login, logout, isLoading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
