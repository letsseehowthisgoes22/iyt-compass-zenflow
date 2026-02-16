import axios from 'axios';
import apiClient from './client';
import { LoginResponse, User } from '../types';

export async function login(
  email: string,
  password: string,
): Promise<LoginResponse> {
  try {
    const response = await apiClient.post<LoginResponse>('/api/auth/login', {
      email,
      password,
    });
    return response.data;
  } catch (error: unknown) {
    if (axios.isAxiosError(error) && error.response?.data?.detail) {
      throw new Error(error.response.data.detail);
    }
    if (axios.isAxiosError(error) && !error.response) {
      throw new Error('Unable to connect to server. Please check your connection.');
    }
    throw new Error('Login failed. Please try again.');
  }
}

export async function getMe(): Promise<User> {
  const response = await apiClient.get<User>('/api/auth/me');
  return response.data;
}

export async function logout(): Promise<void> {
  await apiClient.post('/api/auth/logout');
}
