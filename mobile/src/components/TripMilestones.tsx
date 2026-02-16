/**
 * TripMilestones — displays a progress checklist of milestones for a transport trip.
 *
 * Shows:
 * - Progress bar indicating completion percentage
 * - List of milestones with checkmarks and completion status
 * - Interactive toggles for admin/agent users
 * - Read-only view for parent/clinician users
 * - Reset button (admin only)
 */
import { useCallback, useEffect, useState } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, TouchableOpacity, Alert } from 'react-native';
import { format } from 'date-fns';
import { getMilestones, updateMilestone, resetMilestones } from '../api/milestones';
import { useTheme } from '../context/ThemeContext';
import { useAuth } from '../context/AuthContext';
import { useSocket } from '../context/SocketContext';
import { WS_EVENTS, MilestoneUpdatedPayload } from '../services/socketService';
import { spacing, radii, typography } from '../lib/theme';
import { Card } from './ui/Card';
import { Button } from './ui/Button';
import type { Milestone } from '../types';

interface TripMilestonesProps {
  tripId: number;
}

export default function TripMilestones({ tripId }: TripMilestonesProps) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const { socket, status: socketStatus } = useSocket();
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [updating, setUpdating] = useState<number | null>(null);

  const fetchMilestones = useCallback(async () => {
    try {
      setError(null);
      const data = await getMilestones(tripId);
      setMilestones(data);
    } catch (err: any) {
      setError(err?.response?.data?.detail ?? 'Failed to load milestones');
    } finally {
      setLoading(false);
    }
  }, [tripId]);

  useEffect(() => {
    fetchMilestones();
  }, [fetchMilestones]);

  // Listen for real-time milestone updates via WebSocket
  useEffect(() => {
    if (!socket || socketStatus !== 'connected') return;

    const handleMilestoneUpdated = (data: MilestoneUpdatedPayload) => {
      if (data.trip_id !== tripId) return;
      setMilestones((prev) =>
        prev.map((m) =>
          m.id === data.milestone_id
            ? {
                ...m,
                completed: data.completed,
                completed_at: data.completed_at,
                completed_by_id: data.completed_by_id,
              }
            : m,
        ),
      );
    };

    socket.on(WS_EVENTS.MILESTONE_UPDATED, handleMilestoneUpdated);
    return () => {
      socket.off(WS_EVENTS.MILESTONE_UPDATED, handleMilestoneUpdated);
    };
  }, [socket, socketStatus, tripId]);

  const handleToggleMilestone = async (milestone: Milestone) => {
    if (!user || (user.role !== 'admin' && user.role !== 'agent')) {
      return;
    }

    setUpdating(milestone.id);
    try {
      const updated = await updateMilestone(milestone.id, !milestone.completed);
      setMilestones((prev) => prev.map((m) => (m.id === milestone.id ? updated : m)));
    } catch (err: any) {
      Alert.alert('Error', err?.response?.data?.detail ?? 'Failed to update milestone');
    } finally {
      setUpdating(null);
    }
  };

  const handleResetAll = () => {
    Alert.alert(
      'Reset All Milestones',
      'Are you sure you want to reset all milestones? This will mark them all as incomplete.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Reset',
          style: 'destructive',
          onPress: async () => {
            try {
              await resetMilestones(tripId);
              await fetchMilestones();
            } catch (err: any) {
              Alert.alert('Error', err?.response?.data?.detail ?? 'Failed to reset milestones');
            }
          },
        },
      ],
    );
  };

  if (loading) {
    return (
      <Card>
        <ActivityIndicator size="small" color={colors.primary} />
      </Card>
    );
  }

  if (error || milestones.length === 0) {
    return (
      <Card>
        <Text style={[styles.errorText, { color: colors.textSecondary }]}>
          {error ?? 'No milestones available'}
        </Text>
        {error && <Button title="Retry" variant="ghost" size="sm" onPress={fetchMilestones} />}
      </Card>
    );
  }

  const completedCount = milestones.filter((m) => m.completed).length;
  const totalCount = milestones.length;
  const progressPercentage = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;
  const canEdit = user && (user.role === 'admin' || user.role === 'agent');
  const isAdmin = user?.role === 'admin';

  return (
    <Card>
      {/* Header */}
      <View style={styles.header}>
        <Text style={[styles.headerText, { color: colors.text }]}>Trip Progress</Text>
        <Text style={[styles.progressText, { color: colors.textSecondary }]}>
          {completedCount}/{totalCount} completed
        </Text>
      </View>

      {/* Progress bar */}
      <View style={[styles.progressBarContainer, { backgroundColor: colors.surfaceSecondary }]}>
        <View
          style={[
            styles.progressBarFill,
            { backgroundColor: colors.success, width: `${progressPercentage}%` },
          ]}
        />
      </View>

      {/* Milestones list */}
      <View style={styles.milestonesList}>
        {milestones.map((milestone) => (
          <TouchableOpacity
            key={milestone.id}
            style={styles.milestoneRow}
            onPress={() => handleToggleMilestone(milestone)}
            disabled={!canEdit || updating === milestone.id}
            activeOpacity={canEdit ? 0.7 : 1}
          >
            <View
              style={[
                styles.checkmarkCircle,
                {
                  borderColor: milestone.completed ? colors.success : colors.border,
                  backgroundColor: milestone.completed ? colors.success : 'transparent',
                },
              ]}
            >
              {milestone.completed && <Text style={styles.checkmarkIcon}>✓</Text>}
              {updating === milestone.id && (
                <ActivityIndicator size="small" color={colors.success} />
              )}
            </View>

            <View style={styles.milestoneInfo}>
              <Text
                style={[
                  styles.milestoneLabel,
                  { color: colors.text },
                  milestone.completed && styles.milestoneCompleted,
                ]}
              >
                {milestone.label}
              </Text>
              {milestone.description && (
                <Text style={[styles.milestoneDescription, { color: colors.textSecondary }]}>
                  {milestone.description}
                </Text>
              )}
              {milestone.completed && milestone.completed_at && (
                <Text style={[styles.completedAtText, { color: colors.textSecondary }]}>
                  Completed at {formatCompletedAt(milestone.completed_at)}
                </Text>
              )}
            </View>
          </TouchableOpacity>
        ))}
      </View>

      {/* Reset button (admin only) */}
      {isAdmin && (
        <View style={[styles.resetSection, { borderTopColor: colors.border }]}>
          <Button title="Reset All" variant="destructive" size="sm" onPress={handleResetAll} />
        </View>
      )}
    </Card>
  );
}

