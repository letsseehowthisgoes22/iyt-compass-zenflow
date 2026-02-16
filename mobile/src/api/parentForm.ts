import api from './client';
import { ParentForm, ParentFormUpdate } from '../types';

export const getParentForm = async (tripId: number): Promise<ParentForm> => {
  const response = await api.get(`/api/trips/${tripId}/parent-form`);
  return response.data;
};

export const updateParentForm = async (
  tripId: number,
  data: ParentFormUpdate,
): Promise<ParentForm> => {
  const response = await api.put(`/api/trips/${tripId}/parent-form`, data);
  return response.data;
};

export const deleteParentForm = async (tripId: number): Promise<void> => {
  await api.delete(`/api/trips/${tripId}/parent-form`);
};
