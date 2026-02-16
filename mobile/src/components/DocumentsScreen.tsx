/**
 * DocumentsScreen — View, upload, download, and delete trip documents.
 *
 * Features:
 * - Lists all documents for a trip from the REST API
 * - Upload via expo-document-picker (multipart form POST)
 * - Download via expo-file-system + open with expo-sharing
 * - Delete (admin or uploader only)
 * - Upload progress display
 * - Pull to refresh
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
} from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { File as FSFile, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import * as SecureStore from 'expo-secure-store';
import { format } from 'date-fns';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import {
  getTripDocuments,
  uploadDocument,
  downloadDocumentUrl,
  deleteDocument,
} from '../api/documents';
import { STORAGE_KEYS } from '../constants';
import type { Document } from '../types';

interface DocumentsScreenProps {
  tripId: number;
}

function formatFileSize(bytes: number | null): string {
  if (bytes == null || bytes === 0) return '--';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function DocumentsScreen({ tripId }: DocumentsScreenProps) {
  const { user } = useAuth();
  const { colors } = useTheme();

  const [documents, setDocuments] = useState<Document[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const fetchDocuments = useCallback(async () => {
    try {
      setError(null);
      const data = await getTripDocuments(tripId);
      setDocuments(data);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load documents');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    fetchDocuments();
  }, [fetchDocuments]);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await fetchDocuments();
    setRefreshing(false);
  }, [fetchDocuments]);

  const handleUpload = useCallback(async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: [
          'application/pdf',
          'image/jpeg',
          'image/png',
          'application/msword',
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        ],
        copyToCacheDirectory: true,
      });

      if (result.canceled || !result.assets || result.assets.length === 0) {
        return;
      }

      const asset = result.assets[0];
      const fileUri = asset.uri;
      const fileName = asset.name ?? 'document';
      const mimeType = asset.mimeType ?? 'application/octet-stream';

      // Check file size client-side (10 MB max matches backend)
      if (asset.size && asset.size > 10 * 1024 * 1024) {
        Alert.alert('File Too Large', 'Maximum file size is 10 MB.');
        return;
      }

      setUploading(true);

      const doc = await uploadDocument(tripId, fileUri, fileName, mimeType);
      setDocuments((prev) => [doc, ...prev]);
    } catch (err: any) {
      const detail = err?.response?.data?.detail;
      Alert.alert('Upload Failed', detail ?? 'Could not upload the document. Please try again.');
    } finally {
      setUploading(false);
    }
  }, [tripId]);

  const handleDownload = useCallback(
    async (doc: Document) => {
      try {
        setDownloadingId(doc.id);

        const url = await downloadDocumentUrl(doc.id);
        const token = await SecureStore.getItemAsync(STORAGE_KEYS.AUTH_TOKEN);

        const destination = new FSFile(Paths.cache, doc.filename);

        const downloadedFile = await FSFile.downloadFileAsync(url, destination, {
          headers: token ? { Authorization: `Bearer ${token}` } : undefined,
          idempotent: true,
        });

        const sharingAvailable = await Sharing.isAvailableAsync();
        if (sharingAvailable) {
          await Sharing.shareAsync(downloadedFile.uri, {
            mimeType: doc.file_type ?? 'application/octet-stream',
            dialogTitle: doc.filename,
          });
        } else {
          Alert.alert('Downloaded', 'File saved successfully.');
        }
      } catch (err: any) {
        Alert.alert('Download Failed', 'Could not download the document. Please try again.');
      } finally {
        setDownloadingId(null);
      }
    },
    [],
  );

  const handleDelete = useCallback(
    (doc: Document) => {
      Alert.alert(
        'Delete Document',
        `Are you sure you want to delete "${doc.filename}"?`,
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Delete',
            style: 'destructive',
            onPress: async () => {
              try {
                setDeletingId(doc.id);
                await deleteDocument(doc.id);
                setDocuments((prev) => prev.filter((d) => d.id !== doc.id));
              } catch (err: any) {
                const detail = err?.response?.data?.detail;
                Alert.alert(
                  'Delete Failed',
                  detail ?? 'Could not delete the document.',
                );
              } finally {
                setDeletingId(null);
              }
            },
          },
        ],
      );
    },
    [],
  );

  const canDelete = useCallback(
    (doc: Document): boolean => {
      if (!user) return false;
      if (user.role === 'admin') return true;
      return doc.uploaded_by_id === user.id;
    },
    [user],
  );

  const renderDocument = useCallback(
    ({ item }: { item: Document }) => {
      const isDownloading = downloadingId === item.id;
      const isDeleting = deletingId === item.id;

      return (
        <View style={[styles.docCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.docInfo}>
            <Text style={[styles.docFilename, { color: colors.text }]} numberOfLines={2}>
              {item.filename}
            </Text>
            <View style={styles.docMeta}>
              {item.uploader_name && (
                <Text style={[styles.docMetaText, { color: colors.textSecondary }]}>{item.uploader_name}</Text>
              )}
              <Text style={[styles.docMetaText, { color: colors.textSecondary }]}>
                {format(new Date(item.uploaded_at), 'MMM d, yyyy')}
              </Text>
              <Text style={[styles.docMetaText, { color: colors.textSecondary }]}>
                {formatFileSize(item.file_size)}
              </Text>
            </View>
          </View>

          <View style={styles.docActions}>
            <TouchableOpacity
              style={[styles.docActionButton, { backgroundColor: colors.background, borderColor: colors.border }]}
              onPress={() => handleDownload(item)}
              disabled={isDownloading}
            >
              {isDownloading ? (
                <ActivityIndicator size="small" color={colors.accent} />
              ) : (
                <Text style={[styles.docActionIcon, { color: colors.accent }]}>↓</Text>
              )}
            </TouchableOpacity>

            {canDelete(item) && (
              <TouchableOpacity
                style={[styles.docActionButton, styles.deleteButton, { borderColor: colors.error }]}
                onPress={() => handleDelete(item)}
                disabled={isDeleting}
              >
                {isDeleting ? (
                  <ActivityIndicator size="small" color={colors.error} />
                ) : (
                  <Text style={[styles.docActionIcon, styles.deleteIcon, { color: colors.error }]}>
                    ×
                  </Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      );
    },
    [downloadingId, deletingId, canDelete, handleDownload, handleDelete],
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
        <TouchableOpacity style={[styles.retryButton, { backgroundColor: colors.primary }]} onPress={fetchDocuments}>
          <Text style={styles.retryButtonText}>Retry</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Upload bar */}
      <View style={styles.uploadBar}>
        <TouchableOpacity
          style={[styles.uploadButton, { backgroundColor: colors.accent }, uploading && styles.uploadButtonDisabled]}
          onPress={handleUpload}
          disabled={uploading}
        >
          {uploading ? (
            <>
              <ActivityIndicator
                size="small"
                color="#ffffff"
                style={styles.uploadSpinner}
              />
              <Text style={styles.uploadButtonText}>Uploading...</Text>
            </>
          ) : (
            <>
              <Text style={styles.uploadButtonIcon}>+</Text>
              <Text style={styles.uploadButtonText}>Upload Document</Text>
            </>
          )}
        </TouchableOpacity>
        <Text style={[styles.uploadHint, { color: colors.textSecondary }]}>
          PDF, JPG, PNG, DOCX — max 10 MB
        </Text>
      </View>

      {/* Document list */}
      <FlatList
        data={documents}
        renderItem={renderDocument}
        keyExtractor={(item) => String(item.id)}
        contentContainerStyle={
          documents.length === 0 ? styles.emptyList : styles.listContent
        }
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={colors.primary}
          />
        }
        ListEmptyComponent={
          <View style={styles.emptyContainer}>
            <Text style={styles.emptyIcon}>📄</Text>
            <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No documents yet</Text>
            <Text style={[styles.emptySubtext, { color: colors.textSecondary }]}>
              Upload consent forms, contracts, or other trip documents
            </Text>
          </View>
        }
      />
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

  // Upload bar
  uploadBar: {
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 8,
  },
  uploadButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 10,
    paddingVertical: 12,
  },
  uploadButtonDisabled: {
    opacity: 0.7,
  },
  uploadSpinner: {
    marginRight: 8,
  },
  uploadButtonIcon: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: '600',
    marginRight: 8,
  },
  uploadButtonText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  uploadHint: {
    fontSize: 12,
    textAlign: 'center',
    marginTop: 6,
  },

  // Document list
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 32,
  },
  emptyList: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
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

  // Document card
  docCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    padding: 14,
    marginTop: 10,
    borderWidth: 1,
  },
  docInfo: {
    flex: 1,
    marginRight: 12,
  },
  docFilename: {
    fontSize: 15,
    fontWeight: '600',
    marginBottom: 4,
  },
  docMeta: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  docMetaText: {
    fontSize: 12,
  },

  // Document actions
  docActions: {
    flexDirection: 'row',
    gap: 8,
  },
  docActionButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
  },
  docActionIcon: {
    fontSize: 18,
    fontWeight: '700',
  },
  deleteButton: {
    backgroundColor: '#FEF2F2',
  },
  deleteIcon: {
    fontSize: 22,
  },
});
