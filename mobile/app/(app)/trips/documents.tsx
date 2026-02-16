import { useLocalSearchParams } from 'expo-router';
import { View, Text } from 'react-native';
import DocumentsScreen from '../../../src/components/DocumentsScreen';
import { useTheme } from '../../../src/context/ThemeContext';

export default function DocumentsRoute() {
  const { tripId } = useLocalSearchParams<{ tripId: string }>();
  const { colors } = useTheme();
  const id = parseInt(tripId ?? '', 10);

  if (isNaN(id)) {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <Text style={{ fontSize: 16, color: colors.error }}>Invalid trip ID</Text>
      </View>
    );
  }

  return <DocumentsScreen tripId={id} />;
}
