import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import type { TripStatus } from '../../types';
import { radii, spacing, statusConfig, typography } from '../../lib/theme';

interface StatusPillProps {
  status: TripStatus;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

export function StatusPill({ status, size = 'md', style }: StatusPillProps) {
  const config = statusConfig[status];

  const isSm = size === 'sm';
  const fontSize = isSm ? 10 : typography.caption.fontSize;
  const paddingV = isSm ? 2 : spacing.xs;
  const paddingH = isSm ? spacing.sm : spacing.sm + 4;

  return (
    <View
      style={[
        styles.pill,
        {
          backgroundColor: config.backgroundColor,
          paddingVertical: paddingV,
          paddingHorizontal: paddingH,
        },
        style,
      ]}
    >
      <Text style={[styles.label, { color: config.color, fontSize }]}>{config.label}</Text>
    </View>
  );
}

interface CustomPillProps {
  label: string;
  color: string;
  backgroundColor: string;
  size?: 'sm' | 'md';
  style?: StyleProp<ViewStyle>;
}

export function CustomPill({ label, color, backgroundColor, size = 'md', style }: CustomPillProps) {
  const isSm = size === 'sm';
  const fontSize = isSm ? 10 : typography.caption.fontSize;
  const paddingV = isSm ? 2 : spacing.xs;
  const paddingH = isSm ? spacing.sm : spacing.sm + 4;

  return (
    <View
      style={[
        styles.pill,
        { backgroundColor, paddingVertical: paddingV, paddingHorizontal: paddingH },
        style,
      ]}
    >
      <Text style={[styles.label, { color, fontSize }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    borderRadius: radii.full,
    alignSelf: 'flex-start',
  },
  label: {
    fontWeight: '600',
  },
});