function formatCompletedAt(dateStr: string): string {
  try {
    const date = new Date(dateStr);
    if (isNaN(date.getTime())) return dateStr;
    return format(date, 'MMM d, h:mm a');
  } catch {
    return dateStr;
  }
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.sm + 4,
  },
  headerText: {
    ...typography.subheadline,
    fontWeight: '700',
  },
  progressText: {
    ...typography.caption,
    fontWeight: '500',
  },
  progressBarContainer: {
    height: 6,
    borderRadius: radii.sm / 2,
    overflow: 'hidden',
    marginBottom: spacing.md,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: radii.sm / 2,
  },
  milestonesList: {
    gap: spacing.sm + 4,
  },
  milestoneRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm + 4,
  },
  checkmarkCircle: {
    width: 28,
    height: 28,
    borderRadius: radii.full,
    borderWidth: 2,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 2,
  },
  checkmarkIcon: {
    color: '#ffffff',
    ...typography.subheadline,
    fontWeight: '700',
  },
  milestoneInfo: {
    flex: 1,
  },
  milestoneLabel: {
    ...typography.body,
    fontWeight: '600',
    marginBottom: 2,
  },
  milestoneCompleted: {
    opacity: 0.7,
  },
  milestoneDescription: {
    ...typography.caption,
  },
  completedAtText: {
    fontSize: 12,
    marginTop: spacing.xs,
    fontStyle: 'italic',
  },
  resetSection: {
    marginTop: spacing.md,
    paddingTop: 10,
    borderTopWidth: 1,
    alignItems: 'center',
  },
  errorText: {
    ...typography.caption,
    textAlign: 'center',
    paddingVertical: spacing.sm,
  },
});
