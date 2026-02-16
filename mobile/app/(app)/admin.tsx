import { useState } from 'react';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/context/AuthContext';
import AdminDashboard from '../../src/components/AdminDashboard';
import CreateTripScreen from '../../src/components/CreateTripScreen';
import EditTripScreen from '../../src/components/EditTripScreen';
import { View, Text } from 'react-native';
import { useTheme } from '../../src/context/ThemeContext';

type AdminView =
  | { mode: 'dashboard' }
  | { mode: 'create' }
  | { mode: 'edit'; tripId: number };

export default function AdminScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const [view, setView] = useState<AdminView>({ mode: 'dashboard' });

  if (user?.role !== 'admin') {
    return (
      <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.background }}>
        <Text style={{ fontSize: 16, color: colors.textSecondary }}>
          Admin access required.
        </Text>
      </View>
    );
  }

  if (view.mode === 'create') {
    return (
      <CreateTripScreen
        onCreated={() => setView({ mode: 'dashboard' })}
        onCancel={() => setView({ mode: 'dashboard' })}
      />
    );
  }

  if (view.mode === 'edit') {
    return (
      <EditTripScreen
        tripId={view.tripId}
        onSaved={() => setView({ mode: 'dashboard' })}
        onCancel={() => setView({ mode: 'dashboard' })}
      />
    );
  }

  return (
    <AdminDashboard
      onViewTrip={(tripId) => router.push(`/(app)/trips/${tripId}`)}
      onEditTrip={(tripId) => setView({ mode: 'edit', tripId })}
      onCreateTrip={() => setView({ mode: 'create' })}
    />
  );
}
