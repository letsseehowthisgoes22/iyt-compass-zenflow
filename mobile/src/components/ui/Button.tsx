import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { radii, spacing, typography } from '../../lib/theme';

type ButtonVariant = 'primary' | 'secondary' | 'outline' | 'ghost' | 'destructive';
type ButtonSize = 'sm' | 'md' | 'lg';

interface ButtonProps {
  title: string;
  onPress: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
  style?: StyleProp<ViewStyle>;
}

const sizeStyles: Record<ButtonSize, { paddingVertical: number; paddingHorizontal: number }> = {
  sm: { paddingVertical: spacing.xs, paddingHorizontal: spacing.sm },
  md: { paddingVertical: 10, paddingHorizontal: spacing.md },
  lg: { paddingVertical: 14, paddingHorizontal: spacing.lg },
};

const textSizes: Record<ButtonSize, number> = {
  sm: typography.caption.fontSize,
  md: typography.body.fontSize,
  lg: typography.subheadline.fontSize,
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  size = 'md',
  loading = false,
  disabled = false,
  fullWidth = false,
  style,
}: ButtonProps) {
  const { colors } = useTheme();

  const getVariantStyles = (): {
    container: ViewStyle;
    textColor: string;
    spinnerColor: string;
  } => {
    switch (variant) {
      case 'primary':
        return {
          container: { backgroundColor: colors.primary },
          textColor: '#ffffff',
          spinnerColor: '#ffffff',
        };
      case 'secondary':
        return {
          container: {
            backgroundColor: colors.surfaceSecondary,
            borderWidth: 1,
            borderColor: colors.border,
          },
          textColor: colors.text,
          spinnerColor: colors.text,
        };
      case 'outline':
        return {
          container: {
            backgroundColor: 'transparent',
            borderWidth: 1,
            borderColor: colors.primary,
          },
          textColor: colors.primary,
          spinnerColor: colors.primary,
        };
      case 'ghost':
        return {
          container: { backgroundColor: 'transparent' },
          textColor: colors.textSecondary,
          spinnerColor: colors.textSecondary,
        };
      case 'destructive':
        return {
          container: { backgroundColor: colors.error },
          textColor: '#ffffff',
          spinnerColor: '#ffffff',
        };
    }
  };

  const variantStyles = getVariantStyles();
  const sizeStyle = sizeStyles[size];

  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        styles.base,
        variantStyles.container,
        sizeStyle,
        fullWidth && styles.fullWidth,
        (disabled || loading) && styles.disabled,
        pressed && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variantStyles.spinnerColor} />
      ) : (
        <Text style={[styles.text, { color: variantStyles.textColor, fontSize: textSizes[size] }]}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: radii.md,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  text: {
    fontWeight: '600',
  },
  fullWidth: {
    width: '100%',
  },
  disabled: {
    opacity: 0.5,
  },
  pressed: {
    opacity: 0.85,
  },
});
