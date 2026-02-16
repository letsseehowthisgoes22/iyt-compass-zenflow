import { useLocalSearchParams } from 'expo-router';
import { View, StyleSheet } from 'react-native';
import ParentFormScreen from '../../../src/components/ParentFormScreen';
import { useTheme } from '../../../src/context/ThemeContext';

export default function ParentFormRoute() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { colors } = useTheme();
  const id = parseInt(tripId ?? '', 10);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ParentFormScreen tripId={id} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
