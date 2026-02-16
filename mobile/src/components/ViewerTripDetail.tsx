/**
 * ViewerTripDetail — Trip detail screen for Parent, Clinician, and Admin roles.
 *
 * Shows:
 * - Full live tracking map (TripMap)
 * - Collapsible trip details panel
 * - Chat button (navigates to future chat screen)
 * - Documents button (navigates to future documents screen)
 * - Status bar with trip phase and agent name
 */
import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  RefreshControl,
} from 'react-native';
import { format } from 'date-fns';
import { useSocket } from '../context/SocketContext';
import {
  WS_EVENTS,
  TripStatusPayload,
  subscribeTripRoom,
  unsubscribeTripRoom,
} from '../services/socketService';
import { getTrip } from '../api/trips';
import { getUnreadCount } from '../api/messages';
import TripMap from './TripMap';
import FlightInfoCard from './FlightInfoCard';
import { useTheme, TRIP_STATUS_COLORS } from '../context/ThemeContext';
import type { Trip, TripStatus, TrackingMode } from '../types';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');
const MAP_HEIGHT = SCREEN_HEIGHT * 0.45;

const STATUS_LABELS: Record<TripStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

interface ViewerTripDetailProps {
  tripId: number;
  onChatPress?: (tripId: number) => void;
  onDocumentsPress?: (tripId: number) => void;
  onMilestonesPress?: (tripId: number) => void;
  onExpensesPress?: (tripId: number) => void;
  onParentFormPress?: (tripId: number) => void;
}

