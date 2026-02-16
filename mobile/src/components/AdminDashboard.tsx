import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  RefreshControl,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { format } from 'date-fns';
import { Paths, File as FSFile } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { getTrips, deleteTrip } from '../api/trips';
import { getMilestones } from '../api/milestones';
import { getExpenses } from '../api/expenses';
import { useTheme, TRIP_STATUS_COLORS } from '../context/ThemeContext';
import { generateTripsCSV, TripExportData } from '../lib/csv-export';
import type { Trip, TripStatus } from '../types';

interface AdminDashboardProps {
  onViewTrip: (tripId: number) => void;
  onEditTrip: (tripId: number) => void;
  onCreateTrip: () => void;
}

type StatusFilter = TripStatus | 'all';

const STATUS_LABELS: Record<TripStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

const FILTER_OPTIONS: { label: string; value: StatusFilter }[] = [
  { label: 'All', value: 'all' },
  { label: 'Scheduled', value: 'scheduled' },
  { label: 'In Progress', value: 'in_progress' },
  { label: 'Completed', value: 'completed' },
  { label: 'Cancelled', value: 'cancelled' },
];

export default function AdminDashboard({
  onViewTrip,
  onEditTrip,
  onCreateTrip,
}: AdminDashboardProps) {
  const { colors } = useTheme();
  const [trips, setTrips] = useState<Trip[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<StatusFilter>('all');
  const [exporting, setExporting] = useState(false);

  const fetchTrips = useCallback(async () => {
    try {
      setError(null);
      const data = await getTrips();
      setTrips(data);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load trips');
    }
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      await fetchTrips();
      setLoading(false);
    })();
  }, [fetchTrips]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchTrips();
    setRefreshing(false);
  }, [fetchTrips]);

  const handleDelete = useCallback(
    (trip: Trip) => {
      Alert.alert(
        'Delete Trip',
        `Are you sure you want to delete the trip for "${trip.client_name}"? This action cannot be undone.`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                await deleteTrip(trip.id);
                setTrips((prev) => prev.filter((t) => t.id !== trip.id));
              } catch (err: any) {
                Alert.alert(
                  'Error',
                  err?.response?.data?.detail ?? 'Failed to delete trip',
                );
              }
            },
          },
        ],
      );
    },
    [],
  );

  const handleExport = useCallback(async () => {
    if (trips.length === 0) {
      Alert.alert('No Data', 'There are no trips to export.');
      return;
    }

    setExporting(true);
    try {
      // Fetch milestones and expenses in batches to avoid overwhelming the backend
      const BATCH_SIZE = 5;
      const tripsData: TripExportData[] = [];
      for (let i = 0; i < trips.length; i += BATCH_SIZE) {
        const batch = trips.slice(i, i + BATCH_SIZE);
        const batchResults = await Promise.all(
          batch.map(async (trip) => {
            const [milestones, expenses] = await Promise.all([
              getMilestones(trip.id).catch(() => []),
              getExpenses(trip.id).catch(() => []),
            ]);
            return { trip, milestones, expenses };
          }),
        );
        tripsData.push(...batchResults);
      }

      const csv = generateTripsCSV(tripsData);
      const csvFile = new FSFile(Paths.cache, 'iyt_trips_export.csv');
      csvFile.create({ overwrite: true });
      csvFile.write(csv);

      const canShare = await Sharing.isAvailableAsync();
      if (canShare) {
        await Sharing.shareAsync(csvFile.uri, {
          mimeType: 'text/csv',
          UTI: 'public.comma-separated-values-text',
          dialogTitle: 'Export Trips CSV',
        });
      } else {
        Alert.alert('Export Ready', 'Sharing is not available on this device.');
      }
    } catch (err: any) {
      Alert.alert('Export Failed', err?.message ?? 'Failed to export trips.');
    } finally {
      setExporting(false);
    }
  }, [trips]);

  const filteredTrips =
    filter === 'all' ? trips : trips.filter((t) => t.status === filter);

  // Status summary counts
  const statusCounts = trips.reduce(
    (acc, t) => {
      acc[t.status] = (acc[t.status] ?? 0) + 1;
      return acc;
    },
    {} as Record<string, number>,
  );

  const renderTrip = ({ item }: { item: Trip }) => {
    const statusColor = TRIP_STATUS_COLORS[item.status] ?? colors.textSecondary;

    return (
      <View style={[styles.tripCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <TouchableOpacity
          style={styles.tripCardContent}
          onPress={() => onViewTrip(item.id)}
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

          <View style={styles.routeInfo}>
            <Text style={[styles.routeText, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.pickup_location}
            </Text>
            <Text style={[styles.routeArrow, { color: colors.textSecondary }]}> → </Text>
            <Text style={[styles.routeText, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.dropoff_location}
            </Text>
          </View>

          <View style={styles.tripMeta}>
            <Text style={[styles.metaText, { color: colors.textSecondary }]}>
              {format(new Date(item.scheduled_start), 'MMM d, yyyy h:mm a')}
            </Text>
            {item.agent_name && (
              <Text style={[styles.metaText, { color: colors.textSecondary }]}>Agent: {item.agent_name}</Text>
            )}
            {item.flight_number && (
              <Text style={[styles.flightMeta, { color: colors.accent }]}>
                {item.airline ? `${item.airline} ` : ''}
                {item.flight_number}
              </Text>
            )}
          </View>
        </TouchableOpacity>

        <View style={[styles.tripActions, { borderTopColor: colors.border }]}>
          <TouchableOpacity
            style={[styles.actionBtn, { borderRightColor: colors.border }]}
            onPress={() => onViewTrip(item.id)}
          >
            <Text style={[styles.actionBtnText, { color: colors.primary }]}>View</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, { borderRightColor: colors.border }]}
            onPress={() => onEditTrip(item.id)}
          >
            <Text style={[styles.actionBtnText, { color: colors.primary }]}>Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.actionBtn, styles.deleteBtn]}
            onPress={() => handleDelete(item)}
          >
            <Text style={[styles.actionBtnText, { color: colors.error }]}>
              Delete
            </Text>
          </TouchableOpacity>
        </View>
      </View>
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
      {/* Summary Cards */}
      <View style={styles.summaryRow}>
        <View style={[styles.summaryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <Text style={[styles.summaryCount, { color: colors.text }]}>{trips.length}</Text>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Total</Text>
        </View>
        <View
          style={[
            styles.summaryCard,
            { backgroundColor: colors.surface, borderColor: colors.border, borderLeftColor: TRIP_STATUS_COLORS.in_progress, borderLeftWidth: 3 },
          ]}
        >
          <Text style={[styles.summaryCount, { color: colors.text }]}>
            {statusCounts['in_progress'] ?? 0}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Active</Text>
        </View>
        <View
          style={[
            styles.summaryCard,
            { backgroundColor: colors.surface, borderColor: colors.border, borderLeftColor: TRIP_STATUS_COLORS.scheduled, borderLeftWidth: 3 },
          ]}
        >
          <Text style={[styles.summaryCount, { color: colors.text }]}>
            {statusCounts['scheduled'] ?? 0}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Scheduled</Text>
        </View>
        <View
          style={[
            styles.summaryCard,
            { backgroundColor: colors.surface, borderColor: colors.border, borderLeftColor: TRIP_STATUS_COLORS.completed, borderLeftWidth: 3 },
          ]}
        >
          <Text style={[styles.summaryCount, { color: colors.text }]}>
            {statusCounts['completed'] ?? 0}
          </Text>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Done</Text>
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actionRow}>
        <TouchableOpacity
          style={[styles.createButton, { backgroundColor: colors.primary }]}
          onPress={onCreateTrip}
        >
          <Text style={styles.createButtonText}>+ Create New Trip</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.exportButton,
            { backgroundColor: colors.surface, borderColor: colors.border },
            exporting && styles.exportDisabled,
          ]}
          onPress={handleExport}
          disabled={exporting}
        >
          {exporting ? (
            <ActivityIndicator size="small" color={colors.primary} />
          ) : (
            <Text style={[styles.exportButtonText, { color: colors.primary }]}>
              Export CSV
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {/* Status Filters */}
      <View style={styles.filterRow}>
        {FILTER_OPTIONS.map((opt) => (
          <TouchableOpacity
            key={opt.value}
            style={[
              styles.filterChip,
              { backgroundColor: colors.surface, borderColor: colors.border },
              filter === opt.value && [styles.filterChipActive, { backgroundColor: colors.primary, borderColor: colors.primary }],
            ]}
            onPress={() => setFilter(opt.value)}
          >
            <Text
              style={[
                styles.filterChipText,
                { color: colors.text },
                filter === opt.value && styles.filterChipTextActive,
              ]}
            >
              {opt.label}
              {opt.value !== 'all'
                ? ` (${statusCounts[opt.value] ?? 0})`
                : ` (${trips.length})`}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {error && (
        <View style={styles.errorBanner}>
          <Text style={styles.errorText}>{error}</Text>
          <TouchableOpacity onPress={fetchTrips}>
            <Text style={[styles.retryText, { color: colors.error }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={filteredTrips}
        renderItem={renderTrip}
        keyExtractor={(item) => item.id.toString()}
        contentContainerStyle={
          filteredTrips.length === 0
            ? styles.emptyContainer
            : styles.listContent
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
            <Text style={[styles.emptyTitle, { color: colors.text }]}>
              {filter === 'all'
                ? 'No trips yet'
                : `No ${STATUS_LABELS[filter as TripStatus]?.toLowerCase() ?? ''} trips`}
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              {filter === 'all'
                ? 'Create a new trip to get started.'
                : 'Try a different filter.'}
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

  // Summary
  summaryRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingTop: 16,
    gap: 8,
  },
  summaryCard: {
    flex: 1,
    borderRadius: 10,
    padding: 12,
    alignItems: 'center',
    borderWidth: 1,
  },
  summaryCount: {
    fontSize: 22,
    fontWeight: '700',
  },
  summaryLabel: {
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginTop: 2,
  },

  // Action buttons
  actionRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    marginTop: 16,
    gap: 10,
  },
  createButton: {
    flex: 1,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: 'center',
  },
  createButtonText: {
    color: '#ffffff',
    fontSize: 16,
    fontWeight: '700',
  },
  exportButton: {
    borderRadius: 12,
    paddingVertical: 14,
    paddingHorizontal: 20,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    minWidth: 100,
  },
  exportDisabled: {
    opacity: 0.6,
  },
  exportButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },

  // Filters
  filterRow: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 6,
    flexWrap: 'wrap',
  },
  filterChip: {
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  filterChipActive: {
  },
  filterChipText: {
    fontSize: 13,
    fontWeight: '500',
  },
  filterChipTextActive: {
    color: '#ffffff',
    fontWeight: '600',
  },

  // Trip list
  listContent: {
    padding: 16,
    paddingTop: 4,
  },
  tripCard: {
    borderRadius: 12,
    marginBottom: 12,
    borderWidth: 1,
    overflow: 'hidden',
  },
  tripCardContent: {
    padding: 14,
  },
  tripHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  clientName: {
    fontSize: 17,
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
  routeInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  routeText: {
    fontSize: 13,
    flex: 1,
  },
  routeArrow: {
    fontSize: 13,
    marginHorizontal: 4,
  },
  tripMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  metaText: {
    fontSize: 12,
  },
  flightMeta: {
    fontSize: 12,
    fontWeight: '500',
  },
  tripActions: {
    flexDirection: 'row',
    borderTopWidth: 1,
  },
  actionBtn: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRightWidth: 1,
  },
  actionBtnText: {
    fontSize: 14,
    fontWeight: '600',
  },
  deleteBtn: {
    borderRightWidth: 0,
  },

  // Error
  errorBanner: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#FEE2E2',
    paddingHorizontal: 16,
    paddingVertical: 10,
    marginHorizontal: 16,
    borderRadius: 8,
    marginBottom: 4,
  },
  errorText: {
    color: '#991B1B',
    fontSize: 14,
    flex: 1,
  },
  retryText: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 12,
  },

  // Empty
  emptyContainer: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    padding: 32,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  emptySubtext: {
    fontSize: 14,
    textAlign: 'center',
  },
});
