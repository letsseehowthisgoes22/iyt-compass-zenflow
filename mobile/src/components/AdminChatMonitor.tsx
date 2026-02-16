/**
 * AdminChatMonitor — Lists all active trip chats for admin oversight.
 *
 * Features:
 * - Shows all in_progress trips with their latest message and unread count
 * - Tap a trip → opens that trip's chat (admin can send messages = "take over")
 * - Real-time unread count updates via WebSocket
 */
import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { format } from 'date-fns';
import { useSocket } from '../context/SocketContext';
import {
  WS_EVENTS,
  NewMessagePayload,
  subscribeTripRoom,
} from '../services/socketService';
import { getTrips } from '../api/trips';
import { getMessages, getUnreadCount } from '../api/messages';
import { useTheme, TRIP_STATUS_COLORS } from '../context/ThemeContext';
import type { Trip, Message } from '../types';

interface TripChatSummary {
  trip: Trip;
  lastMessage: Message | null;
  unreadCount: number;
}

interface AdminChatMonitorProps {
  onSelectTrip: (tripId: number) => void;
}

export default function AdminChatMonitor({
  onSelectTrip,
}: AdminChatMonitorProps) {
  const { colors } = useTheme();
  const { socket, status: socketStatus } = useSocket();
  const [chatSummaries, setChatSummaries] = useState<TripChatSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const trips = await getTrips();
      // Show in_progress and scheduled trips that might have messages
      const activeTrips = trips.filter(
        (t) => t.status === 'in_progress' || t.status === 'scheduled',
      );

      const summaries: TripChatSummary[] = await Promise.all(
        activeTrips.map(async (trip) => {
          try {
            const [msgs, unread] = await Promise.all([
              getMessages(trip.id),
              getUnreadCount(trip.id),
            ]);
            const lastMessage = msgs.length > 0 ? msgs[msgs.length - 1] : null;
            return { trip, lastMessage, unreadCount: unread.count };
          } catch {
            return { trip, lastMessage: null, unreadCount: 0 };
          }
        }),
      );

      // Sort: trips with unread messages first, then by latest message time
      summaries.sort((a, b) => {
        if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
        if (a.unreadCount === 0 && b.unreadCount > 0) return 1;
        const aTime = a.lastMessage?.sent_at ?? '';
        const bTime = b.lastMessage?.sent_at ?? '';
        return bTime.localeCompare(aTime);
      });

      setChatSummaries(summaries);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load chats');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Subscribe to all active trip rooms for real-time message updates
  useEffect(() => {
    if (!socket || socketStatus !== 'connected' || chatSummaries.length === 0)
      return;

    const tripIds = chatSummaries.map((s) => s.trip.id);
    tripIds.forEach((id) => subscribeTripRoom(id).catch(() => {}));

    const handleNewMessage = (data: NewMessagePayload) => {
      setChatSummaries((prev) =>
        prev
          .map((s) => {
            if (s.trip.id !== data.trip_id) return s;
            return {
              ...s,
              lastMessage: data,
              unreadCount: s.unreadCount + 1,
            };
          })
          .sort((a, b) => {
            if (a.unreadCount > 0 && b.unreadCount === 0) return -1;
            if (a.unreadCount === 0 && b.unreadCount > 0) return 1;
            const aTime = a.lastMessage?.sent_at ?? '';
            const bTime = b.lastMessage?.sent_at ?? '';
            return bTime.localeCompare(aTime);
          }),
      );
    };

    socket.on(WS_EVENTS.NEW_MESSAGE, handleNewMessage);
    return () => {
      socket.off(WS_EVENTS.NEW_MESSAGE, handleNewMessage);
    };
  }, [socket, socketStatus, chatSummaries.length]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }, [fetchData]);

  const renderItem = useCallback(
    ({ item }: { item: TripChatSummary }) => {
      const { trip, lastMessage, unreadCount } = item;
      const statusColor = TRIP_STATUS_COLORS[trip.status] ?? colors.textSecondary;

      return (
        <TouchableOpacity
          style={[styles.chatCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
          onPress={() => onSelectTrip(trip.id)}
          activeOpacity={0.7}
        >
          <View style={styles.chatCardHeader}>
            <View style={styles.chatCardTitle}>
              <Text style={[styles.clientName, { color: colors.text }]} numberOfLines={1}>
                {trip.client_name}
              </Text>
              <View
                style={[styles.statusBadge, { backgroundColor: statusColor }]}
              >
                <Text style={styles.statusBadgeText}>{trip.status}</Text>
              </View>
            </View>
            {unreadCount > 0 && (
              <View style={[styles.unreadBadge, { backgroundColor: colors.error }]}>
                <Text style={styles.unreadBadgeText}>
                  {unreadCount > 99 ? '99+' : unreadCount}
                </Text>
              </View>
            )}
          </View>

          {trip.agent_name && (
            <Text style={[styles.agentName, { color: colors.textSecondary }]}>Agent: {trip.agent_name}</Text>
          )}

          {lastMessage ? (
            <View style={styles.lastMessageRow}>
              <Text style={[styles.lastMessageText, { color: colors.textSecondary }]} numberOfLines={1}>
                {lastMessage.sender_name
                  ? `${lastMessage.sender_name}: `
                  : ''}
                {lastMessage.message_text}
              </Text>
              <Text style={[styles.lastMessageTime, { color: colors.textSecondary }]}>
                {format(new Date(lastMessage.sent_at), 'MMM d, h:mm a')}
              </Text>
            </View>
          ) : (
            <Text style={[styles.noMessages, { color: colors.textSecondary }]}>No messages yet</Text>
          )}
        </TouchableOpacity>
      );
    },
    [onSelectTrip, colors],
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
        <TouchableOpacity style={[styles.retryButton, { backgroundColor: colors.primary }]} onPress={fetchData}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <FlatList
      data={chatSummaries}
      renderItem={renderItem}
      keyExtractor={(item) => String(item.trip.id)}
      style={[styles.list, { backgroundColor: colors.background }]}
      contentContainerStyle={
        chatSummaries.length === 0 ? styles.emptyList : styles.listContent
      }
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={onRefresh}
          tintColor={colors.primary}
        />
      }
      ListEmptyComponent={
        <View style={styles.emptyContainer}>
          <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No active chats</Text>
          <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
            Chats will appear here when trips are active
          </Text>
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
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

  list: {
    flex: 1,
  },
  listContent: {
    padding: 12,
  },
  emptyList: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    alignItems: 'center',
    padding: 32,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  emptySubtext: {
    fontSize: 14,
  },

  // Chat card
  chatCard: {
    borderRadius: 12,
    padding: 14,
    marginBottom: 10,
    borderWidth: 1,
  },
  chatCardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  chatCardTitle: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 8,
  },
  clientName: {
    fontSize: 16,
    fontWeight: '600',
    marginRight: 8,
    flexShrink: 1,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  statusBadgeText: {
    color: '#ffffff',
    fontSize: 10,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  unreadBadge: {
    borderRadius: 12,
    minWidth: 24,
    height: 24,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 6,
  },
  unreadBadgeText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  agentName: {
    fontSize: 12,
    marginBottom: 6,
  },
  lastMessageRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  lastMessageText: {
    fontSize: 13,
    flex: 1,
    marginRight: 8,
  },
  lastMessageTime: {
    fontSize: 11,
  },
  noMessages: {
    fontSize: 13,
    fontStyle: 'italic',
  },
});