export default function ViewerTripDetail({
  tripId,
  onChatPress,
  onDocumentsPress,
  onMilestonesPress,
  onExpensesPress,
  onParentFormPress,
}: ViewerTripDetailProps) {
  const { colors } = useTheme();
  const { socket, status: socketStatus } = useSocket();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unreadCount, setUnreadCount] = useState(0);
  const [detailsExpanded, setDetailsExpanded] = useState(false);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('gps');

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

  const fetchUnread = useCallback(async () => {
    try {
      const result = await getUnreadCount(tripId);
      setUnreadCount(result.count);
    } catch {
      // ignore
    }
  }, [tripId]);

  useEffect(() => {
    fetchTrip();
    fetchUnread();
  }, [fetchTrip, fetchUnread]);

  // Listen for trip status changes via WebSocket
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleStatusChange = (data: TripStatusPayload) => {
      if (data.trip_id !== tripId) return;
      setTrip((prev) =>
        prev ? { ...prev, status: data.status as TripStatus } : prev,
      );
    };

    socket.on(WS_EVENTS.TRIP_STATUS_CHANGED, handleStatusChange);
    return () => {
      socket.off(WS_EVENTS.TRIP_STATUS_CHANGED, handleStatusChange);
    };
  }, [socket, socketStatus, tripId]);

  // Listen for new messages to update badge
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleNewMessage = (data: any) => {
      if (data.trip_id === tripId) {
        setUnreadCount((prev) => prev + 1);
      }
    };

    socket.on(WS_EVENTS.NEW_MESSAGE, handleNewMessage);
    return () => {
      socket.off(WS_EVENTS.NEW_MESSAGE, handleNewMessage);
    };
  }, [socket, socketStatus, tripId]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([fetchTrip(), fetchUnread()]);
    setRefreshing(false);
  }, [fetchTrip, fetchUnread]);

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

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.primary}
        />
      }
    >
      {/* Status bar */}
      <View style={[styles.tripStatusBar, { backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
        <View style={[styles.statusBadge, { backgroundColor: statusColor }]}>
          <Text style={styles.statusBadgeText}>
            {STATUS_LABELS[trip.status]}
          </Text>
        </View>
        <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
          {trip.client_name}
        </Text>
        {trip.agent_name && (
          <Text style={[styles.agentLabel, { color: colors.textSecondary }]}>Agent: {trip.agent_name}</Text>
        )}
      </View>

      {/* Live map */}
      <TripMap
        trip={trip}
        height={MAP_HEIGHT}
        onTrackingModeChange={setTrackingMode}
      />

      {/* Flight info card (shown when trip has a flight number) */}
      {trip.flight_number && (
        <View style={styles.flightCardWrapper}>
          <FlightInfoCard tripId={tripId} trackingMode={trackingMode} />
        </View>
      )}

      {/* Action buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.actionButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => onChatPress?.(tripId)}
        >
          <Text style={styles.actionIcon}>💬</Text>
          <Text style={[styles.actionLabel, { color: colors.text }]}>Chat</Text>
          {unreadCount > 0 && (
            <View style={[styles.badge, { backgroundColor: colors.error }]}>
              <Text style={styles.badgeText}>
                {unreadCount > 99 ? '99+' : unreadCount}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => onDocumentsPress?.(tripId)}
        >
          <Text style={styles.actionIcon}>📄</Text>
          <Text style={[styles.actionLabel, { color: colors.text }]}>Documents</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => setDetailsExpanded((prev) => !prev)}
        >
          <Text style={styles.actionIcon}>
            {detailsExpanded ? '▲' : '▼'}
          </Text>
          <Text style={[styles.actionLabel, { color: colors.text }]}>Details</Text>
        </TouchableOpacity>
      </View>

      {/* Milestones, Expenses & Parent Form */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.actionButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => onMilestonesPress?.(tripId)}
        >
          <Text style={styles.actionIcon}>✅</Text>
          <Text style={[styles.actionLabel, { color: colors.text }]}>Milestones</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => onExpensesPress?.(tripId)}
        >
          <Text style={styles.actionIcon}>💰</Text>
          <Text style={[styles.actionLabel, { color: colors.text }]}>Expenses</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.actionButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => onParentFormPress?.(tripId)}
        >
          <Text style={styles.actionIcon}>📋</Text>
          <Text style={[styles.actionLabel, { color: colors.text }]}>Parent Form</Text>
        </TouchableOpacity>
      </View>

      {/* Collapsible trip details */}
      {detailsExpanded && (
        <View style={[styles.detailsCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.routeSection}>
            <View style={styles.routeRow}>
              <View
                style={[styles.routeDot, { backgroundColor: colors.success }]}
              />
              <View style={styles.routeInfo}>
                <Text style={[styles.routeLabel, { color: colors.textSecondary }]}>Pickup</Text>
                <Text style={[styles.routeAddress, { color: colors.text }]}>
                  {trip.pickup_location}
                </Text>
              </View>
            </View>
            <View style={[styles.routeLine, { backgroundColor: colors.border }]} />
            <View style={styles.routeRow}>
              <View
                style={[styles.routeDot, { backgroundColor: colors.error }]}
              />
              <View style={styles.routeInfo}>
                <Text style={[styles.routeLabel, { color: colors.textSecondary }]}>Drop-off</Text>
                <Text style={[styles.routeAddress, { color: colors.text }]}>
                  {trip.dropoff_location}
                </Text>
              </View>
            </View>
          </View>

          <View style={[styles.detailsGrid, { borderTopColor: colors.border }]}>
            <DetailRow
              label="Scheduled"
              value={format(
                new Date(trip.scheduled_start),
                'MMM d, yyyy h:mm a',
              )}
              colors={colors}
            />
            {trip.scheduled_end && (
              <DetailRow
                label="Est. End"
                value={format(
                  new Date(trip.scheduled_end),
                  'MMM d, yyyy h:mm a',
                )}
                colors={colors}
              />
            )}
            {trip.actual_start && (
              <DetailRow
                label="Started"
                value={format(new Date(trip.actual_start), 'MMM d, h:mm a')}
                colors={colors}
              />
            )}
            {trip.actual_end && (
              <DetailRow
                label="Ended"
                value={format(new Date(trip.actual_end), 'MMM d, h:mm a')}
                colors={colors}
              />
            )}
            {trip.agent_name && (
              <DetailRow label="Agent" value={trip.agent_name} colors={colors} />
            )}
            {trip.flight_number && (
              <DetailRow
                label="Flight"
                value={`${trip.airline ? trip.airline + ' ' : ''}${trip.flight_number}`}
                colors={colors}
              />
            )}
          </View>

          {trip.additional_info && (
            <View style={[styles.notesSection, { borderTopColor: colors.border }]}>
              <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>Notes</Text>
              <Text style={[styles.notesText, { color: colors.text }]}>{trip.additional_info}</Text>
            </View>
          )}
        </View>
      )}
    </ScrollView>
  );
}

function DetailRow({ label, value, colors }: { label: string; value: string; colors: any }) {
  return (
    <View style={styles.detailItem}>
      <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    paddingBottom: 32,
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

  // Status bar
  tripStatusBar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginRight: 10,
  },
  statusBadgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },
  clientName: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },
  agentLabel: {
    fontSize: 12,
    marginLeft: 8,
  },

  // Flight card
  flightCardWrapper: {
    paddingHorizontal: 16,
    paddingTop: 12,
  },

  // Action row
  actionRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
  },
  actionButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    borderWidth: 1,
    position: 'relative',
  },
  actionIcon: {
    fontSize: 20,
    marginBottom: 4,
  },
  actionLabel: {
    fontSize: 12,
    fontWeight: '500',
  },
  badge: {
    position: 'absolute',
    top: 4,
    right: 8,
    borderRadius: 10,
    minWidth: 20,
    height: 20,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '700',
  },

  // Details card
  detailsCard: {
    marginHorizontal: 16,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
  },
  routeSection: {
    marginBottom: 12,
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
});
