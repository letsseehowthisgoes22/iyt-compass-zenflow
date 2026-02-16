import apiClient from './client';
import type { FlightStatus } from '../types';

export async function getFlightStatus(tripId: number): Promise<FlightStatus> {
  const response = await apiClient.get<FlightStatus>(
    `/api/trips/${tripId}/flight`,
  );
  return response.data;
}
