/**
 * Push notification service for the IYT Compass native app.
 *
 * Handles:
 * - Requesting notification permissions
 * - Obtaining the Expo push token
 * - Registering / unregistering the token with the backend
 * - Setting up notification channels (Android)
 * - Providing listeners for received and tapped notifications
 */
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import { Platform } from 'react-native';
import apiClient from '../api/client';

// Configure how notifications are shown when the app is in the foreground
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

/**
 * Request notification permissions and return the Expo push token.
 * Returns null if permissions are denied or the device is a simulator.
 */
export async function registerForPushNotificationsAsync(): Promise<string | null> {
  // Push tokens only work on physical devices
  if (!Device.isDevice) {
    console.log('Push notifications require a physical device');
    return null;
  }

  // Set up Android notification channel
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Default',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: '#1a1a2e',
      sound: 'default',
    });
  }

  // Check existing permissions
  const { status: existingStatus } = await Notifications.getPermissionsAsync();
  let finalStatus = existingStatus;

  // Request permissions if not already granted
  if (existingStatus !== 'granted') {
    const { status } = await Notifications.requestPermissionsAsync();
    finalStatus = status;
  }

  if (finalStatus !== 'granted') {
    console.log('Push notification permission denied');
    return null;
  }

  // Get the Expo push token
  const tokenResponse = await Notifications.getExpoPushTokenAsync({
    projectId: undefined, // Uses the projectId from app.json automatically
  });

  return tokenResponse.data;
}

/**
 * Register the push token with the backend so it can send us notifications.
 */
export async function registerDeviceToken(pushToken: string): Promise<void> {
  const deviceType = Platform.OS === 'ios' ? 'ios' : 'android';
  try {
    await apiClient.post('/api/devices/register', {
      token: pushToken,
      device_type: deviceType,
    });
  } catch (error) {
    console.error('Failed to register device token:', error);
  }
}

/**
 * Unregister the push token from the backend (called on logout).
 */
export async function unregisterDeviceToken(pushToken: string): Promise<void> {
  try {
    await apiClient.delete(`/api/devices/${encodeURIComponent(pushToken)}`);
  } catch (error) {
    // Ignore errors on unregister — the user is logging out regardless
    console.warn('Failed to unregister device token:', error);
  }
}

/**
 * Add a listener for notifications received while the app is in the foreground.
 */
export function addNotificationReceivedListener(
  listener: (notification: Notifications.Notification) => void,
): Notifications.EventSubscription {
  return Notifications.addNotificationReceivedListener(listener);
}

/**
 * Add a listener for when the user taps a notification.
 * The response includes the notification data which we use for navigation.
 */
export function addNotificationResponseListener(
  listener: (response: Notifications.NotificationResponse) => void,
): Notifications.EventSubscription {
  return Notifications.addNotificationResponseReceivedListener(listener);
}

/**
 * Get the last notification response that launched/resumed the app.
 * Useful for handling cold-start taps.
 */
export async function getLastNotificationResponse(): Promise<Notifications.NotificationResponse | null> {
  return Notifications.getLastNotificationResponseAsync();
}
