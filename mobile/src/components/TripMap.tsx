/**
 * TripMap — live tracking map for a single trip.
 *
 * Features:
 * - Shows pickup (green) and dropoff (red) markers
 * - Shows agent's live position as an animated marker
 * - Draws breadcrumb trail (Polyline) from location history
 * - Auto-centers on agent position; user can pan freely
 * - Displays "Last updated X seconds ago"
 * - Subscribes to WebSocket `location_update` events
 * - Falls back to polling GET /api/trips/{id}/location/latest every 10s
 *   if WebSocket is disconnected
 * - Listens for `tracking_mode_changed` events and switches marker icon
 *   between car/dot (GPS) and airplane (flight)
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  Platform,
  DimensionValue,
} from 'react-native';
import MapView, {
  Marker,
  Polyline,
  Region,
  PROVIDER_GOOGLE,
} from 'react-native-maps';
import { useSocket } from '../context/SocketContext';
import {
  WS_EVENTS,
  LocationUpdatePayload,
  TrackingModePayload,
  subscribeTripRoom,
  unsubscribeTripRoom,
} from '../services/socketService';
import { getLatestLocation, getLocationHistory } from '../api/location';
import { useTheme } from '../context/ThemeContext';
import type { Trip, LocationResponse, TrackingMode } from '../types';

const POLL_INTERVAL_MS = 10_000;
const DEFAULT_DELTA = 0.05;

const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#38414e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
];

interface TripMapProps {
  trip: Trip;
  /** Height of the map container. Defaults to '100%'. */
  height?: DimensionValue;
  /** Called when the tracking mode changes (gps/flight). */
  onTrackingModeChange?: (mode: TrackingMode) => void;
}

