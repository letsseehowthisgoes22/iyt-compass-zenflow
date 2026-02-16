import api from './client';
import { Expense, ExpenseCreate, ExpenseUpdate, ExpenseSummary } from '@/types';

export const getExpenses = async (tripId: number): Promise<Expense[]> => {
  const response = await api.get(`/api/trips/${tripId}/expenses`);
  return response.data;
};

export const createExpense = async (tripId: number, data: ExpenseCreate): Promise<Expense> => {
  const response = await api.post(`/api/trips/${tripId}/expenses`, data);
  return response.data;
};

export const updateExpense = async (
  expenseId: number,
  data: ExpenseUpdate,
): Promise<Expense> => {
  const response = await api.put(`/api/expenses/${expenseId}`, data);
  return response.data;
};

export const deleteExpense = async (expenseId: number): Promise<void> => {
  await api.delete(`/api/expenses/${expenseId}`);
};

export const getExpenseSummary = async (tripId: number): Promise<ExpenseSummary> => {
  const response = await api.get(`/api/trips/${tripId}/expenses/summary`);
  return response.data;
};
