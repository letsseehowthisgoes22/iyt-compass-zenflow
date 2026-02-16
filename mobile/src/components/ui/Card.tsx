import React from 'react';
import { Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { radii, shadows, spacing } from '../../lib/theme';

interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  padding?: number;
  noBorder?: boolean;
  style?: StyleProp<ViewStyle>;
}

export function Card({
  children,
  onPress,
  padding = spacing.md,
  noBorder = false,
  style,
}: CardProps) {
  const { colors } = useTheme();

  const cardStyle: ViewStyle[] = [
    styles.base,
    shadows.sm,
    {
      backgroundColor: colors.surface,
      borderColor: noBorder ? 'transparent' : colors.border,
      padding,
    },
  ];

  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [...cardStyle, pressed && styles.pressed, style]}
      >
        {children}
      </Pressable>
    );
  }

  return <View style={[...cardStyle, style]}>{children}</View>;
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.lg,
    borderWidth: 1,
  },
  pressed: {
    opacity: 0.95,
  },
});
