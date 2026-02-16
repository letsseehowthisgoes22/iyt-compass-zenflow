/**
 * Admin Master Map — shows ALL active transports simultaneously on one map.
 *
 * - Fetches all in_progress trips
 * - Subscribes to location_update WebSocket events for each trip
 * - Displays each agent as a marker; tapping navigates to trip detail
 * - Falls back to REST polling when WebSocket is disconnected
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ActivityIndicator,
  TouchableOpacity,
  FlatList,
  Platform,
} from 'react-native';
import MapView, {
  Marker,
  Region,
  PROVIDER_GOOGLE,
} from 'react-native-maps';
import { useRouter } from 'expo-router';
import { useAuth } from '../../src/context/AuthContext';
import { useSocket } from '../../src/context/SocketContext';
import {
  WS_EVENTS,
  LocationUpdatePayload,
  TripStatusPayload,
  subscribeTripRoom,
  unsubscribeTripRoom,
} from '../../src/services/socketService';
import { getTrips } from '../../src/api/trips';
import { getLatestLocation } from '../../src/api/location';
import { useTheme } from '../../src/context/ThemeContext';
import type { Trip } from '../../src/types';

const POLL_INTERVAL_MS = 15_000;

const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#242f3e' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#746855' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#17263c' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#38414e' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#212a37' }] },
];

interface AgentPosition {
  tripId: number;
  latitude: number;
  longitude: number;
  clientName: string;
  agentName: string | null;
  updatedAt: Date;
}

export default function AdminMapScreen() {
  const { user } = useAuth();
  const { socket, status: socketStatus } = useSocket();
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const mapRef = useRef<MapView | null>(null);

  const [activeTrips, setActiveTrips] = useState<Trip[]>([]);
  const [positions, setPositions] = useState<Map<number, AgentPosition>>(
    new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedTripId, setSelectedTripId] = useState<number | null>(null);
  const [showList, setShowList] = useState(false);

  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const subscribedTripsRef = useRef<Set<number>>(new Set());

  // Redirect non-admin users
  if (user?.role !== 'admin') {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>Admin access required</Text>
      </View>
    );
  }

  // Fetch active trips and their latest positions
  const fetchActiveTrips = useCallback(async () => {
    try {
      setError(null);
      const allTrips = await getTrips();
      const active = allTrips.filter((t) => t.status === 'in_progress');
      setActiveTrips(active);

      // Fetch latest location for each active trip
      const posMap = new Map<number, AgentPosition>();
      const locationPromises = active.map(async (trip) => {
        try {
          const loc = await getLatestLocation(trip.id);
          if (loc && 'latitude' in loc && loc.latitude != null) {
            posMap.set(trip.id, {
              tripId: trip.id,
              latitude: loc.latitude,
              longitude: loc.longitude,
              clientName: trip.client_name,
              agentName: trip.agent_name,
              updatedAt: new Date(),
            });
          }
        } catch {
          // Trip may not have location data yet
        }
      });

      await Promise.all(locationPromises);
      setPositions(posMap);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load trips');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchActiveTrips();
  }, [fetchActiveTrips]);

  // Subscribe to WebSocket rooms for all active trips
  useEffect(() => {
    if (!socket || socketStatus !== 'connected' || activeTrips.length === 0) {
      return;
    }

    const tripIds = activeTrips.map((t) => t.id);

    // Subscribe to new trips
    for (const tripId of tripIds) {
      if (!subscribedTripsRef.current.has(tripId)) {
        subscribeTripRoom(tripId)
          .then(() => subscribedTripsRef.current.add(tripId))
          .catch(() => {});
      }
    }

    // Unsubscribe from trips no longer active
    for (const tripId of subscribedTripsRef.current) {
      if (!tripIds.includes(tripId)) {
        unsubscribeTripRoom(tripId).catch(() => {});
        subscribedTripsRef.current.delete(tripId);
      }
    }

    return () => {
      for (const tripId of subscribedTripsRef.current) {
        unsubscribeTripRoom(tripId).catch(() => {});
      }
      subscribedTripsRef.current.clear();
    };
  }, [socket, socketStatus, activeTrips]);

  // Listen for location updates
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleLocationUpdate = (data: LocationUpdatePayload) => {
      setPositions((prev) => {
        const updated = new Map(prev);
        const existing = updated.get(data.trip_id);
        updated.set(data.trip_id, {
          tripId: data.trip_id,
          latitude: data.latitude,
          longitude: data.longitude,
          clientName: existing?.clientName ?? 'Unknown',
          agentName: existing?.agentName ?? null,
          updatedAt: new Date(),
        });
        return updated;
      });
    };

    const handleStatusChange = (data: TripStatusPayload) => {
      if (data.status !== 'in_progress') {
        setPositions((prev) => {
          const updated = new Map(prev);
          updated.delete(data.trip_id);
          return updated;
        });
        setActiveTrips((prev) =>
          prev.filter((t) => t.id !== data.trip_id),
        );
      }
    };

    socket.on(WS_EVENTS.LOCATION_UPDATE, handleLocationUpdate);
    socket.on(WS_EVENTS.TRIP_STATUS_CHANGED, handleStatusChange);

    return () => {
      socket.off(WS_EVENTS.LOCATION_UPDATE, handleLocationUpdate);
      socket.off(WS_EVENTS.TRIP_STATUS_CHANGED, handleStatusChange);
    };
  }, [socket, socketStatus]);

  // Polling fallback when WebSocket is disconnected
  useEffect(() => {
    if (socketStatus === 'connected') {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      return;
    }

    pollRef.current = setInterval(fetchActiveTrips, POLL_INTERVAL_MS);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [socketStatus, fetchActiveTrips]);

  const handleMarkerPress = (tripId: number) => {
    setSelectedTripId(tripId);
  };

  const navigateToTrip = (tripId: number) => {
    router.push(`/(app)/trips/${tripId}`);
  };

  const fitToMarkers = () => {
    const coords = Array.from(positions.values()).map((p) => ({
      latitude: p.latitude,
      longitude: p.longitude,
    }));
    if (coords.length > 0 && mapRef.current) {
      mapRef.current.fitToCoordinates(coords, {
        edgePadding: { top: 60, right: 60, bottom: 60, left: 60 },
        animated: true,
      });
    }
  };

  const getInitialRegion = (): Region => {
    const coords = Array.from(positions.values());
    if (coords.length > 0) {
      return {
        latitude: coords[0].latitude,
        longitude: coords[0].longitude,
        latitudeDelta: 10,
        longitudeDelta: 10,
      };
    }
    // Default: continental US
    return {
      latitude: 39.8283,
      longitude: -98.5795,
      latitudeDelta: 30,
      longitudeDelta: 30,
    };
  };

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>Loading active transports...</Text>
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={fetchActiveTrips}
        >
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const positionsList = Array.from(positions.values());

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <MapView
        ref={mapRef}
        style={styles.map}
        provider={Platform.OS === 'android' ? PROVIDER_GOOGLE : undefined}
        initialRegion={getInitialRegion()}
        customMapStyle={isDark ? DARK_MAP_STYLE : undefined}
        showsCompass
        showsScale
      >
        {positionsList.map((pos) => (
          <Marker
            key={pos.tripId}
            coordinate={{
              latitude: pos.latitude,
              longitude: pos.longitude,
            }}
            title={pos.clientName}
            description={pos.agentName ? `Agent: ${pos.agentName}` : undefined}
            onPress={() => handleMarkerPress(pos.tripId)}
          >
            <View style={styles.agentMarker}>
              <View style={[styles.agentDot, { backgroundColor: colors.accent }]} />
            </View>
          </Marker>
        ))}
      </MapView>

      {/* Status bar */}
      <View style={[styles.statusBar, { backgroundColor: colors.overlay }]}>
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
            {activeTrips.length} active transport
            {activeTrips.length !== 1 ? 's' : ''}
          </Text>
        </View>
        <TouchableOpacity onPress={() => setShowList((v) => !v)}>
          <Text style={[styles.toggleText, { color: colors.accent }]}>
            {showList ? 'Map' : 'List'}
          </Text>
        </TouchableOpacity>
      </View>

      {/* Fit-to-markers button */}
      {positionsList.length > 1 && (
        <TouchableOpacity style={[styles.fitButton, { backgroundColor: colors.primary }]} onPress={fitToMarkers}>
          <Text style={styles.fitButtonText}>Fit All</Text>
        </TouchableOpacity>
      )}

      {/* Selected trip callout */}
      {selectedTripId && (
        <View style={[styles.callout, { backgroundColor: colors.surface }]}>
          {(() => {
            const pos = positions.get(selectedTripId);
            const trip = activeTrips.find((t) => t.id === selectedTripId);
            if (!pos || !trip) return null;
            return (
              <>
                <View style={styles.calloutHeader}>
                  <Text style={[styles.calloutTitle, { color: colors.text }]} numberOfLines={1}>
                    {trip.client_name}
                  </Text>
                  <TouchableOpacity
                    onPress={() => setSelectedTripId(null)}
                  >
                    <Text style={[styles.calloutClose, { color: colors.textSecondary }]}>X</Text>
                  </TouchableOpacity>
                </View>
                {trip.agent_name && (
                  <Text style={[styles.calloutSubtext, { color: colors.textSecondary }]}>
                    Agent: {trip.agent_name}
                  </Text>
                )}
                <Text style={[styles.calloutSubtext, { color: colors.textSecondary }]} numberOfLines={1}>
                  {trip.pickup_location} → {trip.dropoff_location}
                </Text>
                <TouchableOpacity
                  style={[styles.calloutButton, { backgroundColor: colors.primary }]}
                  onPress={() => navigateToTrip(selectedTripId)}
                >
                  <Text style={styles.calloutButtonText}>View Trip</Text>
                </TouchableOpacity>
              </>
            );
          })()}
        </View>
      )}

      {/* Trip list overlay */}
      {showList && (
        <View style={[styles.listOverlay, { backgroundColor: colors.overlay }]}>
          {activeTrips.length === 0 ? (
            <View style={styles.emptyList}>
              <Text style={[styles.emptyListText, { color: colors.textSecondary }]}>
                No active transports right now.
              </Text>
            </View>
          ) : (
            <FlatList
              data={activeTrips}
              keyExtractor={(item) => item.id.toString()}
              renderItem={({ item }) => {
                const pos = positions.get(item.id);
                return (
                  <TouchableOpacity
                    style={[styles.listItem, { borderBottomColor: colors.border }]}
                    onPress={() => navigateToTrip(item.id)}
                  >
                    <View style={styles.listItemLeft}>
                      <View
                        style={[
                          styles.listDot,
                          {
                            backgroundColor: pos
                              ? colors.success
                              : colors.warning,
                          },
                        ]}
                      />
                      <View>
                        <Text style={[styles.listItemTitle, { color: colors.text }]}>
                          {item.client_name}
                        </Text>
                        {item.agent_name && (
                          <Text style={[styles.listItemSubtext, { color: colors.textSecondary }]}>
                            {item.agent_name}
                          </Text>
                        )}
                      </View>
                    </View>
                    <Text style={[styles.listItemArrow, { color: colors.textSecondary }]}>›</Text>
                  </TouchableOpacity>
                );
              }}
            />
          )}
        </View>
      )}

      {/* No active transports */}
      {activeTrips.length === 0 && !showList && (
        <View style={[styles.noDataOverlay, { backgroundColor: colors.overlay }]}>
          <Text style={[styles.noDataText, { color: colors.textSecondary }]}>
            No active transports. When agents start trips, they will appear on
            this map.
          </Text>
        </View>
      )}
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
    padding: 32,
  },
  loadingText: {
    marginTop: 8,
    fontSize: 14,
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
  map: {
    flex: 1,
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

  // Status bar
  statusBar: {
    position: 'absolute',
    top: 8,
    left: 8,
    right: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  statusLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  connectionDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    marginRight: 8,
  },
  statusText: {
    fontSize: 13,
    fontWeight: '500',
  },
  toggleText: {
    fontSize: 13,
    fontWeight: '600',
  },

  // Fit button
  fitButton: {
    position: 'absolute',
    top: 52,
    right: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
  },
  fitButtonText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },

  // Callout
  callout: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    borderRadius: 12,
    padding: 14,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 4,
  },
  calloutHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  calloutTitle: {
    fontSize: 16,
    fontWeight: '600',
    flex: 1,
  },
  calloutClose: {
    fontSize: 16,
    fontWeight: '600',
    paddingLeft: 12,
  },
  calloutSubtext: {
    fontSize: 13,
    marginBottom: 2,
  },
  calloutButton: {
    borderRadius: 8,
    paddingVertical: 8,
    alignItems: 'center',
    marginTop: 8,
  },
  calloutButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },

  // List overlay
  listOverlay: {
    position: 'absolute',
    top: 48,
    left: 8,
    right: 8,
    bottom: 16,
    borderRadius: 12,
    padding: 8,
  },
  emptyList: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyListText: {
    fontSize: 14,
  },
  listItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 8,
    borderBottomWidth: 1,
  },
  listItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  listDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    marginRight: 10,
  },
  listItemTitle: {
    fontSize: 15,
    fontWeight: '600',
  },
  listItemSubtext: {
    fontSize: 12,
    marginTop: 1,
  },
  listItemArrow: {
    fontSize: 20,
    marginLeft: 8,
  },

  // No data
  noDataOverlay: {
    position: 'absolute',
    bottom: 16,
    left: 16,
    right: 16,
    borderRadius: 8,
    padding: 14,
    alignItems: 'center',
  },
  noDataText: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 18,
  },
});
