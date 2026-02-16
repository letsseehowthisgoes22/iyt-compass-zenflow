/**
 * FlightInfoCard — displays flight tracking information for a trip.
 *
 * Shows flight number, airline, status, departure/arrival airports and gates,
 * departure/arrival times, altitude, speed, and last-cached timestamp.
 *
 * Fetches data from GET /api/trips/{id}/flight and auto-refreshes every 60s.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
} from 'react-native';
import { getFlightStatus } from '../api/flight';
import { useTheme } from '../context/ThemeContext';
import type { FlightStatus, TrackingMode } from '../types';

const REFRESH_INTERVAL_MS = 60_000;

const FLIGHT_STATUS_COLORS: Record<string, { bg: string; text: string }> = {
  active: { bg: '#DCFCE7', text: '#166534' },
  'en-route': { bg: '#DCFCE7', text: '#166534' },
  scheduled: { bg: '#DBEAFE', text: '#1E40AF' },
  landed: { bg: '#F3F4F6', text: '#374151' },
  cancelled: { bg: '#FEE2E2', text: '#991B1B' },
  diverted: { bg: '#FEF3C7', text: '#92400E' },
  unknown: { bg: '#F3F4F6', text: '#6B7280' },
  not_found: { bg: '#F3F4F6', text: '#6B7280' },
};

interface FlightInfoCardProps {
  tripId: number;
  trackingMode: TrackingMode;
}

export default function FlightInfoCard({
  tripId,
  trackingMode,
}: FlightInfoCardProps) {
  const { colors } = useTheme();
  const [flight, setFlight] = useState<FlightStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const refreshRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchFlight = useCallback(async () => {
    try {
      setError(null);
      const data = await getFlightStatus(tripId);
      setFlight(data);
    } catch (err: any) {
      if (err?.response?.status === 404) {
        setError('No flight info available');
      } else {
        setError('Failed to load flight info');
      }
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    fetchFlight();
    refreshRef.current = setInterval(fetchFlight, REFRESH_INTERVAL_MS);
    return () => {
      if (refreshRef.current) clearInterval(refreshRef.current);
    };
  }, [fetchFlight]);

  if (loading) {
    return (
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  }

  if (error || !flight) {
    return (
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.errorText, { color: colors.textSecondary }]}>{error ?? 'No flight data'}</Text>
        <TouchableOpacity onPress={fetchFlight}>
          <Text style={[styles.retryText, { color: colors.accent }]}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const statusKey = flight.status ?? 'unknown';
  const statusColors =
    FLIGHT_STATUS_COLORS[statusKey] ?? FLIGHT_STATUS_COLORS.unknown;

  const isActive = trackingMode === 'flight';

  return (
    <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }, isActive && styles.cardActive]}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.headerLeft}>
          <Text style={styles.flightIcon}>
            {isActive ? '\u2708' : '\u2708'}
          </Text>
          <View>
            <Text style={[styles.flightNumber, { color: colors.text }]}>
              {flight.airline ? `${flight.airline} ` : ''}
              {flight.flight_number ?? ''}
            </Text>
            {isActive && (
              <Text style={styles.activeLabel}>Flight Tracking Active</Text>
            )}
          </View>
        </View>
        <View
          style={[
            styles.statusBadge,
            { backgroundColor: statusColors.bg },
          ]}
        >
          <Text
            style={[styles.statusBadgeText, { color: statusColors.text }]}
          >
            {statusKey.charAt(0).toUpperCase() + statusKey.slice(1).replace('-', ' ')}
          </Text>
        </View>
      </View>

      {/* Route */}
      <View style={styles.route}>
        <View style={styles.airport}>
          <Text style={[styles.airportCode, { color: colors.text }]}>
            {flight.departure_airport ?? 'DEP'}
          </Text>
          {flight.departure_gate && (
            <Text style={[styles.gateText, { color: colors.textSecondary }]}>Gate {flight.departure_gate}</Text>
          )}
          {flight.departure_time && (
            <Text style={[styles.timeText, { color: colors.text }]}>
              {formatFlightTime(flight.departure_time)}
            </Text>
          )}
        </View>

        <View style={styles.routeArrow}>
          <View style={[styles.routeLine, { backgroundColor: colors.border }]} />
          <Text style={[styles.arrowText, { color: colors.textSecondary }]}>{'\u2192'}</Text>
          <View style={[styles.routeLine, { backgroundColor: colors.border }]} />
        </View>

        <View style={[styles.airport, styles.airportRight]}>
          <Text style={[styles.airportCode, { color: colors.text }]}>
            {flight.arrival_airport ?? 'ARR'}
          </Text>
          {flight.arrival_gate && (
            <Text style={[styles.gateText, { color: colors.textSecondary }]}>Gate {flight.arrival_gate}</Text>
          )}
          {flight.arrival_time && (
            <Text style={[styles.timeText, { color: colors.text }]}>
              {formatFlightTime(flight.arrival_time)}
            </Text>
          )}
        </View>
      </View>

      {/* Live data (altitude & speed) */}
      {(flight.altitude != null || flight.speed != null) && (
        <View style={[styles.liveData, { borderTopColor: colors.border }]}>
          {flight.altitude != null && (
            <View style={styles.liveItem}>
              <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>Altitude</Text>
              <Text style={[styles.liveValue, { color: colors.text }]}>
                {Math.round(flight.altitude).toLocaleString()} ft
              </Text>
            </View>
          )}
          {flight.speed != null && (
            <View style={styles.liveItem}>
              <Text style={[styles.liveLabel, { color: colors.textSecondary }]}>Speed</Text>
              <Text style={[styles.liveValue, { color: colors.text }]}>
                {Math.round(flight.speed)} km/h
              </Text>
            </View>
          )}
        </View>
      )}

      {/* Cache info */}
      {flight.cached_at && (
        <Text style={[styles.cachedText, { color: colors.textSecondary }]}>
          Updated {formatCachedAt(flight.cached_at)}
        </Text>
      )}
    </View>
  );
}

