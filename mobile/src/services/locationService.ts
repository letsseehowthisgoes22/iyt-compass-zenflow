import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';
import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';
import {
  LOCATION_TASK_NAME,
  LOCATION_DISTANCE_FILTER_M,
  LOCATION_INTERVAL_MOVING_MS,
  STORAGE_KEYS,
  API_URL,
} from '../constants';
import { LocationUpdate } from '../types';

// File path for offline buffer (more reliable than AsyncStorage for background tasks)
const BUFFER_FILE = `${FileSystem.documentDirectory}location_buffer.json`;

// Active trip ID stored so the background task knows where to send locations
const ACTIVE_TRIP_KEY = 'iyt_active_trip_id';

// Maximum number of buffered location entries to prevent unbounded growth.
// At ~15s intervals over 12 hours offline, that's ~2880 entries — cap at 5000 to be safe.
const MAX_BUFFER_SIZE = 5000;

/**
 * Read the offline location buffer from disk.
 */
async function readBuffer(): Promise<
  (LocationUpdate & { tripId: number })[]
> {
  try {
    const info = await FileSystem.getInfoAsync(BUFFER_FILE);
    if (!info.exists) return [];
    const raw = await FileSystem.readAsStringAsync(BUFFER_FILE);
    return JSON.parse(raw);
  } catch {
    return [];
  }
}

/**
 * Write the offline location buffer to disk.
 */
async function writeBuffer(
  buffer: (LocationUpdate & { tripId: number })[],
): Promise<void> {
  await FileSystem.writeAsStringAsync(BUFFER_FILE, JSON.stringify(buffer));
}

/**
 * Append location points to the offline buffer.
 * Enforces MAX_BUFFER_SIZE by dropping the oldest entries if needed.
 */
async function appendToBuffer(
  tripId: number,
  locations: LocationUpdate[],
): Promise<void> {
  const buffer = await readBuffer();
  for (const loc of locations) {
    buffer.push({ ...loc, tripId });
  }
  // Drop oldest entries if over limit
  const trimmed =
    buffer.length > MAX_BUFFER_SIZE
      ? buffer.slice(buffer.length - MAX_BUFFER_SIZE)
      : buffer;
  await writeBuffer(trimmed);
}

/**
 * Send a single location to the backend via fetch (works in background tasks
 * where Axios interceptors aren't available).
 */
async function sendLocation(
  tripId: number,
  location: LocationUpdate,
  token: string,
): Promise<boolean> {
  try {
    const response = await fetch(
      `${API_URL}/api/trips/${tripId}/location`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(location),
      },
    );
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Flush the offline buffer by sending all queued locations as a batch,
 * then falling back to individual sends if batch endpoint isn't available.
 */
export async function flushBuffer(): Promise<void> {
  const buffer = await readBuffer();
  if (buffer.length === 0) return;

  const token = await SecureStore.getItemAsync(STORAGE_KEYS.AUTH_TOKEN);
  if (!token) return;

  // Group by tripId
  const grouped = new Map<number, LocationUpdate[]>();
  for (const { tripId, ...loc } of buffer) {
    const list = grouped.get(tripId) ?? [];
    list.push(loc);
    grouped.set(tripId, list);
  }

  const failedEntries: (LocationUpdate & { tripId: number })[] = [];

  for (const [tripId, locations] of grouped) {
    // Try batch endpoint first
    try {
      const response = await fetch(
        `${API_URL}/api/trips/${tripId}/location/batch`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ locations }),
        },
      );
      if (response.ok) continue; // batch succeeded
    } catch {
      // batch endpoint might not exist yet — fall through to individual sends
    }

    // Fallback: send individually
    for (const loc of locations) {
      const ok = await sendLocation(tripId, loc, token);
      if (!ok) {
        failedEntries.push({ ...loc, tripId });
      }
    }
  }

  // Keep only failed entries in buffer
  await writeBuffer(failedEntries);
}

/**
 * Define the background location task. This must be called at module scope
 * (top-level) so the task is registered before the app starts.
 */
