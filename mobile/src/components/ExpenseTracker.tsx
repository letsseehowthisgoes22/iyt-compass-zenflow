/**
 * ExpenseTracker — View, create, and delete expenses for a trip.
 *
 * Features:
 * - Displays expense summary with total and category breakdown
 * - Lists all expenses with vendor, amount, date, and category badge
 * - Admin and agent users can add new expenses via modal form
 * - Receipt photo capture via camera or photo library
 * - Admin can delete any expense, agents can delete their own
 * - Pull to refresh
 *
 * NOTE: Receipt images are stored as local file URIs (file://...) in image_url.
 * They are only viewable on the device that captured them. A server-side file
 * upload endpoint is needed to make receipts accessible cross-device.
 */
import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Modal,
  TextInput,
  ScrollView,
  Image,
} from 'react-native';
import { format } from 'date-fns';
import * as ImagePicker from 'expo-image-picker';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { getExpenses, createExpense, deleteExpense, getExpenseSummary } from '../api/expenses';
import type { Expense, ExpenseCreate, ExpenseCategory, ExpenseSummary } from '../types';

interface ExpenseTrackerProps {
  tripId: number;
}

const CATEGORY_COLORS: Record<ExpenseCategory, string> = {
  fuel: '#f59e0b',
  food: '#10b981',
  lodging: '#3b82f6',
  supplies: '#8b5cf6',
  other: '#64748b',
};

const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  fuel: 'Fuel',
  food: 'Food',
  lodging: 'Lodging',
  supplies: 'Supplies',
  other: 'Other',
};

