/**
 * ChatScreen — Full chat interface for trip-specific messaging.
 *
 * Features:
 * - Loads message history via REST API
 * - Real-time message send/receive via WebSocket
 * - Typing indicators
 * - Read receipts (marks messages read on screen open)
 * - Own messages right-aligned (blue), others left-aligned (gray)
 * - Sender name and role badge
 * - Auto-scroll to bottom on new messages
 * - REST fallback for sending if WebSocket unavailable
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { format, isToday, isYesterday } from 'date-fns';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import {
  WS_EVENTS,
  NewMessagePayload,
  TypingStatusPayload,
  MessagesReadPayload,
  subscribeTripRoom,
  unsubscribeTripRoom,
} from '../services/socketService';
import { getMessages, sendMessage as sendMessageRest } from '../api/messages';
import { useTheme, ROLE_COLORS } from '../context/ThemeContext';
import type { Message } from '../types';

interface ChatScreenProps {
  tripId: number;
}

const TYPING_TIMEOUT_MS = 3000;

export default function ChatScreen({ tripId }: ChatScreenProps) {
  const { user } = useAuth();
  const { socket, status: socketStatus } = useSocket();
  const { colors } = useTheme();

  const [messages, setMessages] = useState<Message[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [inputText, setInputText] = useState('');
  const [sending, setSending] = useState(false);
  const [typingUsers, setTypingUsers] = useState<
    Map<number, { name: string; timeout: ReturnType<typeof setTimeout> }>
  >(new Map());

  const flatListRef = useRef<FlatList<Message>>(null);
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const mountedRef = useRef(true);

  // Load messages from REST API
  const fetchMessages = useCallback(async () => {
    try {
      setError(null);
      const data = await getMessages(tripId);
      if (mountedRef.current) {
        setMessages(data);
      }
    } catch (err: any) {
      if (mountedRef.current) {
        setError(err?.response?.data?.detail ?? 'Failed to load messages');
      }
    } finally {
      if (mountedRef.current) {
        setLoading(false);
      }
    }
  }, [tripId]);

  useEffect(() => {
    mountedRef.current = true;
    fetchMessages();
    return () => {
      mountedRef.current = false;
    };
  }, [fetchMessages]);

  // Subscribe to trip room for real-time events
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    let subscribed = false;
    subscribeTripRoom(tripId)
      .then(() => {
        subscribed = true;
      })
      .catch(() => {
        // Already subscribed or access denied — fine, events still work
      });

    return () => {
      if (subscribed) {
        unsubscribeTripRoom(tripId).catch(() => {});
      }
    };
  }, [socket, socketStatus, tripId]);

  // Listen for new messages
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleNewMessage = (data: NewMessagePayload) => {
      if (data.trip_id !== tripId) return;

      setMessages((prev) => {
        // Deduplicate — the sender also gets the broadcast
        if (prev.some((m) => m.id === data.id)) return prev;
        return [...prev, data];
      });

      // Mark as read if from someone else
      if (data.sender_id !== user?.id) {
        socket.emit(WS_EVENTS.MARK_MESSAGES_READ, {
          trip_id: tripId,
          message_ids: [data.id],
        });
      }
    };

    socket.on(WS_EVENTS.NEW_MESSAGE, handleNewMessage);
    return () => {
      socket.off(WS_EVENTS.NEW_MESSAGE, handleNewMessage);
    };
  }, [socket, socketStatus, tripId, user?.id]);

  // Listen for typing indicators
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleTypingStatus = (data: TypingStatusPayload) => {
      if (data.trip_id !== tripId || data.user_id === user?.id) return;

      setTypingUsers((prev) => {
        const next = new Map(prev);
        if (data.is_typing) {
          // Clear existing timeout for this user
          const existing = next.get(data.user_id);
          if (existing) clearTimeout(existing.timeout);

          const timeout = setTimeout(() => {
            setTypingUsers((p) => {
              const n = new Map(p);
              n.delete(data.user_id);
              return n;
            });
          }, TYPING_TIMEOUT_MS);

          next.set(data.user_id, { name: data.user_name, timeout });
        } else {
          const existing = next.get(data.user_id);
          if (existing) clearTimeout(existing.timeout);
          next.delete(data.user_id);
        }
        return next;
      });
    };

    socket.on(WS_EVENTS.TYPING_STATUS, handleTypingStatus);
    return () => {
      socket.off(WS_EVENTS.TYPING_STATUS, handleTypingStatus);
    };
  }, [socket, socketStatus, tripId, user?.id]);

  // Listen for read receipts
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleMessagesRead = (data: MessagesReadPayload) => {
      if (data.trip_id !== tripId) return;

      const readIds = new Set(data.message_ids);
      setMessages((prev) =>
        prev.map((m) =>
          readIds.has(m.id) ? { ...m, read_by_recipient: true } : m,
        ),
      );
    };

    socket.on(WS_EVENTS.MESSAGES_READ, handleMessagesRead);
    return () => {
      socket.off(WS_EVENTS.MESSAGES_READ, handleMessagesRead);
    };
  }, [socket, socketStatus, tripId]);

  // Mark unread messages as read on initial load
  useEffect(() => {
    if (!socket || socketStatus !== 'connected' || messages.length === 0) return;

    const unreadIds = messages
      .filter((m) => m.sender_id !== user?.id && !m.read_by_recipient)
      .map((m) => m.id);

    if (unreadIds.length > 0) {
      socket.emit(WS_EVENTS.MARK_MESSAGES_READ, {
        trip_id: tripId,
        message_ids: unreadIds,
      });
    }
  }, [socket, socketStatus, messages.length, tripId, user?.id]);

  // Send typing indicators
  const emitTyping = useCallback(() => {
    if (!socket || socketStatus !== 'connected') return;

    if (!isTypingRef.current) {
      isTypingRef.current = true;
      socket.emit(WS_EVENTS.USER_TYPING, { trip_id: tripId });
    }

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      isTypingRef.current = false;
      socket.emit(WS_EVENTS.USER_STOPPED_TYPING, { trip_id: tripId });
    }, TYPING_TIMEOUT_MS);
  }, [socket, socketStatus, tripId]);

  // Clean up typing timeout
  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      // Clean up typing user timeouts
      typingUsers.forEach((v) => clearTimeout(v.timeout));
    };
  }, []);

  const handleSend = useCallback(async () => {
    const text = inputText.trim();
    if (!text || sending) return;

    setSending(true);
    setInputText('');

    // Stop typing indicator
    if (isTypingRef.current) {
      isTypingRef.current = false;
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      socket?.emit(WS_EVENTS.USER_STOPPED_TYPING, { trip_id: tripId });
    }

    try {
      if (socket && socketStatus === 'connected') {
        // Send via WebSocket — response comes back as callback + broadcast
        socket.emit(
          WS_EVENTS.SEND_MESSAGE,
          { trip_id: tripId, message_text: text },
          (response: any) => {
            if (response?.error) {
              // Fallback to REST on WebSocket error
              sendMessageRest(tripId, text).catch(() => {});
            }
          },
        );
      } else {
        // Fallback: send via REST
        const msg = await sendMessageRest(tripId, text);
        setMessages((prev) =>
          prev.some((m) => m.id === msg.id) ? prev : [...prev, msg],
        );
      }
    } catch {
      // If REST also fails, re-populate the input
      setInputText(text);
    } finally {
      setSending(false);
    }
  }, [inputText, sending, socket, socketStatus, tripId]);

  const handleTextChange = useCallback(
    (text: string) => {
      setInputText(text);
      if (text.trim().length > 0) {
        emitTyping();
      }
    },
    [emitTyping],
  );

  // Format timestamp for display
  const formatMessageTime = useCallback((dateStr: string) => {
    const date = new Date(dateStr);
    if (isToday(date)) return format(date, 'h:mm a');
    if (isYesterday(date)) return `Yesterday ${format(date, 'h:mm a')}`;
    return format(date, 'MMM d, h:mm a');
  }, []);

  // Get role color for sender badge
  const getRoleColor = useCallback(
    (senderId: number) => {
      // We don't have each sender's role in the message data,
      // so we can only identify own messages vs others
      if (senderId === user?.id && user?.role) {
        return ROLE_COLORS[user.role] ?? colors.textSecondary;
      }
      return colors.textSecondary;
    },
    [user, colors.textSecondary],
  );

  const renderMessage = useCallback(
    ({ item }: { item: Message }) => {
      const isOwn = item.sender_id === user?.id;

      return (
        <View
          style={[
            styles.messageBubbleWrapper,
            isOwn ? styles.ownMessageWrapper : styles.otherMessageWrapper,
          ]}
        >
          {!isOwn && item.sender_name && (
            <Text style={[styles.senderName, { color: colors.textSecondary }]}>
              {item.sender_name}
            </Text>
          )}
          <View
            style={[
              styles.messageBubble,
              isOwn
                ? {
                    backgroundColor: colors.ownBubble,
                    borderBottomRightRadius: 4,
                    borderBottomLeftRadius: 18,
                    borderColor: 'transparent',
                  }
                : {
                    backgroundColor: colors.otherBubble,
                    borderColor: colors.otherBubbleBorder,
                    borderBottomLeftRadius: 4,
                    borderBottomRightRadius: 18,
                  },
            ]}
          >
            <Text
              style={[
                styles.messageText,
                { color: isOwn ? colors.ownBubbleText : colors.otherBubbleText },
              ]}
            >
              {item.message_text}
            </Text>
          </View>
          <View
            style={[
              styles.messageMetaRow,
              isOwn ? styles.ownMeta : styles.otherMeta,
            ]}
          >
            <Text style={[styles.messageTime, { color: colors.textSecondary }]}>
              {formatMessageTime(item.sent_at)}
            </Text>
            {isOwn && (
              <Text style={[styles.readReceipt, { color: colors.textSecondary }]}>
                {item.read_by_recipient ? ' Read' : ' Sent'}
              </Text>
            )}
          </View>
        </View>
      );
    },
    [user?.id, formatMessageTime, colors],
  );

  const typingText = (() => {
    const names = Array.from(typingUsers.values()).map((v) => v.name);
    if (names.length === 0) return null;
    if (names.length === 1) return `${names[0]} is typing...`;
    return `${names.join(', ')} are typing...`;
  })();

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
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={fetchMessages}
        >
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}
    >
      {/* Connection status banner */}
      {socketStatus !== 'connected' && (
        <View style={[styles.connectionBanner, { backgroundColor: colors.warning }]}>
          <Text style={styles.connectionBannerText}>
            {socketStatus === 'connecting'
              ? 'Reconnecting...'
              : 'Offline — messages will send when connected'}
          </Text>
        </View>
      )}

      {/* Message list */}
      <FlatList
        ref={flatListRef}
        data={messages}
        renderItem={renderMessage}
        keyExtractor={(item) => String(item.id)}
        style={styles.messageList}
        contentContainerStyle={
          messages.length === 0 ? styles.emptyList : styles.messageListContent
        }
        onContentSizeChange={() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }}
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
              No messages yet
            </Text>
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              Send a message to start the conversation
            </Text>
          </View>
        }
      />

      {/* Typing indicator */}
      {typingText && (
        <View style={styles.typingBar}>
          <Text style={[styles.typingText, { color: colors.textSecondary }]}>
            {typingText}
          </Text>
        </View>
      )}

      {/* Message input */}
      <View
        style={[
          styles.inputContainer,
          {
            borderTopColor: colors.border,
            backgroundColor: colors.surface,
          },
        ]}
      >
        <TextInput
          style={[
            styles.textInput,
            {
              backgroundColor: colors.background,
              color: colors.text,
              borderColor: colors.border,
            },
          ]}
          value={inputText}
          onChangeText={handleTextChange}
          placeholder="Type a message..."
          placeholderTextColor={colors.textSecondary}
          multiline
          maxLength={5000}
          editable={!sending}
          onSubmitEditing={handleSend}
          blurOnSubmit={false}
        />
        <TouchableOpacity
          style={[
            styles.sendButton,
            { backgroundColor: colors.accent },
            (!inputText.trim() || sending) && styles.sendButtonDisabled,
          ]}
          onPress={handleSend}
          disabled={!inputText.trim() || sending}
        >
          {sending ? (
            <ActivityIndicator size="small" color="#ffffff" />
          ) : (
            <Text style={styles.sendButtonText}>Send</Text>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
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

  // Connection banner
  connectionBanner: {
    paddingVertical: 6,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  connectionBannerText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },

  // Message list
  messageList: {
    flex: 1,
  },
  messageListContent: {
    paddingHorizontal: 12,
    paddingVertical: 8,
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

  // Message bubbles
  messageBubbleWrapper: {
    marginBottom: 8,
    maxWidth: '80%',
  },
  ownMessageWrapper: {
    alignSelf: 'flex-end',
  },
  otherMessageWrapper: {
    alignSelf: 'flex-start',
  },
  senderName: {
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 2,
    marginLeft: 4,
  },
  messageBubble: {
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 18,
    borderWidth: 1,
  },
  messageText: {
    fontSize: 15,
    lineHeight: 20,
  },

  // Message meta
  messageMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 2,
    paddingHorizontal: 4,
  },
  ownMeta: {
    justifyContent: 'flex-end',
  },
  otherMeta: {
    justifyContent: 'flex-start',
  },
  messageTime: {
    fontSize: 11,
  },
  readReceipt: {
    fontSize: 11,
    marginLeft: 2,
  },

  // Typing indicator
  typingBar: {
    paddingHorizontal: 16,
    paddingVertical: 4,
  },
  typingText: {
    fontSize: 12,
    fontStyle: 'italic',
  },

  // Input
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderTopWidth: 1,
  },
  textInput: {
    flex: 1,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingTop: 10,
    paddingBottom: 10,
    fontSize: 15,
    maxHeight: 100,
    borderWidth: 1,
  },
  sendButton: {
    marginLeft: 8,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sendButtonDisabled: {
    opacity: 0.5,
  },
  sendButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },
});
