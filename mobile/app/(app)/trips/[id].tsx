import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  ActivityIndicator,
  AppState,
  AppStateStatus,
  Linking,
  Platform,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { format } from 'date-fns';
import { useAuth } from '../../../src/context/AuthContext';
import { getTrip, updateTrip } from '../../../src/api/trips';
import {
  startTracking,
  stopTracking,
  isTracking as checkIsTracking,
  getActiveTripId,
  requestPermissions,
  checkPermissions,
  flushBuffer,
  getBufferCount,
} from '../../../src/services/locationService';
import ViewerTripDetail from '../../../src/components/ViewerTripDetail';
import FlightInfoCard from '../../../src/components/FlightInfoCard';
import { useTheme, TRIP_STATUS_COLORS } from '../../../src/context/ThemeContext';
import type { Trip, TripStatus } from '../../../src/types';

type GpsStatus = 'inactive' | 'tracking' | 'buffering' | 'error';

const STATUS_LABELS: Record<TripStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export default function ActiveTripScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { user } = useAuth();
  const tripId = parseInt(id ?? '', 10);

  // Viewer roles (parent, clinician, admin) see the live map + trip detail view
  const isViewer = user?.role !== 'agent';
  if (isViewer) {
    return (
      <ViewerTripDetail
        tripId={tripId}
        onChatPress={(id) => {
          router.push({ pathname: '/(app)/trips/chat', params: { tripId: String(id) } });
        }}
        onDocumentsPress={(id) => {
          router.push({ pathname: '/(app)/trips/documents', params: { tripId: String(id) } });
        }}
        onMilestonesPress={(id) => {
          router.push({ pathname: '/(app)/trips/milestones', params: { tripId: String(id) } });
        }}
        onExpensesPress={(id) => {
          router.push({ pathname: '/(app)/trips/expenses', params: { tripId: String(id) } });
        }}
        onParentFormPress={(id) => {
          router.push({ pathname: '/(app)/trips/parent-form', params: { tripId: String(id) } });
        }}
      />
    );
  }

  // Agent view continues below with GPS tracking controls
  return <AgentTripView tripId={tripId} />;
}

