import apiClient from './client';
import { LocationUpdate, LocationResponse } from '../types';

export async function postLocation(
  tripId: number,
  location: LocationUpdate,
): Promise<LocationResponse> {
  const response = await apiClient.post<LocationResponse>(
    `/api/trips/${tripId}/location`,
    location,
  );
  return response.data;
}

export async function postLocationBatch(
  tripId: number,
  locations: LocationUpdate[],
): Promise<{ count: number }> {
  const response = await apiClient.post<{ count: number }>(
    `/api/trips/${tripId}/location/batch`,
    { locations },
  );
  return response.data;
}

export async function getLatestLocation(
  tripId: number,
): Promise<LocationResponse> {
  const response = await apiClient.get<LocationResponse>(
    `/api/trips/${tripId}/location/latest`,
  );
  return response.data;
}

export async function getLocationHistory(
  tripId: number,
  limit: number = 100,
): Promise<{ locations: LocationResponse[] }> {
  const response = await apiClient.get<{ locations: LocationResponse[] }>(
    `/api/trips/${tripId}/location/history`,
    { params: { limit } },
  );
  return response.data;
}
