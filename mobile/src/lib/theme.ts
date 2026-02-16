import { TextStyle } from 'react-native';
import type { TripStatus } from '../types';

// ---------------------------------------------------------------------------
// Spacing — 8px base unit
// ---------------------------------------------------------------------------

export const spacing = {
  xs: 4,
  sm: 8,
  md: 16,
  lg: 24,
  xl: 32,
  xxl: 48,
} as const;

// ---------------------------------------------------------------------------
// Corner radii
// ---------------------------------------------------------------------------

export const radii = {
  sm: 6,
  md: 10,
  lg: 16,
  xl: 24,
  full: 9999,
} as const;

// ---------------------------------------------------------------------------
// Typography presets (fontSize + fontWeight + lineHeight)
// ---------------------------------------------------------------------------

export const typography = {
  title: {
    fontSize: 28,
    fontWeight: '700' as TextStyle['fontWeight'],
    lineHeight: 34,
  },
  headline: {
    fontSize: 20,
    fontWeight: '600' as TextStyle['fontWeight'],
    lineHeight: 26,
  },
  subheadline: {
    fontSize: 16,
    fontWeight: '600' as TextStyle['fontWeight'],
    lineHeight: 22,
  },
  body: {
    fontSize: 15,
    fontWeight: '400' as TextStyle['fontWeight'],
    lineHeight: 22,
  },
  caption: {
    fontSize: 13,
    fontWeight: '400' as TextStyle['fontWeight'],
    lineHeight: 18,
  },
  overline: {
    fontSize: 11,
    fontWeight: '600' as TextStyle['fontWeight'],
    letterSpacing: 0.5,
    textTransform: 'uppercase' as TextStyle['textTransform'],
  },
} as const;

// ---------------------------------------------------------------------------
// Shadows
// ---------------------------------------------------------------------------

interface ShadowStyle {
  shadowColor: string;
  shadowOffset: { width: number; height: number };
  shadowOpacity: number;
  shadowRadius: number;
  elevation: number;
}

export const shadows: Record<'sm' | 'md' | 'lg', ShadowStyle> = {
  sm: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 3,
    elevation: 2,
  },
  md: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 6,
    elevation: 4,
  },
  lg: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 12,
    elevation: 8,
  },
};

// ---------------------------------------------------------------------------
// Status config — maps trip statuses to display labels and theme-independent
// pill colors (these are semantic and don't vary by light/dark mode).
// ---------------------------------------------------------------------------

export interface StatusConfigEntry {
  label: string;
  color: string;
  backgroundColor: string;
}

export const statusConfig: Record<TripStatus, StatusConfigEntry> = {
  scheduled: {
    label: 'Scheduled',
    color: '#3B82F6',
    backgroundColor: 'rgba(59, 130, 246, 0.15)',
  },
  in_progress: {
    label: 'In Progress',
    color: '#22C55E',
    backgroundColor: 'rgba(34, 197, 94, 0.15)',
  },
  completed: {
    label: 'Completed',
    color: '#6B7280',
    backgroundColor: 'rgba(107, 114, 128, 0.15)',
  },
  cancelled: {
    label: 'Cancelled',
    color: '#EF4444',
    backgroundColor: 'rgba(239, 68, 68, 0.15)',
  },
};