export default function ExpenseTracker({ tripId }: ExpenseTrackerProps) {
  const { user } = useAuth();
  const { colors } = useTheme();

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [summary, setSummary] = useState<ExpenseSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  // Modal state
  const [modalVisible, setModalVisible] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [receiptUri, setReceiptUri] = useState<string | null>(null);
  const [formData, setFormData] = useState<ExpenseCreate>({
    vendor: '',
    amount: 0,
    date: format(new Date(), 'yyyy-MM-dd'),
    category: 'other',
    notes: '',
  });

  const fetchData = useCallback(async () => {
    try {
      setError(null);
      const [expensesData, summaryData] = await Promise.all([
        getExpenses(tripId),
        getExpenseSummary(tripId),
      ]);
      setExpenses(expensesData);
      setSummary(summaryData);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load expenses');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchData();
    setRefreshing(false);
  }, [fetchData]);

  const canAddExpense = useCallback((): boolean => {
    if (!user) return false;
    return user.role === 'admin' || user.role === 'agent';
  }, [user]);

  const canDelete = useCallback(
    (expense: Expense): boolean => {
      if (!user) return false;
      if (user.role === 'admin') return true;
      return expense.created_by_id === user.id;
    },
    [user],
  );

  const handleOpenModal = useCallback(() => {
    setFormData({
      vendor: '',
      amount: 0,
      date: format(new Date(), 'yyyy-MM-dd'),
      category: 'other',
      notes: '',
    });
    setReceiptUri(null);
    setModalVisible(true);
  }, []);

  const handleCloseModal = useCallback(() => {
    setModalVisible(false);
    setFormData({
      vendor: '',
      amount: 0,
      date: format(new Date(), 'yyyy-MM-dd'),
      category: 'other',
      notes: '',
    });
    setReceiptUri(null);
  }, []);

  const handleTakePhoto = useCallback(async () => {
    const { status } = await ImagePicker.requestCameraPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert('Permission Required', 'Camera access is needed to capture receipt photos.');
      return;
    }
    const result = await ImagePicker.launchCameraAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets[0]) {
      setReceiptUri(result.assets[0].uri);
    }
  }, []);

  const handlePickImage = useCallback(async () => {
    const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (status !== 'granted') {
      Alert.alert(
        'Permission Required',
        'Photo library access is needed to select receipt images.',
      );
      return;
    }
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      quality: 0.7,
      allowsEditing: true,
    });
    if (!result.canceled && result.assets[0]) {
      setReceiptUri(result.assets[0].uri);
    }
  }, []);

  const handleAddReceipt = useCallback(() => {
    Alert.alert('Add Receipt', 'Choose an option', [
      { text: 'Take Photo', onPress: handleTakePhoto },
      { text: 'Choose from Library', onPress: handlePickImage },
      { text: 'Cancel', style: 'cancel' },
    ]);
  }, [handleTakePhoto, handlePickImage]);

  const handleSubmit = useCallback(async () => {
    if (!formData.vendor.trim()) {
      Alert.alert('Validation Error', 'Vendor name is required.');
      return;
    }
    if (formData.amount <= 0) {
      Alert.alert('Validation Error', 'Amount must be greater than zero.');
      return;
    }
    if (!formData.date.trim()) {
      Alert.alert('Validation Error', 'Date is required.');
      return;
    }

    try {
      setSubmitting(true);
      const submitData: ExpenseCreate = {
        ...formData,
        ...(receiptUri ? { image_url: receiptUri } : {}),
      };
      const newExpense = await createExpense(tripId, submitData);
      setExpenses((prev) => [newExpense, ...prev]);

      // Refresh summary
      const summaryData = await getExpenseSummary(tripId);
      setSummary(summaryData);

      handleCloseModal();
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      Alert.alert('Create Failed', detail ?? 'Could not create the expense. Please try again.');
    } finally {
      setSubmitting(false);
    }
  }, [tripId, formData, receiptUri, handleCloseModal]);

  const handleDelete = useCallback(
    (expense: Expense) => {
      Alert.alert(
        'Delete Expense',
        `Are you sure you want to delete this expense from ${expense.vendor}?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                setDeletingId(expense.id);
                await deleteExpense(expense.id);
                setExpenses((prev) => prev.filter((e) => e.id !== expense.id));

                // Refresh summary
                const summaryData = await getExpenseSummary(tripId);
                setSummary(summaryData);
              } catch (err: any) {
                const detail = err?.response?.data?.detail;
                Alert.alert('Delete Failed', detail ?? 'Could not delete the expense.');
              } finally {
                setDeletingId(null);
              }
            },
          },
        ],
      );
    },
    [tripId],
  );

  const renderSummary = () => {
    if (!summary) return null;

    const categories: ExpenseCategory[] = ['fuel', 'food', 'lodging', 'supplies', 'other'];
    const categoriesWithValues = categories.filter((cat) => parseFloat(summary[cat]) > 0);

    return (
      <View
        style={[
          styles.summaryCard,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.summaryTitle, { color: colors.text }]}>Total Expenses</Text>
        <Text style={[styles.summaryTotal, { color: colors.primary }]}>
          ${parseFloat(summary.total).toFixed(2)}
        </Text>
        <Text style={[styles.summaryCount, { color: colors.textSecondary }]}>
          {summary.count} {summary.count === 1 ? 'expense' : 'expenses'}
        </Text>

        {categoriesWithValues.length > 0 && (
          <View style={styles.categoryBreakdown}>
            {categoriesWithValues.map((cat) => (
              <View
                key={cat}
                style={[styles.categoryPill, { backgroundColor: CATEGORY_COLORS[cat] }]}
              >
                <Text style={styles.categoryPillText}>
                  {CATEGORY_LABELS[cat]}: ${parseFloat(summary[cat]).toFixed(2)}
                </Text>
              </View>
            ))}
          </View>
        )}
      </View>
    );
  };

  const renderExpense = useCallback(
    ({ item }: { item: Expense }) => {
      const isDeleting = deletingId === item.id;

      return (
        <View
          style={[
            styles.expenseCard,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <View style={styles.expenseContent}>
            <View style={styles.expenseHeader}>
              <Text style={[styles.expenseVendor, { color: colors.text }]} numberOfLines={1}>
                {item.vendor}
              </Text>
              <Text style={[styles.expenseAmount, { color: colors.text }]}>
                ${parseFloat(item.amount).toFixed(2)}
              </Text>
            </View>

            <View style={styles.expenseFooter}>
              <View style={styles.expenseMeta}>
                <Text style={[styles.expenseDate, { color: colors.textSecondary }]}>
                  {format(new Date(item.date), 'MMM d, yyyy')}
                </Text>
                <View
                  style={[
                    styles.categoryBadge,
                    { backgroundColor: CATEGORY_COLORS[item.category] },
                  ]}
                >
                  <Text style={styles.categoryBadgeText}>{CATEGORY_LABELS[item.category]}</Text>
                </View>
              </View>

              {canDelete(item) && (
                <TouchableOpacity
                  style={[styles.deleteButton, { borderColor: colors.error }]}
                  onPress={() => handleDelete(item)}
                  disabled={isDeleting}
                >
                  {isDeleting ? (
                    <ActivityIndicator size="small" color={colors.error} />
                  ) : (
                    <Text style={[styles.deleteIcon, { color: colors.error }]}>×</Text>
                  )}
                </TouchableOpacity>
              )}
            </View>

            {item.notes && (
              <Text
                style={[styles.expenseNotes, { color: colors.textSecondary }]}
                numberOfLines={2}
              >
                {item.notes}
              </Text>
            )}

            {item.image_url && (
              <Image
                source={{ uri: item.image_url }}
                style={[styles.expenseReceiptThumb, { borderColor: colors.border }]}
                resizeMode="cover"
              />
            )}
          </View>
        </View>
      );
    },
    [deletingId, canDelete, handleDelete, colors],
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={fetchData}
        >
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        data={expenses}
        renderItem={renderExpense}
        keyExtractor={(item) => String(item.id)}
        ListHeaderComponent={renderSummary}
        contentContainerStyle={expenses.length === 0 ? styles.emptyList : styles.listContent}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>💰</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No expenses yet</Text>
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              Track fuel, food, lodging, and other trip expenses
            </Text>
          </View>
        }
      />

      {canAddExpense() && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: colors.primary }]}
          onPress={handleOpenModal}
        >
          <Text style={styles.fabIcon}>+</Text>
        </TouchableOpacity>
      )}

      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={handleCloseModal}
      >
        <View style={styles.modalOverlay}>
          <View
            style={[
              styles.modalContent,
              {
                backgroundColor: colors.surface,
                borderColor: colors.border,
              },
            ]}
          >
            <View style={styles.modalHeader}>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Add Expense</Text>
              <TouchableOpacity onPress={handleCloseModal}>
                <Text style={[styles.modalClose, { color: colors.textSecondary }]}>×</Text>
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalForm}>
              <View style={styles.formField}>
                <Text style={[styles.formLabel, { color: colors.text }]}>Vendor *</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  placeholder="e.g., Shell Gas Station"
                  placeholderTextColor={colors.textSecondary}
                  value={formData.vendor}
                  onChangeText={(text) => setFormData((prev) => ({ ...prev, vendor: text }))}
                />
              </View>

              <View style={styles.formField}>
                <Text style={[styles.formLabel, { color: colors.text }]}>Amount *</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  placeholder="0.00"
                  placeholderTextColor={colors.textSecondary}
                  value={formData.amount > 0 ? String(formData.amount) : ''}
                  onChangeText={(text) => {
                    const num = parseFloat(text) || 0;
                    setFormData((prev) => ({ ...prev, amount: num }));
                  }}
                  keyboardType="decimal-pad"
                />
              </View>

              <View style={styles.formField}>
                <Text style={[styles.formLabel, { color: colors.text }]}>Date (YYYY-MM-DD) *</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  placeholder="YYYY-MM-DD"
                  placeholderTextColor={colors.textSecondary}
                  value={formData.date}
                  onChangeText={(text) => setFormData((prev) => ({ ...prev, date: text }))}
                />
              </View>

              <View style={styles.formField}>
                <Text style={[styles.formLabel, { color: colors.text }]}>Category *</Text>
                <View style={styles.categoryPicker}>
                  {(['fuel', 'food', 'lodging', 'supplies', 'other'] as ExpenseCategory[]).map(
                    (cat) => (
                      <TouchableOpacity
                        key={cat}
                        style={[
                          styles.categoryOption,
                          {
                            backgroundColor:
                              formData.category === cat ? CATEGORY_COLORS[cat] : colors.background,
                            borderColor:
                              formData.category === cat ? CATEGORY_COLORS[cat] : colors.border,
                          },
                        ]}
                        onPress={() => setFormData((prev) => ({ ...prev, category: cat }))}
                      >
                        <Text
                          style={[
                            styles.categoryOptionText,
                            {
                              color: formData.category === cat ? '#ffffff' : colors.text,
                            },
                          ]}
                        >
                          {CATEGORY_LABELS[cat]}
                        </Text>
                      </TouchableOpacity>
                    ),
                  )}
                </View>
              </View>

              <View style={styles.formField}>
                <Text style={[styles.formLabel, { color: colors.text }]}>Notes (optional)</Text>
                <TextInput
                  style={[
                    styles.formInput,
                    styles.formTextArea,
                    {
                      backgroundColor: colors.background,
                      borderColor: colors.border,
                      color: colors.text,
                    },
                  ]}
                  placeholder="Additional details..."
                  placeholderTextColor={colors.textSecondary}
                  value={formData.notes}
                  onChangeText={(text) => setFormData((prev) => ({ ...prev, notes: text }))}
                  multiline
                  numberOfLines={3}
                />
              </View>

              <View style={styles.formField}>
                <Text style={[styles.formLabel, { color: colors.text }]}>Receipt (optional)</Text>
                {receiptUri ? (
                  <View style={styles.receiptPreviewContainer}>
                    <Image
                      source={{ uri: receiptUri }}
                      style={styles.receiptPreview}
                      resizeMode="cover"
                    />
                    <View style={styles.receiptActions}>
                      <TouchableOpacity
                        style={[styles.receiptActionButton, { backgroundColor: colors.primary }]}
                        onPress={handleAddReceipt}
                      >
                        <Text style={styles.receiptActionText}>Replace</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[styles.receiptActionButton, { backgroundColor: colors.error }]}
                        onPress={() => setReceiptUri(null)}
                      >
                        <Text style={styles.receiptActionText}>Remove</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <TouchableOpacity
                    style={[
                      styles.receiptButton,
                      {
                        backgroundColor: colors.background,
                        borderColor: colors.border,
                      },
                    ]}
                    onPress={handleAddReceipt}
                  >
                    <Text style={styles.receiptButtonIcon}>📷</Text>
                    <Text style={[styles.receiptButtonText, { color: colors.textSecondary }]}>
                      Add receipt photo
                    </Text>
                  </TouchableOpacity>
                )}
              </View>
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.modalButtonCancel,
                  { borderColor: colors.border },
                ]}
                onPress={handleCloseModal}
                disabled={submitting}
              >
                <Text style={[styles.modalButtonText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[
                  styles.modalButton,
                  styles.modalButtonSubmit,
                  { backgroundColor: colors.primary },
                  submitting && styles.modalButtonDisabled,
                ]}
                onPress={handleSubmit}
                disabled={submitting}
              >
                {submitting ? (
                  <ActivityIndicator size="small" color="#ffffff" />
                ) : (
                  <Text style={styles.modalButtonTextSubmit}>Add Expense</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  errorText: {
    fontSize: 16,
    textAlign: 'center',
    marginBottom: 16,
  },
  retryButton: {
    paddingHorizontal: 24,
    paddingVertical: 10,
    borderRadius: 8,
  },
  retryButtonText: {
    color: '#ffffff',
    fontWeight: '600',
    fontSize: 15,
  },

  // List
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 100,
  },
  emptyList: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 16,
  },
  emptyContainer: {
    alignItems: 'center',
    padding: 32,
  },
  emptyIcon: {
    fontSize: 40,
    marginBottom: 12,
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 4,
  },
  emptySubtext: {
    fontSize: 14,
    textAlign: 'center',
    lineHeight: 20,
  },

  // Summary card
  summaryCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 8,
  },
  summaryTotal: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 4,
  },
  summaryCount: {
    fontSize: 13,
    marginBottom: 12,
  },
  categoryBreakdown: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  categoryPill: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 12,
  },
  categoryPillText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '600',
  },

  // Expense card
  expenseCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
  },
  expenseContent: {
    gap: 8,
  },
  expenseHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expenseVendor: {
    fontSize: 15,
    fontWeight: '600',
    flex: 1,
    marginRight: 12,
  },
  expenseAmount: {
    fontSize: 15,
    fontWeight: '700',
  },
  expenseFooter: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  expenseMeta: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flex: 1,
  },
  expenseDate: {
    fontSize: 13,
  },
  categoryBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  categoryBadgeText: {
    color: '#ffffff',
    fontSize: 11,
    fontWeight: '600',
  },
  expenseNotes: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 4,
  },
  deleteButton: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    backgroundColor: '#FEF2F2',
  },
  deleteIcon: {
    fontSize: 20,
    fontWeight: '700',
  },

  // FAB
  fab: {
    position: 'absolute',
    bottom: 24,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 8,
  },
  fabIcon: {
    color: '#ffffff',
    fontSize: 28,
    fontWeight: '600',
  },

  // Modal
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    borderWidth: 1,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E7EB',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '700',
  },
  modalClose: {
    fontSize: 32,
    fontWeight: '300',
  },
  modalForm: {
    padding: 20,
  },
  formField: {
    marginBottom: 20,
  },
  formLabel: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 8,
  },
  formInput: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  formTextArea: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  categoryPicker: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  categoryOption: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
  },
  categoryOptionText: {
    fontSize: 14,
    fontWeight: '600',
  },
  modalActions: {
    flexDirection: 'row',
    padding: 20,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#E5E7EB',
  },
  modalButton: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonCancel: {
    borderWidth: 1,
  },
  modalButtonSubmit: {
    minHeight: 44,
  },
  modalButtonDisabled: {
    opacity: 0.7,
  },
  modalButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  modalButtonTextSubmit: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },

  // Receipt photo
  receiptButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 8,
    paddingVertical: 16,
    gap: 8,
  },
  receiptButtonIcon: {
    fontSize: 20,
  },
  receiptButtonText: {
    fontSize: 14,
    fontWeight: '500',
  },
  receiptPreviewContainer: {
    alignItems: 'center',
    gap: 10,
  },
  receiptPreview: {
    width: '100%',
    height: 180,
    borderRadius: 8,
  },
  receiptActions: {
    flexDirection: 'row',
    gap: 10,
  },
  receiptActionButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 6,
  },
  receiptActionText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '600',
  },
  expenseReceiptThumb: {
    width: 60,
    height: 60,
    borderRadius: 6,
    borderWidth: 1,
    marginTop: 4,
  },
});
