import api from './client';
import { Milestone } from '@/types';

export const getMilestones = async (tripId: number): Promise<Milestone[]> => {
  const response = await api.get(`/api/trips/${tripId}/milestones`);
  return response.data;
};

export const updateMilestone = async (
  milestoneId: number,
  completed: boolean,
): Promise<Milestone> => {
  const response = await api.put(`/api/milestones/${milestoneId}`, { completed });
  return response.data;
};

export const resetMilestones = async (tripId: number): Promise<void> => {
  await api.post(`/api/trips/${tripId}/milestones/reset`);
};