function AgentTripView({ tripId }: { tripId: number }) {
  const router = useRouter();
  const { colors } = useTheme();

  const [trip, setTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [gpsStatus, setGpsStatus] = useState<GpsStatus>('inactive');
  const [bufferCount, setBufferCount] = useState(0);

  const statusPollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // GPS Status Config (using dynamic theme colors)
  const GPS_STATUS_CONFIG: Record<
    GpsStatus,
    { color: string; bg: string; label: string }
  > = {
    inactive: { color: colors.textSecondary, bg: colors.surfaceSecondary, label: 'GPS Off' },
    tracking: { color: colors.successBgText, bg: colors.successBg, label: 'GPS Tracking' },
    buffering: { color: colors.warningBgText, bg: colors.warningBg, label: 'Buffering (Offline)' },
    error: { color: colors.errorBgText, bg: colors.errorBg, label: 'GPS Error' },
  };

  // Fetch trip data
  const fetchTrip = useCallback(async () => {
    if (isNaN(tripId)) {
      setError('Invalid trip ID');
      setLoading(false);
      return;
    }
    try {
      setError(null);
      const data = await getTrip(tripId);
      setTrip(data);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load trip');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  // Check GPS tracking status
  const refreshGpsStatus = useCallback(async () => {
    try {
      const tracking = await checkIsTracking();
      if (!tracking) {
        setGpsStatus('inactive');
        setBufferCount(0);
        return;
      }

      const activeTripId = await getActiveTripId();
      if (activeTripId !== tripId) {
        setGpsStatus('inactive');
        setBufferCount(0);
        return;
      }

      const count = await getBufferCount();
      setBufferCount(count);

      if (count > 0) {
        setGpsStatus('buffering');
      } else {
        setGpsStatus('tracking');
      }
    } catch {
      setGpsStatus('error');
    }
  }, [tripId]);

  useEffect(() => {
    fetchTrip();
    refreshGpsStatus();
  }, [fetchTrip, refreshGpsStatus]);

  // Poll GPS status every 5s while screen is visible
  useEffect(() => {
    statusPollRef.current = setInterval(refreshGpsStatus, 5000);
    return () => {
      if (statusPollRef.current) clearInterval(statusPollRef.current);
    };
  }, [refreshGpsStatus]);

  // Refresh when app comes back to foreground
  useEffect(() => {
    const handleAppState = (state: AppStateStatus) => {
      if (state === 'active') {
        refreshGpsStatus();
        fetchTrip();
      }
    };
    const sub = AppState.addEventListener('change', handleAppState);
    return () => sub.remove();
  }, [refreshGpsStatus, fetchTrip]);

  const handleStartTransport = useCallback(async () => {
    if (!trip || actionLoading) return;

    Alert.alert(
      'Start Transport',
      `Start tracking transport for ${trip.client_name}?\n\nGPS tracking will begin and continue in the background.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Start',
          style: 'default',
          onPress: async () => {
            setActionLoading(true);
            try {
              // Check and request permissions inside the callback to avoid
              // the race between permission check and user tapping "Start"
              const perms = await checkPermissions();
              if (!perms.foreground || !perms.background) {
                const granted = await requestPermissions();
                if (!granted) {
                  Alert.alert(
                    'Location Permission Required',
                    'IYT Compass needs "Always Allow" location access to track your transport in the background. Please enable it in Settings.',
                    [{ text: 'OK' }],
                  );
                  setGpsStatus('error');
                  return;
                }
              }

              // Update trip status to in_progress
              const updated = await updateTrip(tripId, {
                status: 'in_progress',
              });
              setTrip(updated);

              // Start GPS tracking
              await startTracking(tripId);
              setGpsStatus('tracking');

              // Try flushing any old buffered locations
              await flushBuffer();
            } catch (err: any) {
              Alert.alert(
                'Error',
                err?.response?.data?.detail ?? 'Failed to start transport',
              );
            } finally {
              setActionLoading(false);
            }
          },
        },
      ],
    );
  }, [trip, tripId, actionLoading]);

  const handleEndTransport = useCallback(async () => {
    if (!trip) return;

    Alert.alert(
      'End Transport',
      `End tracking for ${trip.client_name}?\n\nGPS tracking will stop.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'End Transport',
          style: 'destructive',
          onPress: async () => {
            setActionLoading(true);
            try {
              // Stop GPS tracking first
              await stopTracking();
              setGpsStatus('inactive');

              // Flush any remaining buffered locations
              await flushBuffer();

              // Update trip status to completed
              const updated = await updateTrip(tripId, {
                status: 'completed',
              });
              setTrip(updated);
            } catch (err: any) {
              Alert.alert(
                'Error',
                err?.response?.data?.detail ?? 'Failed to end transport',
              );
            } finally {
              setActionLoading(false);
            }
          },
        },
      ],
    );
  }, [trip, tripId]);

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !trip) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>{error ?? 'Trip not found'}</Text>
        <TouchableOpacity style={[styles.retryButton, { backgroundColor: colors.primary }]} onPress={fetchTrip}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const statusColor = TRIP_STATUS_COLORS[trip.status] ?? colors.textSecondary;
  const gpsConfig = GPS_STATUS_CONFIG[gpsStatus];
  const canStart =
    (trip.status === 'scheduled' || trip.status === 'in_progress') &&
    gpsStatus === 'inactive';
  const canEnd =
    trip.status === 'in_progress' && gpsStatus !== 'inactive';
  const isCompleted =
    trip.status === 'completed' || trip.status === 'cancelled';

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
    >
      {/* GPS Status Indicator */}
      <View style={[styles.gpsBar, { backgroundColor: gpsConfig.bg }]}>
        <View
          style={[
            styles.gpsDot,
            {
              backgroundColor: gpsConfig.color,
            },
          ]}
        />
        <Text style={[styles.gpsLabel, { color: gpsConfig.color }]}>
          {gpsConfig.label}
        </Text>
        {bufferCount > 0 && (
          <Text style={[styles.bufferCount, { color: gpsConfig.color }]}>
            ({bufferCount} queued)
          </Text>
        )}
      </View>

      {/* Trip Info Card */}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.cardHeader}>
          <Text style={[styles.clientName, { color: colors.text }]}>{trip.client_name}</Text>
          <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
            <Text style={styles.statusBadgeText}>
              {STATUS_LABELS[trip.status]}
            </Text>
          </View>
        </View>

        <View style={styles.routeSection}>
          <View style={styles.routeRow}>
            <View style={[styles.routeDot, { backgroundColor: colors.success }]} />
            <View style={styles.routeInfo}>
              <Text style={[styles.routeLabel, { color: colors.textSecondary }]}>Pickup</Text>
              <Text style={[styles.routeAddress, { color: colors.text }]}>{trip.pickup_location}</Text>
            </View>
          </View>
          <View style={[styles.routeLine, { backgroundColor: colors.border }]} />
          <View style={styles.routeRow}>
            <View style={[styles.routeDot, { backgroundColor: colors.error }]} />
            <View style={styles.routeInfo}>
              <Text style={[styles.routeLabel, { color: colors.textSecondary }]}>Drop-off</Text>
              <Text style={[styles.routeAddress, { color: colors.text }]}>{trip.dropoff_location}</Text>
            </View>
          </View>
        </View>

        <View style={[styles.detailsGrid, { borderTopColor: colors.border }]}>
          <View style={styles.detailItem}>
            <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Scheduled</Text>
            <Text style={[styles.detailValue, { color: colors.text }]}>
              {format(new Date(trip.scheduled_start), 'MMM d, yyyy h:mm a')}
            </Text>
          </View>
          {trip.scheduled_end && (
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Est. End</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>
                {format(new Date(trip.scheduled_end), 'MMM d, yyyy h:mm a')}
              </Text>
            </View>
          )}
          {trip.actual_start && (
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Started</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>
                {format(new Date(trip.actual_start), 'MMM d, h:mm a')}
              </Text>
            </View>
          )}
          {trip.actual_end && (
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Ended</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>
                {format(new Date(trip.actual_end), 'MMM d, h:mm a')}
              </Text>
            </View>
          )}
          <View style={styles.detailItem}>
            <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Mode</Text>
            <Text style={[styles.detailValue, { color: colors.text }]}>
              {trip.transport_mode === 'flight' ? '✈️ Flight' : '🚗 Driving'}
            </Text>
          </View>
          {trip.transport_mode === 'flight' && trip.flight_number && (
            <View style={styles.detailItem}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Flight</Text>
              <Text style={[styles.detailValue, { color: colors.text }]}>
                {trip.airline ? `${trip.airline} ` : ''}
                {trip.flight_number}
              </Text>
            </View>
          )}
        </View>

        {trip.additional_info && (
          <View style={[styles.notesSection, { borderTopColor: colors.border }]}>
            <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Notes</Text>
            <Text style={[styles.notesText, { color: colors.text }]}>{trip.additional_info}</Text>
          </View>
        )}
      </View>

      {/* Flight info card (flight trips only) */}
      {trip.transport_mode === 'flight' && trip.flight_number && (
        <View style={styles.flightCardWrapper}>
          <FlightInfoCard tripId={tripId} trackingMode="gps" />
        </View>
      )}

      {/* Get Directions button (ground trips only) */}
      {trip.transport_mode === 'ground' && (
        <TouchableOpacity
          style={[styles.directionsButton, { backgroundColor: colors.primary }]}
          onPress={() => {
            const destination = encodeURIComponent(trip.dropoff_location);
            const origin = encodeURIComponent(trip.pickup_location);
            const url = Platform.select({
              ios: `maps://app?saddr=${origin}&daddr=${destination}&dirflg=d`,
              default: `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=driving`,
            });
            Linking.openURL(url);
          }}
          activeOpacity={0.7}
        >
          <Text style={styles.directionsButtonText}>🗺️  Get Directions</Text>
        </TouchableOpacity>
      )}

      {/* Chat & Documents Buttons */}
      <View style={styles.secondaryActions}>
        <TouchableOpacity
          style={[styles.secondaryButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() =>
            router.push({
              pathname: '/(app)/trips/chat',
              params: { tripId: String(tripId) },
            })
          }
          activeOpacity={0.7}
        >
          <Text style={styles.secondaryButtonIcon}>💬</Text>
          <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Chat</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() =>
            router.push({
              pathname: '/(app)/trips/documents',
              params: { tripId: String(tripId) },
            })
          }
          activeOpacity={0.7}
        >
          <Text style={styles.secondaryButtonIcon}>📄</Text>
          <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Documents</Text>
        </TouchableOpacity>
      </View>

      {/* Milestones, Expenses & Parent Form Buttons */}
      <View style={styles.secondaryActions}>
        <TouchableOpacity
          style={[styles.secondaryButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() =>
            router.push({
              pathname: '/(app)/trips/milestones',
              params: { tripId: String(tripId) },
            })
          }
          activeOpacity={0.7}
        >
          <Text style={styles.secondaryButtonIcon}>✅</Text>
          <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Milestones</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() =>
            router.push({
              pathname: '/(app)/trips/expenses',
              params: { tripId: String(tripId) },
            })
          }
          activeOpacity={0.7}
        >
          <Text style={styles.secondaryButtonIcon}>💰</Text>
          <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Expenses</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.secondaryButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() =>
            router.push({
              pathname: '/(app)/trips/parent-form',
              params: { tripId: String(tripId) },
            })
          }
          activeOpacity={0.7}
        >
          <Text style={styles.secondaryButtonIcon}>📋</Text>
          <Text style={[styles.secondaryButtonText, { color: colors.text }]}>Parent Form</Text>
        </TouchableOpacity>
      </View>

      {/* Action Buttons */}
      {!isCompleted && (
        <View style={styles.actionSection}>
          {canStart && (
            <TouchableOpacity
              style={[styles.actionButton, styles.startButton, { backgroundColor: colors.success }]}
              onPress={handleStartTransport}
              disabled={actionLoading}
              activeOpacity={0.8}
            >
              {actionLoading ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <>
                  <Text style={styles.actionButtonIcon}>▶</Text>
                  <Text style={styles.actionButtonText}>START TRANSPORT</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {canEnd && (
            <TouchableOpacity
              style={[styles.actionButton, styles.endButton, { backgroundColor: colors.error }]}
              onPress={handleEndTransport}
              disabled={actionLoading}
              activeOpacity={0.8}
            >
              {actionLoading ? (
                <ActivityIndicator color="#ffffff" size="small" />
              ) : (
                <>
                  <Text style={styles.actionButtonIcon}>■</Text>
                  <Text style={styles.actionButtonText}>END TRANSPORT</Text>
                </>
              )}
            </TouchableOpacity>
          )}

          {gpsStatus === 'tracking' && (
            <Text style={[styles.trackingHint, { color: colors.textSecondary }]}>
              GPS tracking is active. You can safely minimize the app or lock
              your phone — tracking will continue in the background.
            </Text>
          )}

          {gpsStatus === 'buffering' && (
            <Text style={[styles.bufferingHint, { color: colors.warningBgText }]}>
              You appear to be offline. Locations are being saved locally and
              will be uploaded when you reconnect.
            </Text>
          )}
        </View>
      )}

      {isCompleted && (
        <View style={[styles.completedBanner, { backgroundColor: colors.surfaceSecondary }]}>
          <Text style={[styles.completedText, { color: colors.textSecondary }]}>
            This transport has been {trip.status === 'completed' ? 'completed' : 'cancelled'}.
          </Text>
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  errorText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },

  // GPS Status Bar
  gpsBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 10,
    marginBottom: 16,
  },
  gpsDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 8,
  },
  gpsLabel: {
    fontSize: 14,
    fontWeight: '600',
  },
  bufferCount: {
    fontSize: 13,
    marginLeft: 6,
  },

  // Trip Info Card
  card: {
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    marginBottom: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  clientName: {
    fontSize: 22,
    fontWeight: '700',
    flex: 1,
    marginRight: 8,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 5,
    borderRadius: 14,
  },
  statusBadgeText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },

  // Route
  routeSection: {
    marginBottom: 16,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  routeDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    marginTop: 4,
    marginRight: 12,
  },
  routeInfo: {
    flex: 1,
  },
  routeLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 2,
  },
  routeAddress: {
    fontSize: 15,
    lineHeight: 20,
  },
  routeLine: {
    width: 2,
    height: 16,
    marginLeft: 5,
    marginVertical: 2,
  },

  // Details
  detailsGrid: {
    borderTopWidth: 1,
    paddingTop: 12,
  },
  detailItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  detailLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  detailValue: {
    fontSize: 14,
    fontWeight: '500',
  },

  // Notes
  notesSection: {
    borderTopWidth: 1,
    paddingTop: 12,
    marginTop: 4,
  },
  notesText: {
    fontSize: 14,
    lineHeight: 20,
    marginTop: 4,
  },

  // Flight info card
  flightCardWrapper: {
    marginBottom: 16,
  },
  directionsButton: {
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
    marginBottom: 16,
  },
  directionsButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '600',
  },

  // Secondary action buttons (Chat, Documents)
  secondaryActions: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 16,
  },
  secondaryButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 12,
    paddingVertical: 14,
    borderWidth: 1,
  },
  secondaryButtonIcon: {
    fontSize: 18,
    marginRight: 8,
  },
  secondaryButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },

  // Action Buttons
  actionSection: {
    marginBottom: 16,
  },
  actionButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 18,
    borderRadius: 14,
    marginBottom: 12,
  },
  startButton: {
    // backgroundColor applied inline
  },
  endButton: {
    // backgroundColor applied inline
  },
  actionButtonIcon: {
    color: '#ffffff',
    fontSize: 20,
    marginRight: 10,
  },
  actionButtonText: {
    color: '#ffffff',
    fontSize: 18,
    fontWeight: '700',
    letterSpacing: 1,
  },
  trackingHint: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  bufferingHint: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
    paddingHorizontal: 8,
  },

  // Completed
  completedBanner: {
    borderRadius: 10,
    padding: 16,
    alignItems: 'center',
  },
  completedText: {
    fontSize: 15,
    fontWeight: '500',
  },
});
