import { View, Text } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import UserManagementScreen from '../../src/components/UserManagementScreen';
import { useTheme } from '../../src/context/ThemeContext';

export default function UsersScreen() {
  const { user } = useAuth();
  const { colors } = useTheme();

  if (user?.role !== 'admin') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <Text style={{ fontSize: 16, color: colors.textSecondary }}>
          Admin access required.
        </Text>
      </View>
    );
  }

  return <UserManagementScreen />;
}