function formatFlightTime(timeStr: string): string {
  try {
    const date = new Date(timeStr);
    if (isNaN(date.getTime())) return timeStr;
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return timeStr;
  }
}

function formatCachedAt(cachedAt: string): string {
  try {
    const date = new Date(cachedAt);
    if (isNaN(date.getTime())) return '';
    const secondsAgo = Math.floor((Date.now() - date.getTime()) / 1000);
    if (secondsAgo < 60) return `${secondsAgo}s ago`;
    if (secondsAgo < 3600) return `${Math.floor(secondsAgo / 60)}m ago`;
    return `${Math.floor(secondsAgo / 3600)}h ago`;
  } catch {
    return '';
  }
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    padding: 14,
    borderWidth: 1,
  },
  cardActive: {
    borderColor: '#3B82F6',
    borderWidth: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  flightIcon: {
    fontSize: 22,
  },
  flightNumber: {
    fontSize: 16,
    fontWeight: '700',
  },
  activeLabel: {
    fontSize: 11,
    color: '#3B82F6',
    fontWeight: '600',
    marginTop: 1,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  statusBadgeText: {
    fontSize: 12,
    fontWeight: '600',
  },
  route: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  airport: {
    flex: 1,
  },
  airportRight: {
    alignItems: 'flex-end',
  },
  airportCode: {
    fontSize: 18,
    fontWeight: '700',
  },
  gateText: {
    fontSize: 12,
    marginTop: 2,
  },
  timeText: {
    fontSize: 13,
    fontWeight: '500',
    marginTop: 2,
  },
  routeArrow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    flex: 1,
  },
  routeLine: {
    flex: 1,
    height: 1,
  },
  arrowText: {
    fontSize: 16,
    marginHorizontal: 4,
  },
  liveData: {
    flexDirection: 'row',
    gap: 16,
    paddingTop: 10,
    borderTopWidth: 1,
    marginBottom: 8,
  },
  liveItem: {
    flex: 1,
  },
  liveLabel: {
    fontSize: 11,
    fontWeight: '500',
    marginBottom: 2,
  },
  liveValue: {
    fontSize: 15,
    fontWeight: '600',
  },
  cachedText: {
    fontSize: 11,
    textAlign: 'right',
  },
  errorText: {
    fontSize: 13,
    textAlign: 'center',
  },
  retryText: {
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    fontWeight: '600',
  },
});
