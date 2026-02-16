import apiClient from './client';
import { Message } from '../types';

export async function getMessages(tripId: number): Promise<Message[]> {
  const response = await apiClient.get<Message[]>(
    `/api/trips/${tripId}/messages`,
  );
  return response.data;
}

export async function sendMessage(
  tripId: number,
  messageText: string,
): Promise<Message> {
  const response = await apiClient.post<Message>(
    `/api/trips/${tripId}/messages`,
    { message_text: messageText },
  );
  return response.data;
}

export async function markMessageRead(messageId: number): Promise<void> {
  await apiClient.put(`/api/messages/${messageId}/read`);
}

export async function getUnreadCount(
  tripId: number,
): Promise<{ count: number }> {
  const response = await apiClient.get<{ count: number }>(
    `/api/trips/${tripId}/messages/unread`,
  );
  return response.data;
}
