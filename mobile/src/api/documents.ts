import apiClient from './client';
import { Document } from '../types';

export async function getTripDocuments(tripId: number): Promise<Document[]> {
  const response = await apiClient.get<Document[]>(
    `/api/trips/${tripId}/documents`,
  );
  return response.data;
}

export async function uploadDocument(
  tripId: number,
  fileUri: string,
  fileName: string,
  mimeType: string,
): Promise<Document> {
  const formData = new FormData();
  formData.append('file', {
    uri: fileUri,
    name: fileName,
    type: mimeType,
  } as unknown as Blob);

  const response = await apiClient.post<Document>(
    `/api/trips/${tripId}/documents`,
    formData,
    {
      headers: { 'Content-Type': 'multipart/form-data' },
    },
  );
  return response.data;
}

export async function downloadDocumentUrl(documentId: number): Promise<string> {
  // Returns the full URL for downloading — the caller uses expo-file-system
  return `${apiClient.defaults.baseURL}/api/documents/${documentId}/download`;
}

export async function deleteDocument(documentId: number): Promise<void> {
  await apiClient.delete(`/api/documents/${documentId}`);
}
