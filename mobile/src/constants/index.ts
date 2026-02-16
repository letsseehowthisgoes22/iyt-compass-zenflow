import Constants from 'expo-constants';

// Re-export theme colors so existing imports continue to work.
// New code should use `useTheme()` instead of importing these directly.
export {
  LightColors as COLORS,
  TRIP_STATUS_COLORS,
  ROLE_COLORS,
} from '../context/ThemeContext';

// API base URL — reads from Expo config or defaults to local machine
// Using 127.0.0.1 instead of localhost for iOS simulator compatibility
export const API_URL =
  Constants.expoConfig?.extra?.apiUrl ?? 'http://127.0.0.1:8000';

// Location tracking
export const LOCATION_TASK_NAME = 'iyt-background-location';
export const LOCATION_INTERVAL_MOVING_MS = 15_000;
export const LOCATION_INTERVAL_STATIONARY_MS = 60_000;
export const LOCATION_DISTANCE_FILTER_M = 10;

// Company contact
export const IYT_COMPANY_EMAIL = 'info@interactiveyouthtransport.com';

// Calendar
export const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
] as const;

// Secure storage keys
export const STORAGE_KEYS = {
  AUTH_TOKEN: 'iyt_auth_token',
  USER_DATA: 'iyt_user_data',
  LOCATION_BUFFER: 'iyt_location_buffer',
} as const;
