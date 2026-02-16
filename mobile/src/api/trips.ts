import apiClient from './client';
import { Trip, TripCreate, TripUpdate, User } from '../types';

export async function getTrips(): Promise<Trip[]> {
  const response = await apiClient.get<Trip[]>('/api/trips');
  return response.data;
}

export async function getTrip(tripId: number): Promise<Trip> {
  const response = await apiClient.get<Trip>(`/api/trips/${tripId}`);
  return response.data;
}

export async function createTrip(data: TripCreate): Promise<Trip> {
  const response = await apiClient.post<Trip>('/api/trips', data);
  return response.data;
}

export async function updateTrip(
  tripId: number,
  data: TripUpdate,
): Promise<Trip> {
  const response = await apiClient.put<Trip>(`/api/trips/${tripId}`, data);
  return response.data;
}

export async function deleteTrip(tripId: number): Promise<void> {
  await apiClient.delete(`/api/trips/${tripId}`);
}

export async function getUsersByRole(role: string): Promise<User[]> {
  const response = await apiClient.get<User[]>(`/api/users`, {
    params: { role },
  });
  return response.data;
}
