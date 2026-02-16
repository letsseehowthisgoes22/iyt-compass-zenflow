// Types ported from the existing frontend (frontend/src/types.ts)
// These must match the backend Pydantic models exactly.

export type UserRole = 'admin' | 'agent' | 'parent' | 'clinician';

export interface User {
  id: number;
  email: string;
  role: UserRole;
  first_name: string | null;
  last_name: string | null;
}

export interface LoginResponse {
  token: string;
  user: User;
}

export interface AuthContextType {
  user: User | null;
  token: string | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  isLoading: boolean;
}

export type TripStatus = 'scheduled' | 'in_progress' | 'completed' | 'cancelled';

export type TransportMode = 'ground' | 'flight';

export interface Trip {
  id: number;
  client_name: string;
  pickup_location: string;
  dropoff_location: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  scheduled_start: string;
  scheduled_end: string | null;
  actual_start: string | null;
  actual_end: string | null;
  status: TripStatus;
  transport_mode: TransportMode;
  flight_number: string | null;
  airline: string | null;
  assigned_agent_id: number | null;
  assigned_parent_id: number | null;
  assigned_clinician_id: number | null;
  clinician_name: string | null;
  clinician_phone: string | null;
  clinician_email: string | null;
  additional_info: string | null;
  created_by_id: number;
  created_at: string;
  updated_at: string;
  agent_name: string | null;
  parent_name: string | null;
  assigned_clinician_name: string | null;
}

export interface TripCreate {
  client_name: string;
  pickup_location: string;
  dropoff_location: string;
  pickup_lat: number | null;
  pickup_lng: number | null;
  dropoff_lat: number | null;
  dropoff_lng: number | null;
  scheduled_start: string;
  scheduled_end: string | null;
  transport_mode: TransportMode;
  flight_number: string | null;
  airline: string | null;
  assigned_agent_id: number | null;
  assigned_parent_id: number | null;
  assigned_clinician_id: number | null;
  clinician_name: string | null;
  clinician_phone: string | null;
  clinician_email: string | null;
  additional_info: string | null;
}

export type TripUpdate = Partial<TripCreate> & {
  status?: TripStatus;
};

export interface LocationUpdate {
  latitude: number;
  longitude: number;
  accuracy?: number;
  timestamp?: string;
}

export interface LocationResponse {
  id?: number;
  trip_id?: number;
  agent_id?: number;
  latitude: number;
  longitude: number;
  accuracy?: number;
  timestamp: string;
  source?: string;
  seconds_ago?: number;
}

export interface Document {
  id: number;
  trip_id: number;
  uploaded_by_id: number | null;
  filename: string;
  file_url: string;
  file_type: string | null;
  file_size: number | null;
  uploaded_at: string;
  uploader_name: string | null;
}

export interface Message {
  id: number;
  trip_id: number;
  sender_id: number;
  message_text: string;
  sent_at: string;
  read_by_recipient: boolean;
  sender_name: string | null;
}

export interface ClientNote {
  id: number;
  trip_id: number;
  created_by_id: number;
  note_text: string;
  created_at: string;
  updated_at: string;
  creator_name: string | null;
}

export type TrackingMode = 'gps' | 'flight' | 'unknown';

export interface FlightStatus {
  flight_number: string | null;
  airline: string | null;
  status: string | null;
  departure_airport: string | null;
  arrival_airport: string | null;
  departure_gate: string | null;
  arrival_gate: string | null;
  departure_time: string | null;
  arrival_time: string | null;
  altitude: number | null;
  speed: number | null;
  cached_at: string | null;
}

// ─── Milestones ─────────────────────────────────────────────────

export type MilestoneType =
  | 'team_en_route'
  | 'arrived_at_pickup'
  | 'departing_with_client'
  | 'within_50_miles'
  | 'arrived_at_dropoff'
  | 'dropoff_complete';

export interface Milestone {
  id: number;
  trip_id: number;
  milestone_type: MilestoneType;
  label: string;
  description: string | null;
  completed: boolean;
  completed_at: string | null;
  completed_by_id: number | null;
  notification_sent: boolean;
  email_sent: boolean;
  sort_order: number;
  created_at: string;
}

// ─── Expenses ───────────────────────────────────────────────────

export type ExpenseCategory = 'fuel' | 'food' | 'lodging' | 'supplies' | 'other';

export interface Expense {
  id: number;
  trip_id: number;
  created_by_id: number | null;
  vendor: string;
  amount: string; // Decimal as string from backend
  date: string;
  category: ExpenseCategory;
  image_url: string | null;
  latitude: number | null;
  longitude: number | null;
  location_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ExpenseCreate {
  vendor: string;
  amount: number;
  date: string;
  category: ExpenseCategory;
  image_url?: string;
  latitude?: number;
  longitude?: number;
  location_name?: string;
  notes?: string;
}

export type ExpenseUpdate = Partial<ExpenseCreate>;

export interface ExpenseSummary {
  total: string;
  fuel: string;
  food: string;
  lodging: string;
  supplies: string;
  other: string;
  count: number;
}

// ─── Parent Form ────────────────────────────────────────────────

export type ParentFormStatus = 'pending' | 'completed';

export interface ParentForm {
  id: number;
  trip_id: number;
  status: ParentFormStatus;
  legal_guardian_name: string | null;
  youth_name: string | null;
  youth_dob: string | null;
  signed_date: string | null;
  relationship_to_youth: string | null;
  address: string | null;
  phone_numbers: string | null;
  medical_history: string | null;
  insurance_provider: string | null;
  policy_number: string | null;
  insurance_phone: string | null;
  referral_source: string | null;
  additional_info: string | null;
  personal_interests: string | null;
  behavioral_history: string | null;
  client_name: string | null;
  facility_name: string | null;
  facility_location: string | null;
  contract_signed_date: string | null;
  client_printed_name: string | null;
  authorization_signature: string | null;
  authorization_signed_at: string | null;
  contract_signature: string | null;
  contract_signed_at: string | null;
  agency_signature: string | null;
  agency_signed_at: string | null;
  agency_printed_name: string | null;
  send_to_guardian: boolean;
  guardian_email: string | null;
  additional_emails: string[] | null;
  emails_sent_at: string | null;
  emails_sent_to: string[] | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface ParentFormUpdate {
  status?: ParentFormStatus;
  legal_guardian_name?: string;
  youth_name?: string;
  youth_dob?: string;
  signed_date?: string;
  relationship_to_youth?: string;
  address?: string;
  phone_numbers?: string;
  medical_history?: string;
  insurance_provider?: string;
  policy_number?: string;
  insurance_phone?: string;
  referral_source?: string;
  additional_info?: string;
  personal_interests?: string;
  behavioral_history?: string;
  client_name?: string;
  facility_name?: string;
  facility_location?: string;
  contract_signed_date?: string;
  client_printed_name?: string;
  authorization_signature?: string;
  contract_signature?: string;
  agency_signature?: string;
  agency_printed_name?: string;
  send_to_guardian?: boolean;
  guardian_email?: string;
  additional_emails?: string[];
}