export default function TripMap({
  trip,
  height = '100%',
  onTrackingModeChange,
}: TripMapProps) {
  const { colors, isDark } = useTheme();
  const { socket, status: socketStatus } = useSocket();
  const mapRef = useRef<MapView | null>(null);

  const [agentLocation, setAgentLocation] = useState<{
    latitude: number;
    longitude: number;
  } | null>(null);
  const [breadcrumbs, setBreadcrumbs] = useState<
    { latitude: number; longitude: number }[]
  >([]);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [secondsAgo, setSecondsAgo] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [followAgent, setFollowAgent] = useState(true);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('gps');

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ── Load initial data ──────────────────────────
  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const [latestRes, historyRes] = await Promise.all([
          getLatestLocation(trip.id).catch(() => null),
          getLocationHistory(trip.id, 500).catch(() => ({ locations: [] })),
        ]);

        if (cancelled) return;

        // History comes newest-first from the API; reverse to oldest-first for Polyline
        const trail = (historyRes.locations ?? [])
          .map((loc: LocationResponse) => ({
            latitude: loc.latitude,
            longitude: loc.longitude,
          }))
          .reverse();

        setBreadcrumbs(trail);

        if (
          latestRes &&
          'latitude' in latestRes &&
          latestRes.latitude != null
        ) {
          const loc = {
            latitude: latestRes.latitude,
            longitude: latestRes.longitude,
          };
          setAgentLocation(loc);
          setLastUpdated(new Date());
          if (latestRes.seconds_ago != null) {
            setSecondsAgo(latestRes.seconds_ago);
          }
          // Detect initial tracking mode from source
          if (latestRes.source === 'flight') {
            setTrackingMode('flight');
            onTrackingModeChange?.('flight');
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [trip.id]);

  // ── WebSocket subscription ─────────────────────
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    let subscribed = false;

    subscribeTripRoom(trip.id)
      .then(() => {
        subscribed = true;
      })
      .catch(() => {
        // Will fall back to polling
      });

    const handleLocationUpdate = (data: LocationUpdatePayload) => {
      if (data.trip_id !== trip.id) return;

      const newLoc = { latitude: data.latitude, longitude: data.longitude };
      setAgentLocation(newLoc);
      setLastUpdated(new Date());
      setSecondsAgo(0);

      // Detect tracking mode from source field
      if (data.source === 'flight' && trackingMode !== 'flight') {
        setTrackingMode('flight');
        onTrackingModeChange?.('flight');
      } else if (data.source === 'gps' && trackingMode !== 'gps') {
        setTrackingMode('gps');
        onTrackingModeChange?.('gps');
      }

      // Append to breadcrumbs
      setBreadcrumbs((prev) => [...prev, newLoc]);

      // Auto-center if following
      if (followAgent && mapRef.current) {
        mapRef.current.animateToRegion(
          {
            ...newLoc,
            latitudeDelta: DEFAULT_DELTA,
            longitudeDelta: DEFAULT_DELTA,
          },
          300,
        );
      }
    };

    const handleTrackingModeChanged = (data: TrackingModePayload) => {
      if (data.trip_id !== trip.id) return;
      setTrackingMode(data.mode);
      onTrackingModeChange?.(data.mode);
    };

    socket.on(WS_EVENTS.LOCATION_UPDATE, handleLocationUpdate);
    socket.on(WS_EVENTS.TRACKING_MODE_CHANGED, handleTrackingModeChanged);

    return () => {
      socket.off(WS_EVENTS.LOCATION_UPDATE, handleLocationUpdate);
      socket.off(WS_EVENTS.TRACKING_MODE_CHANGED, handleTrackingModeChanged);
      if (subscribed) {
        unsubscribeTripRoom(trip.id).catch(() => {});
      }
    };
  }, [socket, socketStatus, trip.id, followAgent, trackingMode]);

  // ── Polling fallback when WebSocket disconnected ─
  useEffect(() => {
    if (socketStatus === 'connected') {
      // WebSocket is live — no need to poll
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }

    async function poll() {
      try {
        const latest = await getLatestLocation(trip.id);
        if (latest && 'latitude' in latest && latest.latitude != null) {
          const newLoc = {
            latitude: latest.latitude,
            longitude: latest.longitude,
          };
          setAgentLocation(newLoc);
          setLastUpdated(new Date());
          if (latest.seconds_ago != null) setSecondsAgo(latest.seconds_ago);
          setBreadcrumbs((prev) => {
            const last = prev[prev.length - 1];
            if (
              last &&
              last.latitude === newLoc.latitude &&
              last.longitude === newLoc.longitude
            ) {
              return prev;
            }
            return [...prev, newLoc];
          });
        }
      } catch {
        // ignore polling errors
      }
    }

    pollRef.current = setInterval(poll, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [socketStatus, trip.id]);

  // ── "seconds ago" ticker ───────────────────────
  useEffect(() => {
    tickRef.current = setInterval(() => {
      if (lastUpdated) {
        setSecondsAgo(Math.floor((Date.now() - lastUpdated.getTime()) / 1000));
      }
    }, 1000);
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [lastUpdated]);

  // ── Compute initial region ─────────────────────
  const getInitialRegion = useCallback((): Region => {
    if (agentLocation) {
      return {
        ...agentLocation,
        latitudeDelta: DEFAULT_DELTA,
        longitudeDelta: DEFAULT_DELTA,
      };
    }
    if (trip.pickup_lat != null && trip.pickup_lng != null) {
      return {
        latitude: trip.pickup_lat,
        longitude: trip.pickup_lng,
        latitudeDelta: DEFAULT_DELTA,
        longitudeDelta: DEFAULT_DELTA,
      };
    }
    // Default center: continental US
    return {
      latitude: 39.8283,
      longitude: -98.5795,
      latitudeDelta: 30,
      longitudeDelta: 30,
    };
  }, [agentLocation, trip.pickup_lat, trip.pickup_lng]);

  const handleRecenter = () => {
    setFollowAgent(true);
    if (agentLocation && mapRef.current) {
      mapRef.current.animateToRegion(
        {
          ...agentLocation,
          latitudeDelta: DEFAULT_DELTA,
          longitudeDelta: DEFAULT_DELTA,
        },
        300,
      );
    }
  };

  const handleMapPan = () => {
    // User manually panned — stop auto-centering
    setFollowAgent(false);
  };

  const formatSecondsAgo = (secs: number): string => {
    if (secs < 60) return `${secs}s ago`;
    if (secs < 3600) return `${Math.floor(secs / 60)}m ago`;
    return `${Math.floor(secs / 3600)}h ago`;
  };

  if (loading) {
    return (
      <View style={[styles.container, { height, backgroundColor: colors.surface }]}>
        <View style={styles.loadingOverlay}>
          <ActivityIndicator size="large" color={colors.primary} />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading map...</Text>
        </View>
      </View>
    );
  }

  const isFlightMode = trackingMode === 'flight';

  return (
    <View style={[styles.container, { height }]}>
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={getInitialRegion()}
        onPanDrag={handleMapPan}
        showsUserLocation={false}
        showsCompass
        showsScale
        customMapStyle={isDark ? DARK_MAP_STYLE : undefined}
      >
        {/* Pickup marker */}
        {trip.pickup_lat != null && trip.pickup_lng != null && (
          <Marker
            coordinate={{
              latitude: trip.pickup_lat,
              longitude: trip.pickup_lng,
            }}
            title="Pickup"
            description={trip.pickup_location}
            pinColor="#22C55E"
          />
        )}

        {/* Dropoff marker */}
        {trip.dropoff_lat != null && trip.dropoff_lng != null && (
          <Marker
            coordinate={{
              latitude: trip.dropoff_lat,
              longitude: trip.dropoff_lng,
            }}
            title="Drop-off"
            description={trip.dropoff_location}
            pinColor="#EF4444"
          />
        )}

        {/* Breadcrumb trail */}
        {breadcrumbs.length > 1 && (
          <Polyline
            coordinates={breadcrumbs}
            strokeColor={isFlightMode ? '#3B82F6' : colors.accent}
            strokeWidth={isFlightMode ? 2 : 3}
            lineDashPattern={isFlightMode ? [8, 4] : undefined}
          />
        )}

        {/* Agent live position — switches between dot and airplane */}
        {agentLocation && (
          <Marker
            coordinate={agentLocation}
            title={isFlightMode ? 'In Flight' : 'Transport Agent'}
            anchor={{ x: 0.5, y: 0.5 }}
          >
            {isFlightMode ? (
              <View style={styles.flightMarker}>
                <Text style={styles.flightMarkerIcon}>{'\u2708'}</Text>
              </View>
            ) : (
              <View style={styles.agentMarker}>
                <View style={[styles.agentDot, { backgroundColor: colors.accent }]} />
              </View>
            )}
          </Marker>
        )}
      </MapView>

      {/* Status overlay */}
      <View style={[styles.statusBar, { backgroundColor: colors.overlay }]}>
        {/* Connection indicator */}
        <View style={styles.statusLeft}>
          <View
            style={[
              styles.connectionDot,
              {
                backgroundColor:
                  socketStatus === 'connected'
                    ? colors.success
                    : socketStatus === 'connecting'
                      ? colors.warning
                      : colors.error,
              },
            ]}
          />
          <Text style={[styles.statusText, { color: colors.text }]}>
            {socketStatus === 'connected'
              ? 'Live'
              : socketStatus === 'connecting'
                ? 'Connecting...'
                : 'Polling'}
          </Text>
          {isFlightMode && (
            <View style={styles.flightBadge}>
              <Text style={styles.flightBadgeText}>{'\u2708'} Flight</Text>
            </View>
          )}
        </View>

        {/* Last updated */}
        {secondsAgo != null && (
          <Text style={[styles.statusText, { color: colors.text }]}>
            Updated {formatSecondsAgo(secondsAgo)}
          </Text>
        )}
      </View>

      {/* Recenter button (shown when user has panned away) */}
      {!followAgent && agentLocation && (
        <TouchableOpacity style={[styles.recenterButton, { backgroundColor: colors.primary }]} onPress={handleRecenter}>
          <Text style={styles.recenterText}>Re-center</Text>
        </TouchableOpacity>
      )}

      {/* No location data yet */}
      {!agentLocation && !loading && (
        <View style={[styles.noDataOverlay, { backgroundColor: colors.overlay }]}>
          <Text style={[styles.noDataText, { color: colors.textSecondary }]}>
            No location data yet. Tracking will appear when the agent starts
            transport.
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    overflow: 'hidden',
    borderRadius: 12,
  },
  map: {
    flex: 1,
  },
  loadingOverlay: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 8,
    fontSize: 14,
  },
  agentMarker: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(15, 52, 96, 0.2)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  agentDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: '#ffffff',
  },
  flightMarker: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#3B82F6',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.25,
    shadowRadius: 4,
    elevation: 5,
  },
  flightMarkerIcon: {
    fontSize: 20,
    color: '#ffffff',
  },
  statusBar: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  connectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 6,
  },
  statusText: {
    fontSize: 12,
    fontWeight: '500',
  },
  flightBadge: {
    backgroundColor: '#DBEAFE',
    borderRadius: 8,
    paddingHorizontal: 6,
    paddingVertical: 2,
    marginLeft: 6,
  },
  flightBadgeText: {
    fontSize: 11,
    color: '#1E40AF',
    fontWeight: '600',
  },
  recenterButton: {
    position: 'absolute',
    bottom: 16,
    alignSelf: 'center',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  recenterText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  noDataOverlay: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
  },
  noDataText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
});
