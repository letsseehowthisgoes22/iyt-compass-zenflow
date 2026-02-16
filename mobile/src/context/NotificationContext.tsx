/**
 * NotificationContext handles notification event listeners and navigation
 * when the user taps a push notification.
 *
 * Wraps the app to listen for:
 * - Notifications received in the foreground (logged for debugging)
 * - Notification taps (navigates to the relevant screen)
 * - Cold-start notification taps (checked on mount)
 */
import { useEffect, useRef, ReactNode } from 'react';
import { useRouter } from 'expo-router';
import * as Notifications from 'expo-notifications';
import { useAuth } from './AuthContext';
import {
  addNotificationReceivedListener,
  addNotificationResponseListener,
  getLastNotificationResponse,
} from '../services/notificationService';

interface NotificationData {
  type?: string;
  trip_id?: number;
  status?: string;
}

function handleNotificationNavigation(
  data: NotificationData,
  router: ReturnType<typeof useRouter>,
) {
  if (!data?.trip_id) return;

  const tripId = data.trip_id;

  switch (data.type) {
    case 'new_message':
      router.push(`/(app)/trips/chat?tripId=${tripId}`);
      break;
    case 'trip_status':
      router.push(`/(app)/trips/${tripId}`);
      break;
    default:
      router.push(`/(app)/trips/${tripId}`);
      break;
  }
}

export function NotificationProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const router = useRouter();
  const responseListenerRef = useRef<Notifications.EventSubscription | null>(null);
  const receivedListenerRef = useRef<Notifications.EventSubscription | null>(null);

  useEffect(() => {
    if (!user) return;

    // Handle notification received in the foreground (no navigation needed)
    receivedListenerRef.current = addNotificationReceivedListener(
      (_notification) => {
        // Notification is shown automatically via setNotificationHandler
      },
    );

    // Handle notification tap
    responseListenerRef.current = addNotificationResponseListener(
      (response) => {
        const data = response.notification.request.content
          .data as NotificationData;
        handleNotificationNavigation(data, router);
      },
    );

    // Check for cold-start notification tap (app was not running)
    getLastNotificationResponse().then((response) => {
      if (response) {
        const data = response.notification.request.content
          .data as NotificationData;
        handleNotificationNavigation(data, router);
      }
    });

    return () => {
      receivedListenerRef.current?.remove();
      responseListenerRef.current?.remove();
    };
  }, [user, router]);

  return <>{children}</>;
}
