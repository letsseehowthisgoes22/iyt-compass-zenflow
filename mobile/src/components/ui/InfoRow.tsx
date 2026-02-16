import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { spacing, typography } from '../../lib/theme';

interface InfoRowProps {
  label: string;
  value: string | null | undefined;
  style?: StyleProp<ViewStyle>;
}

export function InfoRow({ label, value, style }: InfoRowProps) {
  const { colors } = useTheme();

  return (
    <View style={[styles.row, style]}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.value, { color: colors.text }]} numberOfLines={2}>
        {value || '\u2014'}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingVertical: spacing.sm,
  },
  label: {
    ...typography.caption,
    flex: 1,
  },
  value: {
    ...typography.body,
    flex: 2,
    textAlign: 'right',
  },
});
