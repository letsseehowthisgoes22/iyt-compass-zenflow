import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
} from 'react-native';
import { useRouter } from 'expo-router';
import { format } from 'date-fns';
import { useAuth } from '../../../src/context/AuthContext';
import { getTrips } from '../../../src/api/trips';
import { isTracking, getActiveTripId } from '../../../src/services/locationService';
import { useTheme, TRIP_STATUS_COLORS } from '../../../src/context/ThemeContext';
import type { Trip, TripStatus } from '../../../src/types';

const STATUS_LABELS: Record<TripStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export default function TripListScreen() {
  const { user } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeTripId, setActiveTripId] = useState<number | null>(null);

  const fetchTrips = useCallback(async () => {
    try {
      setError(null);
      const data = await getTrips();
      setTrips(data);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load trips');
    }
  }, []);

  const checkActiveTracking = useCallback(async () => {
    const tracking = await isTracking();
    if (tracking) {
      const tripId = await getActiveTripId();
      setActiveTripId(tripId);
    } else {
      setActiveTripId(null);
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await Promise.all([fetchTrips(), checkActiveTracking()]);
      setLoading(false);
    })();
  }, [fetchTrips, checkActiveTracking]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchTrips(), checkActiveTracking()]);
    setRefreshing(false);
  }, [fetchTrips, checkActiveTracking]);

  const handleTripPress = (trip: Trip) => {
    router.push(`/(app)/trips/${trip.id}`);
  };

  const renderTrip = ({ item }: { item: Trip }) => {
    const isActive = activeTripId === item.id;
    const statusColor = TRIP_STATUS_COLORS[item.status] ?? colors.textSecondary;

    return (
      <TouchableOpacity
        style={[
          styles.tripCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
          isActive && { borderColor: colors.success, borderWidth: 2 },
        ]}
        onPress={() => handleTripPress(item)}
        activeOpacity={0.7}
      >
        <View style={styles.tripHeader}>
          <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
            {item.client_name}
          </Text>
          <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
            <Text style={styles.statusText}>
              {STATUS_LABELS[item.status]}
            </Text>
          </View>
        </View>

        {isActive && (
          <View style={[styles.trackingBadge, { backgroundColor: colors.successBg }]}>
            <View style={[styles.trackingDot, { backgroundColor: colors.success }]} />
            <Text style={[styles.trackingText, { color: colors.successBgText }]}>GPS Tracking Active</Text>
          </View>
        )}

        <View style={styles.tripDetails}>
          <View style={styles.locationRow}>
            <View style={[styles.locationIcon, { backgroundColor: colors.primary }]}>
              <Text style={styles.locationIconText}>A</Text>
            </View>
            <Text style={[styles.locationText, { color: colors.text }]} numberOfLines={1}>
              {item.pickup_location}
            </Text>
          </View>
          <View style={[styles.locationDivider, { backgroundColor: colors.border }]} />
          <View style={styles.locationRow}>
            <View style={[styles.locationIcon, { backgroundColor: colors.primary }]}>
              <Text style={styles.locationIconText}>B</Text>
            </View>
            <Text style={[styles.locationText, { color: colors.text }]} numberOfLines={1}>
              {item.dropoff_location}
            </Text>
          </View>
        </View>

        {user?.role !== 'agent' && item.agent_name && (
          <Text style={[styles.agentName, { color: colors.textSecondary }]}>Agent: {item.agent_name}</Text>
        )}

        <View style={styles.tripFooter}>
          <Text style={[styles.dateText, { color: colors.textSecondary }]}>
            {format(new Date(item.scheduled_start), 'MMM d, yyyy h:mm a')}
          </Text>
          <Text style={[styles.modeText, { color: colors.accent }]}>
            {item.transport_mode === 'flight' ? '✈️' : '🚗'}{' '}
            {item.transport_mode === 'flight'
              ? (item.flight_number
                  ? `${item.airline ? item.airline + ' ' : ''}${item.flight_number}`
                  : 'Flight')
              : 'Driving'}
          </Text>
        </View>
      </TouchableOpacity>
    );
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Text style={[styles.heading, { color: colors.text }]}>
          {user?.role === 'agent'
            ? 'My Trips'
            : user?.role === 'admin'
              ? 'All Trips'
              : 'Tracking'}
        </Text>
        <Text style={[styles.subtext, { color: colors.textSecondary }]}>
          {trips.length} trip{trips.length !== 1 ? 's' : ''} assigned
        </Text>
      </View>

      {error && (
        <View style={[styles.errorBanner, { backgroundColor: colors.errorBg }]}>
          <Text style={[styles.errorText, { color: colors.errorBgText }]}>{error}</Text>
          <TouchableOpacity onPress={fetchTrips}>
            <Text style={[styles.retryText, { color: colors.error }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={trips}
        renderItem={renderTrip}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={
          trips.length === 0 ? styles.emptyContainer : styles.listContent
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyState}>
            <Text style={styles.emptyIcon}>
              {user?.role === 'agent' ? '📋' : '📍'}
            </Text>
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {user?.role === 'agent'
                ? 'No trips assigned'
                : 'No transports to track'}
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              {user?.role === 'agent'
                ? 'When an admin assigns you to a transport, it will appear here.'
                : user?.role === 'admin'
                  ? 'Create a new trip to get started.'
                  : 'When a transport is scheduled for your child or patient, it will appear here.'}
            </Text>
          </View>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  header: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  heading: {
    fontSize: 28,
    fontWeight: '700',
  },
  subtext: {
    fontSize: 14,
    marginTop: 2,
  },
  listContent: {
    padding: 16,
    paddingTop: 8,
  },
  tripCard: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    borderWidth: 1,
  },
  tripHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  clientName: {
    fontSize: 18,
    fontWeight: '600',
    flex: 1,
    marginRight: 8,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  trackingBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
    marginBottom: 8,
  },
  trackingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  trackingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  tripDetails: {
    marginBottom: 12,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  locationIcon: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  locationIconText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  locationText: {
    fontSize: 14,
    flex: 1,
  },
  locationDivider: {
    width: 1,
    height: 12,
    marginLeft: 10,
    marginVertical: 2,
  },
  agentName: {
    fontSize: 13,
    marginBottom: 8,
  },
  tripFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  dateText: {
    fontSize: 13,
  },
  modeText: {
    fontSize: 13,
    fontWeight: '500',
  },
  errorBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 16,
    borderRadius: 8,
    marginBottom: 4,
  },
  errorText: {
    fontSize: 14,
    flex: 1,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 12,
  },
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    padding: 32,
  },
  emptyIcon: {
    fontSize: 48,
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },
});
