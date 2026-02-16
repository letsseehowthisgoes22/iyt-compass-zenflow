import React, { useCallback, useRef, useState } from 'react';
import {
  Animated,
  LayoutAnimation,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  UIManager,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../../context/ThemeContext';
import { radii, spacing, typography } from '../../lib/theme';

// Enable LayoutAnimation on Android
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface ExpandableSectionProps {
  title: string;
  children: React.ReactNode;
  defaultExpanded?: boolean;
  headerRight?: React.ReactNode;
  variant?: 'card' | 'flat';
  style?: StyleProp<ViewStyle>;
}

export function ExpandableSection({
  title,
  children,
  defaultExpanded = false,
  headerRight,
  variant = 'card',
  style,
}: ExpandableSectionProps) {
  const { colors } = useTheme();
  const [expanded, setExpanded] = useState(defaultExpanded);
  const rotation = useRef(new Animated.Value(defaultExpanded ? 1 : 0)).current;

  const toggle = useCallback(() => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpanded((prev) => !prev);
    Animated.timing(rotation, {
      toValue: expanded ? 0 : 1,
      duration: 200,
      useNativeDriver: true,
    }).start();
  }, [rotation, expanded]);

  const rotate = rotation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '180deg'],
  });

  const isCard = variant === 'card';

  return (
    <View
      style={[
        isCard && [styles.card, { backgroundColor: colors.surface, borderColor: colors.border }],
        style,
      ]}
    >
      <Pressable onPress={toggle} style={styles.header}>
        <Text style={[styles.headerText, { color: colors.text }]}>{title}</Text>
        <View style={styles.headerRight}>
          {headerRight}
          <Animated.Text
            style={[styles.chevron, { color: colors.textSecondary, transform: [{ rotate }] }]}
          >
            {'\u25BC'}
          </Animated.Text>
        </View>
      </Pressable>

      {expanded && (
        <View style={[styles.content, { borderTopColor: colors.border }]}>{children}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: radii.lg,
    borderWidth: 1,
    overflow: 'hidden',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  headerText: {
    ...typography.subheadline,
    flex: 1,
  },
  headerRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  chevron: {
    fontSize: 12,
  },
  content: {
    borderTopWidth: 1,
    padding: spacing.md,
  },
});
