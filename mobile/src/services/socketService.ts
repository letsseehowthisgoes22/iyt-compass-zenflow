/**
 * Socket.io client service for real-time communication with the backend.
 *
 * Provides a singleton socket that authenticates with JWT, auto-reconnects,
 * and exposes helpers for subscribing/unsubscribing to trip rooms.
 */
import { io, Socket } from 'socket.io-client';
import * as SecureStore from 'expo-secure-store';
import { API_URL, STORAGE_KEYS } from '../constants';

// WebSocket event names (must match backend/app/websocket.py exactly)
export const WS_EVENTS = {
  // Client → Server
  SUBSCRIBE_TRIP: 'subscribe_trip',
  UNSUBSCRIBE_TRIP: 'unsubscribe_trip',
  SEND_MESSAGE: 'send_message',
  USER_TYPING: 'user_typing',
  USER_STOPPED_TYPING: 'user_stopped_typing',
  MARK_MESSAGES_READ: 'mark_messages_read',

  // Server → Client
  LOCATION_UPDATE: 'location_update',
  TRIP_STATUS_CHANGED: 'trip_status_changed',
  TRACKING_MODE_CHANGED: 'tracking_mode_changed',
  NEW_MESSAGE: 'new_message',
  TYPING_STATUS: 'typing_status',
  MESSAGES_READ: 'messages_read',
  MILESTONE_UPDATED: 'milestone_updated',
} as const;

// Payload types matching the backend
export interface LocationUpdatePayload {
  trip_id: number;
  latitude: number;
  longitude: number;
  accuracy: number | null;
  timestamp: string;
  source: string;
}

export interface TripStatusPayload {
  trip_id: number;
  status: string;
}

export interface NewMessagePayload {
  id: number;
  trip_id: number;
  sender_id: number;
  message_text: string;
  sent_at: string;
  read_by_recipient: boolean;
  sender_name: string | null;
}

export interface TypingStatusPayload {
  trip_id: number;
  user_id: number;
  user_name: string;
  is_typing: boolean;
}

export interface MessagesReadPayload {
  trip_id: number;
  message_ids: number[];
  read_by: number;
}

export interface TrackingModePayload {
  trip_id: number;
  mode: 'gps' | 'flight' | 'unknown';
}

export interface MilestoneUpdatedPayload {
  trip_id: number;
  milestone_id: number;
  milestone_type: string;
  completed: boolean;
  completed_at: string | null;
  completed_by_id: number | null;
}

let _socket: Socket | null = null;

/**
 * Get or create the singleton Socket.io connection.
 * Authenticates using the JWT stored in SecureStore.
 */
export async function getSocket(): Promise<Socket> {
  if (_socket?.connected) {
    return _socket;
  }

  const token = await SecureStore.getItemAsync(STORAGE_KEYS.AUTH_TOKEN);
  if (!token) {
    throw new Error('No auth token available for WebSocket connection');
  }

  // Disconnect any stale instance
  if (_socket) {
    _socket.disconnect();
    _socket = null;
  }

  _socket = io(API_URL, {
    auth: { token },
    transports: ['websocket', 'polling'],
    reconnection: true,
    reconnectionAttempts: Infinity,
    reconnectionDelay: 1000,
    reconnectionDelayMax: 10000,
    timeout: 20000,
    autoConnect: true,
  });

  return _socket;
}

/**
 * Disconnect and dispose the socket instance.
 * Called on logout or when the app is fully terminated.
 */
export function disconnectSocket(): void {
  if (_socket) {
    _socket.disconnect();
    _socket = null;
  }
}

/**
 * Return the current socket instance without creating one.
 */
export function getCurrentSocket(): Socket | null {
  return _socket;
}

/**
 * Subscribe to a trip room to receive real-time updates.
 */
export async function subscribeTripRoom(
  tripId: number,
): Promise<{ status: string; trip_id: number }> {
  const socket = await getSocket();
  return new Promise((resolve, reject) => {
    socket.emit(
      WS_EVENTS.SUBSCRIBE_TRIP,
      { trip_id: tripId },
      (response: any) => {
        if (response?.error) {
          reject(new Error(response.error));
        } else {
          resolve(response);
        }
      },
    );
  });
}

/**
 * Unsubscribe from a trip room.
 */
export async function unsubscribeTripRoom(
  tripId: number,
): Promise<{ status: string; trip_id: number }> {
  const socket = await getSocket();
  return new Promise((resolve, reject) => {
    socket.emit(
      WS_EVENTS.UNSUBSCRIBE_TRIP,
      { trip_id: tripId },
      (response: any) => {
        if (response?.error) {
          reject(new Error(response.error));
        } else {
          resolve(response);
        }
      },
    );
  });
}
