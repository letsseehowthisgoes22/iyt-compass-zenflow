import { useRef, useState, useEffect } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Keyboard,
  Platform,
  ActivityIndicator,
} from 'react-native';
import * as Location from 'expo-location';
import Constants from 'expo-constants';
import { useTheme } from '../context/ThemeContext';

const GOOGLE_API_KEY =
  Platform.OS === 'web'
    ? ''
    : Constants.expoConfig?.extra?.googleMapsApiKey ??
      (Platform.OS === 'ios'
        ? Constants.expoConfig?.ios?.config?.googleMapsApiKey
        : Constants.expoConfig?.android?.config?.googleMaps?.apiKey) ??
      '';

export interface AddressResult {
  address: string;
  lat: number;
  lng: number;
  placeId: string;
}

interface Prediction {
  place_id: string;
  description: string;
}

interface AddressInputProps {
  label: string;
  placeholder?: string;
  value?: string;
  onAddressSelect: (result: AddressResult) => void;
  onClear?: () => void;
}

export default function AddressInput({
  label,
  placeholder = 'Enter address',
  value,
  onAddressSelect,
  onClear,
}: AddressInputProps) {
  const { colors } = useTheme();
  const [inputValue, setInputValue] = useState(value || '');
  const [predictions, setPredictions] = useState<Prediction[]>([]);
  const [showPredictions, setShowPredictions] = useState(false);
  const [isConfirmed, setIsConfirmed] = useState(!!value);
  const [selectedResult, setSelectedResult] = useState<AddressResult | null>(
    null,
  );
  const [isSearching, setIsSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevValueRef = useRef(value);

  // Sync external value prop changes (e.g. pre-filling from loaded trip data)
  useEffect(() => {
    if (value && value !== prevValueRef.current) {
      setInputValue(value);
      setIsConfirmed(true);
    }
    prevValueRef.current = value;
  }, [value]);

  // Clean up debounce timer on unmount
  useEffect(() => {
    return () => {
      if (debounceRef.current) {
        clearTimeout(debounceRef.current);
      }
    };
  }, []);

  /** Apply a selected address: update input, clear dropdown, dismiss keyboard */
  const applySelection = (
    result: AddressResult | null,
    description: string,
  ) => {
    if (result) setSelectedResult(result);
    setInputValue(description);
    setPredictions([]);
    setShowPredictions(false);
    setIsConfirmed(false);
    Keyboard.dismiss();
  };

  /** Geocode using Expo Location as fallback */
  const geocodeWithExpo = async (
    input: string,
  ): Promise<{ lat: number; lng: number } | null> => {
    try {
      const results = await Location.geocodeAsync(input);
      if (results.length > 0) {
        return { lat: results[0].latitude, lng: results[0].longitude };
      }
    } catch {
      // silently fail
    }
    return null;
  };

  const fetchPredictions = async (input: string) => {
    if (!input || input.length < 2) {
      setPredictions([]);
      setShowPredictions(false);
      return;
    }

    // On web or without API key, fall back to Expo geocoding
    if (!GOOGLE_API_KEY) {
      const coords = await geocodeWithExpo(input);
      if (coords) {
        const prediction: Prediction = {
          place_id: `expo_${Date.now()}`,
          description: input,
        };
        setPredictions([prediction]);
        setShowPredictions(true);
        setSelectedResult({
          address: input,
          placeId: prediction.place_id,
          ...coords,
        });
      } else {
        setPredictions([]);
        setShowPredictions(false);
      }
      return;
    }

    try {
      setIsSearching(true);
      const url = `https://maps.googleapis.com/maps/api/place/autocomplete/json?input=${encodeURIComponent(input)}&key=${GOOGLE_API_KEY}&components=country:us&language=en`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.predictions && data.predictions.length > 0) {
        setPredictions(data.predictions);
        setShowPredictions(true);
      } else {
        // No Google results — try Expo geocoding fallback
        const coords = await geocodeWithExpo(input);
        if (coords) {
          const prediction: Prediction = {
            place_id: `expo_${Date.now()}`,
            description: input,
          };
          setPredictions([prediction]);
          setShowPredictions(true);
          setSelectedResult({ address: input, placeId: prediction.place_id, ...coords });
        } else {
          setPredictions([]);
          setShowPredictions(false);
        }
      }
    } catch {
      const coords = await geocodeWithExpo(input);
      if (coords) {
        const prediction: Prediction = { place_id: `expo_${Date.now()}`, description: input };
        setPredictions([prediction]);
        setShowPredictions(true);
        setSelectedResult({ address: input, placeId: prediction.place_id, ...coords });
      } else {
        setPredictions([]);
        setShowPredictions(false);
      }
    } finally {
      setIsSearching(false);
    }
  };

  const fetchPlaceDetails = async (placeId: string, description: string) => {
    // If this is an Expo-geocoded result, we already have coordinates
    if (placeId.startsWith('expo_') && selectedResult) {
      applySelection(null, description);
      return;
    }

    if (!GOOGLE_API_KEY) {
      const coords = await geocodeWithExpo(description);
      if (coords) {
        applySelection({ address: description, placeId, ...coords }, description);
      }
      return;
    }

    try {
      const url = `https://maps.googleapis.com/maps/api/place/details/json?place_id=${placeId}&fields=geometry&key=${GOOGLE_API_KEY}`;
      const response = await fetch(url);
      const data = await response.json();

      if (data.result?.geometry?.location) {
        applySelection(
          {
            address: description,
            lat: data.result.geometry.location.lat,
            lng: data.result.geometry.location.lng,
            placeId,
          },
          description,
        );
      }
    } catch {
      const coords = await geocodeWithExpo(description);
      if (coords) {
        applySelection({ address: description, placeId, ...coords }, description);
      }
    }
  };

  const handleChangeText = (text: string) => {
    setInputValue(text);
    setIsConfirmed(false);
    setSelectedResult(null);

    if (debounceRef.current) {
      clearTimeout(debounceRef.current);
    }

    debounceRef.current = setTimeout(() => {
      fetchPredictions(text);
    }, 300);
  };

  const handleSelectPrediction = (prediction: Prediction) => {
    fetchPlaceDetails(prediction.place_id, prediction.description);
  };

  const handleConfirm = () => {
    if (selectedResult) {
      onAddressSelect(selectedResult);
      setIsConfirmed(true);
    }
  };

  const handleClear = () => {
    setInputValue('');
    setPredictions([]);
    setShowPredictions(false);
    setIsConfirmed(false);
    setSelectedResult(null);
    onClear?.();
  };

  return (
    <View style={styles.container}>
      <Text style={[styles.label, { color: colors.textSecondary }]}>
        {label}
      </Text>
      <View style={styles.inputRow}>
        <TextInput
          style={[
            styles.input,
            {
              backgroundColor: colors.background,
              borderColor: isConfirmed ? colors.success : colors.border,
              color: colors.text,
            },
          ]}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          value={inputValue}
          onChangeText={handleChangeText}
          onFocus={() => {
            if (predictions.length > 0) setShowPredictions(true);
          }}
          editable={!isConfirmed}
        />
        {isSearching && (
          <ActivityIndicator
            size="small"
            color={colors.primary}
            style={styles.spinner}
          />
        )}
        {inputValue.length > 0 && (
          <View style={styles.actionButtons}>
            {!isConfirmed && selectedResult && (
              <TouchableOpacity
                style={[styles.confirmBtn, { backgroundColor: colors.success }]}
                onPress={handleConfirm}
              >
                <Text style={styles.btnIcon}>OK</Text>
              </TouchableOpacity>
            )}
            <TouchableOpacity
              style={[
                styles.clearBtn,
                { backgroundColor: colors.textSecondary },
              ]}
              onPress={handleClear}
            >
              <Text style={styles.btnIcon}>X</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      {isConfirmed && (
        <Text style={[styles.confirmedText, { color: colors.success }]}>
          Address confirmed
        </Text>
      )}

      {showPredictions && predictions.length > 0 && (
        <View
          style={[
            styles.predictionsContainer,
            {
              backgroundColor: colors.surface,
              borderColor: colors.primary,
            },
          ]}
        >
          {predictions.map((prediction, index) => (
            <TouchableOpacity
              key={prediction.place_id}
              style={[
                styles.predictionRow,
                { borderBottomColor: colors.border },
                index === predictions.length - 1 && { borderBottomWidth: 0 },
              ]}
              onPress={() => handleSelectPrediction(prediction)}
            >
              <Text
                style={[styles.predictionText, { color: colors.text }]}
                numberOfLines={2}
              >
                {prediction.description}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginBottom: 14,
    zIndex: 1000,
  },
  label: {
    fontSize: 13,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.3,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  input: {
    flex: 1,
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 16,
  },
  spinner: {
    position: 'absolute',
    right: 80,
  },
  actionButtons: {
    flexDirection: 'row',
    gap: 6,
  },
  confirmBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  clearBtn: {
    width: 40,
    height: 40,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnIcon: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  confirmedText: {
    fontSize: 11,
    marginTop: 4,
    marginLeft: 4,
  },
  predictionsContainer: {
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 8,
    overflow: 'hidden',
  },
  predictionRow: {
    padding: 14,
    borderBottomWidth: 1,
  },
  predictionText: {
    fontSize: 14,
  },
});
