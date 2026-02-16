import { Stack } from 'expo-router';
import { useAuth } from '../../../src/context/AuthContext';
import { useTheme } from '../../../src/context/ThemeContext';

export default function TripsLayout() {
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const isAgent = user?.role === 'agent';

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: isDark ? colors.surface : colors.primary },
        headerTintColor: isDark ? colors.text : '#ffffff',
        headerTitleStyle: { fontWeight: '600' },
      }}
    >
      <Stack.Screen name="index" options={{ headerShown: false }} />
      <Stack.Screen
        name="[id]"
        options={{
          title: isAgent ? 'Active Transport' : 'Live Tracking',
          headerBackTitle: isAgent ? 'Trips' : 'Back',
        }}
      />
      <Stack.Screen
        name="chat"
        options={{
          title: 'Chat',
          headerBackTitle: 'Back',
        }}
      />
      <Stack.Screen
        name="documents"
        options={{
          title: 'Documents',
          headerBackTitle: 'Back',
        }}
      />
      <Stack.Screen
        name="milestones"
        options={{
          title: 'Milestones',
          headerBackTitle: 'Back',
        }}
      />
      <Stack.Screen
        name="expenses"
        options={{
          title: 'Expenses',
          headerBackTitle: 'Back',
        }}
      />
      <Stack.Screen
        name="parent-form"
        options={{
          title: 'Parent Form',
          headerBackTitle: 'Back',
        }}
      />
    </Stack>
  );
}
