import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { Appearance, ColorSchemeName } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { statusConfig } from '../lib/theme';

// ---------------------------------------------------------------------------
// Color tokens — every color used in the app is derived from this palette.
// ---------------------------------------------------------------------------

export interface ThemeColors {
  /** Core brand */
  primary: string;
  primaryLight: string;
  accent: string;
  highlight: string;

  /** Backgrounds */
  background: string;
  surface: string;
  surfaceSecondary: string;

  /** Text */
  text: string;
  textSecondary: string;

  /** Borders */
  border: string;

  /** Semantic */
  success: string;
  warning: string;
  error: string;

  /** Chat */
  ownBubble: string;
  ownBubbleText: string;
  otherBubble: string;
  otherBubbleBorder: string;
  otherBubbleText: string;

  /** Misc */
  overlay: string;
  skeleton: string;

  /** Status-specific (soft backgrounds) */
  errorBg: string;
  warningBg: string;
  successBg: string;
  infoBg: string;
  errorBgText: string;
  warningBgText: string;
  successBgText: string;
  infoBgText: string;
}

export const LightColors: ThemeColors = {
  primary: '#1a1a2e',
  primaryLight: '#16213e',
  accent: '#0f3460',
  highlight: '#e94560',

  background: '#f8f9fa',
  surface: '#ffffff',
  surfaceSecondary: '#f1f3f5',

  text: '#1a1a2e',
  textSecondary: '#6B7280',

  border: '#E5E7EB',

  success: '#22C55E',
  warning: '#F59E0B',
  error: '#EF4444',

  ownBubble: '#0f3460',
  ownBubbleText: '#ffffff',
  otherBubble: '#ffffff',
  otherBubbleBorder: '#E5E7EB',
  otherBubbleText: '#1a1a2e',

  overlay: 'rgba(255,255,255,0.92)',
  skeleton: '#E5E7EB',

  errorBg: '#FEE2E2',
  warningBg: '#FEF3C7',
  successBg: '#DCFCE7',
  infoBg: '#DBEAFE',
  errorBgText: '#991B1B',
  warningBgText: '#92400E',
  successBgText: '#166534',
  infoBgText: '#1E40AF',
};

export const DarkColors: ThemeColors = {
  primary: '#7c8cf8',
  primaryLight: '#5b6abf',
  accent: '#5b9cf5',
  highlight: '#f06292',

  background: '#121212',
  surface: '#1e1e1e',
  surfaceSecondary: '#2a2a2a',

  text: '#E5E7EB',
  textSecondary: '#9CA3AF',

  border: '#374151',

  success: '#4ADE80',
  warning: '#FBBF24',
  error: '#F87171',

  ownBubble: '#3b5998',
  ownBubbleText: '#ffffff',
  otherBubble: '#2a2a2a',
  otherBubbleBorder: '#374151',
  otherBubbleText: '#E5E7EB',

  overlay: 'rgba(30,30,30,0.92)',
  skeleton: '#374151',

  errorBg: '#451a1a',
  warningBg: '#452a0a',
  successBg: '#0a3a1a',
  infoBg: '#0a1a3a',
  errorBgText: '#FCA5A5',
  warningBgText: '#FDE68A',
  successBgText: '#86EFAC',
  infoBgText: '#93C5FD',
};

// ---------------------------------------------------------------------------
// Semantic colors that don't change between themes
// ---------------------------------------------------------------------------

// Derived from the single source of truth in lib/theme.ts → statusConfig
export const TRIP_STATUS_COLORS: Record<string, string> = Object.fromEntries(
  Object.entries(statusConfig).map(([k, v]) => [k, v.color]),
);

export const ROLE_COLORS: Record<string, string> = {
  admin: '#EF4444',
  agent: '#3B82F6',
  parent: '#22C55E',
  clinician: '#A855F7',
};

// ---------------------------------------------------------------------------
// Context
// ---------------------------------------------------------------------------

type ThemeMode = 'light' | 'dark' | 'system';

interface ThemeContextValue {
  mode: ThemeMode;
  isDark: boolean;
  colors: ThemeColors;
  setMode: (mode: ThemeMode) => void;
}

const STORAGE_KEY = 'iyt_theme_mode';

const ThemeContext = createContext<ThemeContextValue>({
  mode: 'system',
  isDark: false,
  colors: LightColors,
  setMode: () => {},
});

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [systemScheme, setSystemScheme] = useState<ColorSchemeName>(Appearance.getColorScheme());

  // Restore saved preference
  useEffect(() => {
    SecureStore.getItemAsync(STORAGE_KEY).then((stored) => {
      if (stored === 'light' || stored === 'dark' || stored === 'system') {
        setModeState(stored);
      }
    });
  }, []);

  // Listen for system appearance changes
  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => {
      setSystemScheme(colorScheme);
    });
    return () => sub.remove();
  }, []);

  const setMode = useCallback((newMode: ThemeMode) => {
    setModeState(newMode);
    SecureStore.setItemAsync(STORAGE_KEY, newMode);
  }, []);

  const isDark = mode === 'dark' || (mode === 'system' && systemScheme === 'dark');

  const colors = isDark ? DarkColors : LightColors;

  return (
    <ThemeContext.Provider value={{ mode, isDark, colors, setMode }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
