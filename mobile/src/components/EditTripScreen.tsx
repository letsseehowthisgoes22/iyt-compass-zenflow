import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TextInput,
  TouchableOpacity,
  ScrollView,
  ActivityIndicator,
  Alert,
  Platform,
} from 'react-native';
import DateTimePicker, {
  DateTimePickerEvent,
} from '@react-native-community/datetimepicker';
import { format } from 'date-fns';
import { getTrip, updateTrip, getUsersByRole } from '../api/trips';
import { useTheme, TRIP_STATUS_COLORS } from '../context/ThemeContext';
import AddressInput, { AddressResult } from './AddressInput';
import type { Trip, TripStatus, TripUpdate, TransportMode, User } from '../types';

interface EditTripScreenProps {
  tripId: number;
  onSaved: () => void;
  onCancel: () => void;
}

const STATUS_OPTIONS: TripStatus[] = [
  'scheduled',
  'in_progress',
  'completed',
  'cancelled',
];

const STATUS_LABELS: Record<TripStatus, string> = {
  scheduled: 'Scheduled',
  in_progress: 'In Progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export default function EditTripScreen({
  tripId,
  onSaved,
  onCancel,
}: EditTripScreenProps) {
  const { colors } = useTheme();
  const [trip, setTrip] = useState<Trip | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Form fields
  const [clientName, setClientName] = useState('');
  const [pickupLocation, setPickupLocation] = useState('');
  const [dropoffLocation, setDropoffLocation] = useState('');
  const [pickupLat, setPickupLat] = useState<number | null>(null);
  const [pickupLng, setPickupLng] = useState<number | null>(null);
  const [dropoffLat, setDropoffLat] = useState<number | null>(null);
  const [dropoffLng, setDropoffLng] = useState<number | null>(null);
  const [scheduledStart, setScheduledStart] = useState(new Date());
  const [scheduledEnd, setScheduledEnd] = useState<Date | null>(null);
  const [status, setStatus] = useState<TripStatus>('scheduled');
  const [transportMode, setTransportMode] = useState<TransportMode>('ground');
  const [flightNumber, setFlightNumber] = useState('');
  const [airline, setAirline] = useState('');
  const [clinicianName, setClinicianName] = useState('');
  const [clinicianPhone, setClinicianPhone] = useState('');
  const [clinicianEmail, setClinicianEmail] = useState('');
  const [additionalInfo, setAdditionalInfo] = useState('');

  // User assignment
  const [agents, setAgents] = useState<User[]>([]);
  const [parents, setParents] = useState<User[]>([]);
  const [clinicians, setClinicians] = useState<User[]>([]);
  const [selectedAgentId, setSelectedAgentId] = useState<number | null>(null);
  const [selectedParentId, setSelectedParentId] = useState<number | null>(null);
  const [selectedClinicianId, setSelectedClinicianId] = useState<number | null>(
    null,
  );

  // Date picker state
  const [showStartPicker, setShowStartPicker] = useState(false);
  const [showStartTimePicker, setShowStartTimePicker] = useState(false);
  const [showEndPicker, setShowEndPicker] = useState(false);
  const [showEndTimePicker, setShowEndTimePicker] = useState(false);

  // UI state
  const [submitting, setSubmitting] = useState(false);
  const [loadingUsers, setLoadingUsers] = useState(true);

  // Load trip data and users
  useEffect(() => {
    (async () => {
      try {
        const [tripData, agentList, parentList, clinicianList] =
          await Promise.all([
            getTrip(tripId),
            getUsersByRole('agent'),
            getUsersByRole('parent'),
            getUsersByRole('clinician'),
          ]);

        setTrip(tripData);
        setAgents(agentList);
        setParents(parentList);
        setClinicians(clinicianList);

        // Pre-fill form
        setClientName(tripData.client_name);
        setPickupLocation(tripData.pickup_location);
        setDropoffLocation(tripData.dropoff_location);
        setPickupLat(tripData.pickup_lat);
        setPickupLng(tripData.pickup_lng);
        setDropoffLat(tripData.dropoff_lat);
        setDropoffLng(tripData.dropoff_lng);
        setScheduledStart(new Date(tripData.scheduled_start));
        setScheduledEnd(
          tripData.scheduled_end ? new Date(tripData.scheduled_end) : null,
        );
        setStatus(tripData.status);
        setTransportMode(tripData.transport_mode);
        setFlightNumber(tripData.flight_number ?? '');
        setAirline(tripData.airline ?? '');
        setClinicianName(tripData.clinician_name ?? '');
        setClinicianPhone(tripData.clinician_phone ?? '');
        setClinicianEmail(tripData.clinician_email ?? '');
        setAdditionalInfo(tripData.additional_info ?? '');
        setSelectedAgentId(tripData.assigned_agent_id);
        setSelectedParentId(tripData.assigned_parent_id);
        setSelectedClinicianId(tripData.assigned_clinician_id);
      } catch (err: any) {
        setError(err?.response?.data?.detail ?? 'Failed to load trip');
      } finally {
        setLoading(false);
        setLoadingUsers(false);
      }
    })();
  }, [tripId]);

  const handleStartDateChange = useCallback(
    (_event: DateTimePickerEvent, date?: Date) => {
      if (Platform.OS === 'android') {
        setShowStartPicker(false);
        if (date) {
          setScheduledStart(date);
          setShowStartTimePicker(true);
        }
      } else if (date) {
        setScheduledStart(date);
      }
    },
    [],
  );

  const handleStartTimeChange = useCallback(
    (_event: DateTimePickerEvent, date?: Date) => {
      if (Platform.OS === 'android') {
        setShowStartTimePicker(false);
      }
      if (date) {
        setScheduledStart(date);
      }
    },
    [],
  );

  const handleEndDateChange = useCallback(
    (_event: DateTimePickerEvent, date?: Date) => {
      if (Platform.OS === 'android') {
        setShowEndPicker(false);
        if (date) {
          setScheduledEnd(date);
          setShowEndTimePicker(true);
        }
      } else if (date) {
        setScheduledEnd(date);
      }
    },
    [],
  );

  const handleEndTimeChange = useCallback(
    (_event: DateTimePickerEvent, date?: Date) => {
      if (Platform.OS === 'android') {
        setShowEndTimePicker(false);
      }
      if (date) {
        setScheduledEnd(date);
      }
    },
    [],
  );

  const validate = (): string | null => {
    if (!clientName.trim()) return 'Client name is required';
    if (!pickupLocation.trim()) return 'Pickup location is required';
    if (!dropoffLocation.trim()) return 'Drop-off location is required';
    return null;
  };

  const handleSubmit = useCallback(async () => {
    const validationError = validate();
    if (validationError) {
      Alert.alert('Validation Error', validationError);
      return;
    }

    setSubmitting(true);
    try {
      const updates: TripUpdate = {
        client_name: clientName.trim(),
        pickup_location: pickupLocation.trim(),
        dropoff_location: dropoffLocation.trim(),
        pickup_lat: pickupLat,
        pickup_lng: pickupLng,
        dropoff_lat: dropoffLat,
        dropoff_lng: dropoffLng,
        scheduled_start: scheduledStart.toISOString(),
        scheduled_end: scheduledEnd ? scheduledEnd.toISOString() : null,
        status,
        transport_mode: transportMode,
        flight_number: transportMode === 'flight' ? flightNumber.trim() || null : null,
        airline: transportMode === 'flight' ? airline.trim() || null : null,
        assigned_agent_id: selectedAgentId,
        assigned_parent_id: selectedParentId,
        assigned_clinician_id: selectedClinicianId,
        clinician_name: clinicianName.trim() || null,
        clinician_phone: clinicianPhone.trim() || null,
        clinician_email: clinicianEmail.trim() || null,
        additional_info: additionalInfo.trim() || null,
      };

      await updateTrip(tripId, updates);
      Alert.alert('Success', 'Trip updated successfully', [
        { text: 'OK', onPress: onSaved },
      ]);
    } catch (err: any) {
      Alert.alert(
        'Error',
        err?.response?.data?.detail ?? 'Failed to update trip',
      );
    } finally {
      setSubmitting(false);
    }
  }, [
    tripId,
    clientName,
    pickupLocation,
    dropoffLocation,
    pickupLat,
    pickupLng,
    dropoffLat,
    dropoffLng,
    scheduledStart,
    scheduledEnd,
    status,
    transportMode,
    flightNumber,
    airline,
    selectedAgentId,
    selectedParentId,
    selectedClinicianId,
    clinicianName,
    clinicianPhone,
    clinicianEmail,
    additionalInfo,
    onSaved,
  ]);

  const renderUserPicker = (
    label: string,
    users: User[],
    selectedId: number | null,
    onSelect: (id: number | null) => void,
  ) => (
    <View style={styles.fieldGroup}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {label}
      </Text>
      <View style={styles.pickerRow}>
        <TouchableOpacity
          style={[
            styles.pickerOption,
            {
              backgroundColor:
                selectedId === null ? colors.primary : colors.background,
              borderColor: selectedId === null ? colors.primary : colors.border,
            },
          ]}
          onPress={() => onSelect(null)}
        >
          <Text
            style={[
              styles.pickerOptionText,
              {
                color: selectedId === null ? '#ffffff' : colors.text,
                fontWeight: selectedId === null ? '600' : '400',
              },
            ]}
          >
            None
          </Text>
        </TouchableOpacity>
        {users.map((u) => (
          <TouchableOpacity
            key={u.id}
            style={[
              styles.pickerOption,
              {
                backgroundColor:
                  selectedId === u.id ? colors.primary : colors.background,
                borderColor:
                  selectedId === u.id ? colors.primary : colors.border,
              },
            ]}
            onPress={() => onSelect(u.id)}
          >
            <Text
              style={[
                styles.pickerOptionText,
                {
                  color: selectedId === u.id ? '#ffffff' : colors.text,
                  fontWeight: selectedId === u.id ? '600' : '400',
                },
              ]}
              numberOfLines={1}
            >
              {u.first_name ?? ''} {u.last_name ?? ''}{' '}
              {!u.first_name && !u.last_name ? u.email : ''}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );

  if (loading) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (error || !trip) {
    return (
      <View style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={[styles.errorText, { color: colors.error }]}>
          {error ?? 'Trip not found'}
        </Text>
        <TouchableOpacity
          style={[styles.retryButton, { backgroundColor: colors.primary }]}
          onPress={onCancel}
        >
          <Text style={styles.retryButtonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <ScrollView
      style={[styles.container, { backgroundColor: colors.background }]}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={[styles.heading, { color: colors.text }]}>Edit Trip</Text>

      {/* Trip Status */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Status
        </Text>
        <View style={styles.statusRow}>
          {STATUS_OPTIONS.map((s) => (
            <TouchableOpacity
              key={s}
              style={[
                styles.statusOption,
                {
                  backgroundColor:
                    status === s ? TRIP_STATUS_COLORS[s] : colors.background,
                  borderColor:
                    status === s ? TRIP_STATUS_COLORS[s] : colors.border,
                },
              ]}
              onPress={() => setStatus(s)}
            >
              <Text
                style={[
                  styles.statusOptionText,
                  { color: status === s ? '#ffffff' : colors.text },
                ]}
              >
                {STATUS_LABELS[s]}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      </View>

      {/* Client Information */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Client Information
        </Text>
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Client Name *
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={clientName}
            onChangeText={setClientName}
            placeholder="Enter client name"
            placeholderTextColor={colors.textSecondary}
          />
        </View>
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Additional Info
          </Text>
          <TextInput
            style={[
              styles.input,
              styles.multilineInput,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={additionalInfo}
            onChangeText={setAdditionalInfo}
            placeholder="Notes, special considerations..."
            placeholderTextColor={colors.textSecondary}
            multiline
            numberOfLines={3}
          />
        </View>
      </View>

      {/* Route */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Route
        </Text>
        <AddressInput
          label="Pickup Location *"
          placeholder="Enter pickup address"
          value={pickupLocation}
          onAddressSelect={(result: AddressResult) => {
            setPickupLocation(result.address);
            setPickupLat(result.lat);
            setPickupLng(result.lng);
          }}
          onClear={() => {
            setPickupLocation('');
            setPickupLat(null);
            setPickupLng(null);
          }}
        />
        <AddressInput
          label="Drop-off Location *"
          placeholder="Enter drop-off address"
          value={dropoffLocation}
          onAddressSelect={(result: AddressResult) => {
            setDropoffLocation(result.address);
            setDropoffLat(result.lat);
            setDropoffLng(result.lng);
          }}
          onClear={() => {
            setDropoffLocation('');
            setDropoffLat(null);
            setDropoffLng(null);
          }}
        />
      </View>

      {/* Schedule */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Schedule
        </Text>

        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Scheduled Start *
          </Text>
          <TouchableOpacity
            style={[
              styles.dateButton,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
              },
            ]}
            onPress={() => setShowStartPicker(true)}
          >
            <Text style={[styles.dateButtonText, { color: colors.text }]}>
              {format(scheduledStart, 'MMM d, yyyy h:mm a')}
            </Text>
          </TouchableOpacity>
          {showStartPicker && (
            <DateTimePicker
              value={scheduledStart}
              mode={Platform.OS === 'android' ? 'date' : 'datetime'}
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={handleStartDateChange}
            />
          )}
          {Platform.OS === 'ios' && showStartPicker && (
            <TouchableOpacity
              style={styles.pickerDone}
              onPress={() => setShowStartPicker(false)}
            >
              <Text style={[styles.pickerDoneText, { color: colors.primary }]}>
                Done
              </Text>
            </TouchableOpacity>
          )}
          {showStartTimePicker && Platform.OS === 'android' && (
            <DateTimePicker
              value={scheduledStart}
              mode="time"
              display="default"
              onChange={handleStartTimeChange}
            />
          )}
        </View>

        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Scheduled End (Optional)
          </Text>
          <TouchableOpacity
            style={[
              styles.dateButton,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
              },
            ]}
            onPress={() => {
              if (!scheduledEnd) setScheduledEnd(new Date());
              setShowEndPicker(true);
            }}
          >
            <Text style={[styles.dateButtonText, { color: colors.text }]}>
              {scheduledEnd
                ? format(scheduledEnd, 'MMM d, yyyy h:mm a')
                : 'Tap to set end date'}
            </Text>
          </TouchableOpacity>
          {scheduledEnd && (
            <TouchableOpacity
              onPress={() => {
                setScheduledEnd(null);
                setShowEndPicker(false);
              }}
            >
              <Text style={[styles.clearDate, { color: colors.error }]}>
                Clear end date
              </Text>
            </TouchableOpacity>
          )}
          {showEndPicker && scheduledEnd && (
            <DateTimePicker
              value={scheduledEnd}
              mode={Platform.OS === 'android' ? 'date' : 'datetime'}
              display={Platform.OS === 'ios' ? 'spinner' : 'default'}
              onChange={handleEndDateChange}
              minimumDate={scheduledStart}
            />
          )}
          {Platform.OS === 'ios' && showEndPicker && (
            <TouchableOpacity
              style={styles.pickerDone}
              onPress={() => setShowEndPicker(false)}
            >
              <Text style={[styles.pickerDoneText, { color: colors.primary }]}>
                Done
              </Text>
            </TouchableOpacity>
          )}
          {showEndTimePicker && Platform.OS === 'android' && scheduledEnd && (
            <DateTimePicker
              value={scheduledEnd}
              mode="time"
              display="default"
              onChange={handleEndTimeChange}
            />
          )}
        </View>
      </View>

      {/* Transport Mode */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Transport Mode
        </Text>
        <View style={styles.modeRow}>
          <TouchableOpacity
            style={[
              styles.modeOption,
              { backgroundColor: colors.background, borderColor: colors.border },
              transportMode === 'ground' && { backgroundColor: colors.primary, borderColor: colors.primary },
            ]}
            onPress={() => setTransportMode('ground')}
          >
            <Text style={[styles.modeLabel, { color: transportMode === 'ground' ? '#ffffff' : colors.text, fontWeight: transportMode === 'ground' ? '700' : '400' }]}>
              Driving
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[
              styles.modeOption,
              { backgroundColor: colors.background, borderColor: colors.border },
              transportMode === 'flight' && { backgroundColor: colors.primary, borderColor: colors.primary },
            ]}
            onPress={() => setTransportMode('flight')}
          >
            <Text style={[styles.modeLabel, { color: transportMode === 'flight' ? '#ffffff' : colors.text, fontWeight: transportMode === 'flight' ? '700' : '400' }]}>
              Flight
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Flight Details — only shown when mode is flight */}
      {transportMode === 'flight' && (
        <View
          style={[
            styles.section,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
        >
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Flight Details
          </Text>
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              Airline
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={airline}
              onChangeText={setAirline}
              placeholder="e.g. United Airlines"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="words"
            />
          </View>
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.textSecondary }]}>
              Flight Number
            </Text>
            <TextInput
              style={[
                styles.input,
                {
                  backgroundColor: colors.background,
                  borderColor: colors.border,
                  color: colors.text,
                },
              ]}
              value={flightNumber}
              onChangeText={setFlightNumber}
              placeholder="e.g. UA1234"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="characters"
            />
          </View>
        </View>
      )}

      {/* User Assignments */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Assignments
        </Text>
        {loadingUsers ? (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            style={styles.loadingUsers}
          />
        ) : (
          <>
            {renderUserPicker(
              'Transport Agent',
              agents,
              selectedAgentId,
              setSelectedAgentId,
            )}
            {renderUserPicker(
              'Parent/Guardian',
              parents,
              selectedParentId,
              setSelectedParentId,
            )}
            {renderUserPicker(
              'Clinician',
              clinicians,
              selectedClinicianId,
              setSelectedClinicianId,
            )}
          </>
        )}
      </View>

      {/* Clinician Contact */}
      <View
        style={[
          styles.section,
          {
            backgroundColor: colors.surface,
            borderColor: colors.border,
          },
        ]}
      >
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Clinician Contact (Optional)
        </Text>
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Clinician Name
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={clinicianName}
            onChangeText={setClinicianName}
            placeholder="Dr. Smith"
            placeholderTextColor={colors.textSecondary}
          />
        </View>
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Clinician Phone
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={clinicianPhone}
            onChangeText={setClinicianPhone}
            placeholder="(555) 123-4567"
            placeholderTextColor={colors.textSecondary}
            keyboardType="phone-pad"
          />
        </View>
        <View style={styles.fieldGroup}>
          <Text style={[styles.label, { color: colors.textSecondary }]}>
            Clinician Email
          </Text>
          <TextInput
            style={[
              styles.input,
              {
                backgroundColor: colors.background,
                borderColor: colors.border,
                color: colors.text,
              },
            ]}
            value={clinicianEmail}
            onChangeText={setClinicianEmail}
            placeholder="dr.smith@facility.com"
            placeholderTextColor={colors.textSecondary}
            keyboardType="email-address"
            autoCapitalize="none"
          />
        </View>
      </View>

      {/* Action Buttons */}
      <View style={styles.actions}>
        <TouchableOpacity
          style={[
            styles.cancelButton,
            {
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
          ]}
          onPress={onCancel}
          disabled={submitting}
        >
          <Text style={[styles.cancelButtonText, { color: colors.text }]}>
            Cancel
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.submitButton,
            { backgroundColor: colors.primary },
            submitting && styles.submitDisabled,
          ]}
          onPress={handleSubmit}
          disabled={submitting}
        >
          {submitting ? (
            <ActivityIndicator color="#ffffff" size="small" />
          ) : (
            <Text style={styles.submitButtonText}>Save Changes</Text>
          )}
        </TouchableOpacity>
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    padding: 16,
    paddingBottom: 48,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  heading: {
    fontSize: 24,
    fontWeight: '700',
    marginBottom: 20,
  },
  section: {
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    borderWidth: 1,
  },
  sectionTitle: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 12,
  },
  fieldGroup: {
    marginBottom: 14,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  input: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  multilineInput: {
    minHeight: 80,
    textAlignVertical: 'top',
  },
  dateButton: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  dateButtonText: {
    fontSize: 16,
  },
  clearDate: {
    fontSize: 13,
    marginTop: 4,
  },
  pickerDone: {
    alignSelf: 'flex-end',
    paddingVertical: 8,
    paddingHorizontal: 16,
  },
  pickerDoneText: {
    fontSize: 16,
    fontWeight: '600',
  },
  statusRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  statusOption: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 8,
  },
  statusOptionText: {
    fontSize: 14,
    fontWeight: '600',
  },
  modeRow: {
    flexDirection: 'row',
    gap: 12,
  },
  modeOption: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: 'center',
  },
  modeLabel: {
    fontSize: 15,
  },
  pickerRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  pickerOption: {
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  pickerOptionText: {
    fontSize: 14,
  },
  loadingUsers: {
    padding: 16,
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
  actions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  cancelButton: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  submitButton: {
    flex: 2,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
  },
  submitDisabled: {
    opacity: 0.6,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: '700',
    color: '#ffffff',
  },
});
