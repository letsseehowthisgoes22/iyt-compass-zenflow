import { useLocalSearchParams } from 'expo-router';
import { View, StyleSheet } from 'react-native';
import TripMilestones from '../../../src/components/TripMilestones';
import { useTheme } from '../../../src/context/ThemeContext';

export default function MilestonesScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { colors } = useTheme();
  const id = parseInt(tripId ?? '', 10);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <TripMilestones tripId={id} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    padding: 16,
  },
});
