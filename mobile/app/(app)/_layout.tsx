import { Tabs } from 'expo-router';
import { Text } from 'react-native';
import { useAuth } from '../../src/context/AuthContext';
import { useTheme } from '../../src/context/ThemeContext';
import type { UserRole } from '../../src/types';

// Tab titles and icons per role for the trips tab
const TRIPS_TAB_CONFIG: Record<UserRole, { title: string; icon: string }> = {
  admin: { title: 'Trips', icon: '📋' },
  agent: { title: 'My Trips', icon: '🚗' },
  parent: { title: 'Tracking', icon: '📍' },
  clinician: { title: 'Tracking', icon: '📍' },
};

export default function AppLayout() {
  const { user } = useAuth();
  const { colors, isDark } = useTheme();
  const role = (user?.role ?? 'agent') as UserRole;
  const tripsConfig = TRIPS_TAB_CONFIG[role];

  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.textSecondary,
        tabBarStyle: {
          borderTopColor: colors.border,
          backgroundColor: colors.surface,
        },
        headerStyle: {
          backgroundColor: isDark ? colors.surface : colors.primary,
        },
        headerTintColor: isDark ? colors.text : '#ffffff',
        headerTitleStyle: {
          fontWeight: '600',
        },
      }}
    >
      {/* trips/ is a directory with its own Stack layout */}
      <Tabs.Screen
        name="trips"
        options={{
          title: tripsConfig.title,
          headerShown: false,
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>{tripsConfig.icon}</Text>
          ),
        }}
      />
      <Tabs.Screen
        name="chats"
        options={{
          title: 'Chats',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>💬</Text>
          ),
          // Only show chats tab for admin
          href: role === 'admin' ? '/(app)/chats' : null,
        }}
      />
      <Tabs.Screen
        name="map"
        options={{
          title: 'Map',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>🗺️</Text>
          ),
          // Only show map tab for admin
          href: role === 'admin' ? '/(app)/map' : null,
        }}
      />
      <Tabs.Screen
        name="admin"
        options={{
          title: 'Admin',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>🛠️</Text>
          ),
          // Only show admin tab for admin role
          href: role === 'admin' ? '/(app)/admin' : null,
        }}
      />
      <Tabs.Screen
        name="users"
        options={{
          title: 'Users',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>👥</Text>
          ),
          // Only show users tab for admin role
          href: role === 'admin' ? '/(app)/users' : null,
        }}
      />
      <Tabs.Screen
        name="settings"
        options={{
          title: 'Settings',
          tabBarIcon: ({ color }) => (
            <Text style={{ fontSize: 20, color }}>⚙️</Text>
          ),
        }}
      />
    </Tabs>
  );
}
