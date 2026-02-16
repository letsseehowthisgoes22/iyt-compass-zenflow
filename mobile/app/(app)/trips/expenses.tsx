import { useLocalSearchParams } from 'expo-router';
import { View, StyleSheet } from 'react-native';
import ExpenseTracker from '../../../src/components/ExpenseTracker';
import { useTheme } from '../../../src/context/ThemeContext';

export default function ExpensesScreen() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { colors } = useTheme();
  const id = parseInt(tripId ?? '', 10);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ExpenseTracker tripId={id} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