TaskManager.defineTask(LOCATION_TASK_NAME, async ({ data, error }) => {
  if (error) {
    console.error('[LocationTask] Error:', error.message);
    return;
  }

  const { locations } = data as { locations: Location.LocationObject[] };
  if (!locations || locations.length === 0) return;

  const tripIdStr = await SecureStore.getItemAsync(ACTIVE_TRIP_KEY);
  if (!tripIdStr) return;
  const tripId = parseInt(tripIdStr, 10);
  if (isNaN(tripId)) return;

  const token = await SecureStore.getItemAsync(STORAGE_KEYS.AUTH_TOKEN);
  if (!token) return;

  // Convert all received locations to our format (expo-location may batch multiple)
  const updates: LocationUpdate[] = locations.map((loc) => ({
    latitude: loc.coords.latitude,
    longitude: loc.coords.longitude,
    accuracy: loc.coords.accuracy ?? undefined,
    timestamp: new Date(loc.timestamp).toISOString(),
  }));

  // Try to send the latest point immediately (viewers need real-time updates)
  const latest = updates[updates.length - 1];
  const sent = await sendLocation(tripId, latest, token);

  if (!sent) {
    // Offline or failed — buffer all points for later
    await appendToBuffer(tripId, updates);
  } else {
    // Latest sent successfully. Buffer any earlier points from this batch
    // so they're included in the next batch upload (preserves full trail).
    if (updates.length > 1) {
      await appendToBuffer(tripId, updates.slice(0, -1));
    }
    // Try to flush previously buffered locations now that we have connectivity
    await flushBuffer();
  }
});

/**
 * Request location permissions (foreground + background).
 * Returns true if all required permissions are granted.
 */
export async function requestPermissions(): Promise<boolean> {
  const { status: foreground } =
    await Location.requestForegroundPermissionsAsync();
  if (foreground !== 'granted') return false;

  const { status: background } =
    await Location.requestBackgroundPermissionsAsync();
  return background === 'granted';
}

/**
 * Check if location permissions are currently granted.
 */
export async function checkPermissions(): Promise<{
  foreground: boolean;
  background: boolean;
}> {
  const fg = await Location.getForegroundPermissionsAsync();
  const bg = await Location.getBackgroundPermissionsAsync();
  return {
    foreground: fg.status === 'granted',
    background: bg.status === 'granted',
  };
}

/**
 * Start background location tracking for a trip.
 */
export async function startTracking(tripId: number): Promise<void> {
  // Store the active trip ID so the background task can read it
  await SecureStore.setItemAsync(ACTIVE_TRIP_KEY, tripId.toString());

  const isTaskRunning = await TaskManager.isTaskRegisteredAsync(
    LOCATION_TASK_NAME,
  );
  if (isTaskRunning) {
    // Already tracking — just update the trip ID
    return;
  }

  await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
    accuracy: Location.Accuracy.High,
    // Minimum distance the device must move before an update is delivered.
    // Acts as implicit stationary throttle: no updates if agent hasn't moved 10m.
    distanceInterval: LOCATION_DISTANCE_FILTER_M,
    // Minimum time between updates (milliseconds). Ensures ~15s intervals
    // while moving. When stationary, distanceInterval prevents updates entirely
    // until movement resumes, providing natural adaptive polling.
    timeInterval: LOCATION_INTERVAL_MOVING_MS,
    // iOS-specific: deferred updates accumulate and batch-deliver, saving
    // power during continuous driving. The system decides batching frequency.
    deferredUpdatesInterval: LOCATION_INTERVAL_MOVING_MS,
    deferredUpdatesDistance: LOCATION_DISTANCE_FILTER_M,
    showsBackgroundLocationIndicator: true, // iOS blue bar
    foregroundService: {
      notificationTitle: 'GPS Tracking Active',
      notificationBody: 'IYT Compass is tracking your transport location.',
      notificationColor: '#22C55E',
    },
    pausesUpdatesAutomatically: false,
    activityType: Location.ActivityType.AutomotiveNavigation,
  });
}

/**
 * Stop background location tracking.
 * Stops the location task first, then clears the active trip key to avoid
 * a race where the task fires after the key is deleted but before the task stops.
 */
export async function stopTracking(): Promise<void> {
  const isTaskRunning = await TaskManager.isTaskRegisteredAsync(
    LOCATION_TASK_NAME,
  );
  if (isTaskRunning) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
  }

  await SecureStore.deleteItemAsync(ACTIVE_TRIP_KEY);
}

/**
 * Check if background location tracking is currently active.
 */
export async function isTracking(): Promise<boolean> {
  return TaskManager.isTaskRegisteredAsync(LOCATION_TASK_NAME);
}

/**
 * Get the currently active trip ID (if tracking).
 */
export async function getActiveTripId(): Promise<number | null> {
  const tripIdStr = await SecureStore.getItemAsync(ACTIVE_TRIP_KEY);
  if (!tripIdStr) return null;
  const tripId = parseInt(tripIdStr, 10);
  return isNaN(tripId) ? null : tripId;
}

/**
 * Get the current number of buffered (unsent) locations.
 */
export async function getBufferCount(): Promise<number> {
  const buffer = await readBuffer();
  return buffer.length;
}
