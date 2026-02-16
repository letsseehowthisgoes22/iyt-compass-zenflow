from pydantic import BaseModel, EmailStr, field_validator
from typing import Optional, List
from datetime import datetime
from decimal import Decimal

class LoginRequest(BaseModel):
    email: EmailStr
    password: str

class UserResponse(BaseModel):
    id: int
    email: str
    role: str
    first_name: Optional[str] = None
    last_name: Optional[str] = None

class LoginResponse(BaseModel):
    token: str
    user: UserResponse

class TripCreate(BaseModel):
    client_name: str
    pickup_location: str
    dropoff_location: str
    pickup_lat: Optional[Decimal] = None
    pickup_lng: Optional[Decimal] = None
    dropoff_lat: Optional[Decimal] = None
    dropoff_lng: Optional[Decimal] = None
    scheduled_start: datetime
    scheduled_end: Optional[datetime] = None
    transport_mode: str = "ground"
    flight_number: Optional[str] = None
    airline: Optional[str] = None
    assigned_agent_id: Optional[int] = None
    assigned_parent_id: Optional[int] = None
    assigned_clinician_id: Optional[int] = None
    clinician_name: Optional[str] = None
    clinician_phone: Optional[str] = None
    clinician_email: Optional[str] = None
    additional_info: Optional[str] = None

class TripUpdate(BaseModel):
    client_name: Optional[str] = None
    pickup_location: Optional[str] = None
    dropoff_location: Optional[str] = None
    pickup_lat: Optional[Decimal] = None
    pickup_lng: Optional[Decimal] = None
    dropoff_lat: Optional[Decimal] = None
    dropoff_lng: Optional[Decimal] = None
    scheduled_start: Optional[datetime] = None
    scheduled_end: Optional[datetime] = None
    transport_mode: Optional[str] = None
    flight_number: Optional[str] = None
    airline: Optional[str] = None
    assigned_agent_id: Optional[int] = None
    assigned_parent_id: Optional[int] = None
    assigned_clinician_id: Optional[int] = None
    clinician_name: Optional[str] = None
    clinician_phone: Optional[str] = None
    clinician_email: Optional[str] = None
    additional_info: Optional[str] = None
    status: Optional[str] = None

class TripResponse(BaseModel):
    id: int
    client_name: str
    pickup_location: str
    dropoff_location: str
    pickup_lat: Optional[Decimal] = None
    pickup_lng: Optional[Decimal] = None
    dropoff_lat: Optional[Decimal] = None
    dropoff_lng: Optional[Decimal] = None
    scheduled_start: datetime
    scheduled_end: Optional[datetime] = None
    actual_start: Optional[datetime] = None
    actual_end: Optional[datetime] = None
    status: str
    transport_mode: str = "ground"
    flight_number: Optional[str] = None
    airline: Optional[str] = None
    assigned_agent_id: Optional[int] = None
    assigned_parent_id: Optional[int] = None
    assigned_clinician_id: Optional[int] = None
    clinician_name: Optional[str] = None
    clinician_phone: Optional[str] = None
    clinician_email: Optional[str] = None
    additional_info: Optional[str] = None
    created_by_id: Optional[int] = None
    created_at: datetime
    updated_at: datetime
    agent_name: Optional[str] = None
    parent_name: Optional[str] = None
    assigned_clinician_name: Optional[str] = None

class LocationUpdate(BaseModel):
    latitude: float
    longitude: float
    accuracy: Optional[float] = None
    timestamp: Optional[datetime] = None

class LocationUpdateResponse(BaseModel):
    id: int
    trip_id: int
    agent_id: Optional[int] = None
    latitude: Decimal
    longitude: Decimal
    accuracy: Optional[Decimal] = None
    timestamp: datetime
    source: str

class DocumentResponse(BaseModel):
    id: int
    trip_id: int
    uploaded_by_id: Optional[int] = None
    filename: str
    file_url: str
    file_type: Optional[str] = None
    file_size: Optional[int] = None
    uploaded_at: datetime
    uploader_name: Optional[str] = None

class MessageResponse(BaseModel):
    id: int
    trip_id: int
    sender_id: Optional[int] = None
    message_text: str
    sent_at: datetime
    read_by_recipient: bool
    sender_name: Optional[str] = None

class ClientNoteResponse(BaseModel):
    id: int
    trip_id: int
    created_by_id: Optional[int] = None
    note_text: str
    created_at: datetime
    updated_at: datetime
    creator_name: Optional[str] = None

class MessageCreate(BaseModel):
    message_text: str

    @field_validator('message_text')
    @classmethod
    def message_text_not_empty(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ValueError('Message text cannot be empty')
        if len(stripped) > 5000:
            raise ValueError('Message text cannot exceed 5000 characters')
        return stripped

class BatchLocationUpdate(BaseModel):
    locations: List[LocationUpdate]

    @field_validator('locations')
    @classmethod
    def locations_not_empty(cls, v: List[LocationUpdate]) -> List[LocationUpdate]:
        if not v:
            raise ValueError('Locations list cannot be empty')
        if len(v) > 1000:
            raise ValueError('Cannot submit more than 1000 locations at once')
        return v

class DeviceTokenRegister(BaseModel):
    token: str
    device_type: str = 'unknown'

    @field_validator('token')
    @classmethod
    def token_not_empty(cls, v: str) -> str:
        stripped = v.strip()
        if not stripped:
            raise ValueError('Token cannot be empty')
        return stripped

    @field_validator('device_type')
    @classmethod
    def valid_device_type(cls, v: str) -> str:
        allowed = {'ios', 'android', 'unknown'}
        if v not in allowed:
            raise ValueError(f'Device type must be one of: {", ".join(allowed)}')
        return v

class DeviceTokenResponse(BaseModel):
    id: int
    user_id: int
    token: str
    device_type: str
    created_at: datetime

class FlightStatusResponse(BaseModel):
    flight_number: Optional[str] = None
    airline: Optional[str] = None
    status: Optional[str] = None
    departure_airport: Optional[str] = None
    arrival_airport: Optional[str] = None
    departure_gate: Optional[str] = None
    arrival_gate: Optional[str] = None
    departure_time: Optional[str] = None
    arrival_time: Optional[str] = None
    altitude: Optional[float] = None
    speed: Optional[float] = None
    cached_at: Optional[datetime] = None

class MilestoneResponse(BaseModel):
    id: int
    trip_id: int
    milestone_type: str
    label: str
    description: Optional[str] = None
    completed: bool
    completed_at: Optional[datetime] = None
    completed_by_id: Optional[int] = None
    notification_sent: bool = False
    email_sent: bool = False
    sort_order: int = 0
    created_at: datetime

class MilestoneUpdate(BaseModel):
    completed: bool

class ExpenseCreate(BaseModel):
    vendor: str
    amount: Decimal
    date: str
    category: str
    image_url: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    location_name: Optional[str] = None
    notes: Optional[str] = None

    @field_validator('category')
    @classmethod
    def valid_category(cls, v: str) -> str:
        allowed = {'fuel', 'food', 'lodging', 'supplies', 'other'}
        if v not in allowed:
            raise ValueError(f'Category must be one of: {", ".join(sorted(allowed))}')
        return v

class ExpenseUpdate(BaseModel):
    vendor: Optional[str] = None
    amount: Optional[Decimal] = None
    date: Optional[str] = None
    category: Optional[str] = None
    image_url: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    location_name: Optional[str] = None
    notes: Optional[str] = None

    @field_validator('category')
    @classmethod
    def valid_category(cls, v):
        if v is not None:
            allowed = {'fuel', 'food', 'lodging', 'supplies', 'other'}
            if v not in allowed:
                raise ValueError(f'Category must be one of: {", ".join(sorted(allowed))}')
        return v

class ExpenseResponse(BaseModel):
    id: int
    trip_id: int
    created_by_id: Optional[int] = None
    vendor: str
    amount: Decimal
    date: str
    category: str
    image_url: Optional[str] = None
    latitude: Optional[Decimal] = None
    longitude: Optional[Decimal] = None
    location_name: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime
    updated_at: datetime

class ExpenseSummaryResponse(BaseModel):
    total: Decimal
    fuel: Decimal
    food: Decimal
    lodging: Decimal
    supplies: Decimal
    other: Decimal
    count: int

class ParentFormEmailRequest(BaseModel):
    recipients: Optional[List[str]] = None

class ParentFormCreate(BaseModel):
    legal_guardian_name: Optional[str] = None
    youth_name: Optional[str] = None
    youth_dob: Optional[str] = None
    signed_date: Optional[str] = None
    relationship_to_youth: Optional[str] = None
    address: Optional[str] = None
    phone_numbers: Optional[str] = None
    medical_history: Optional[str] = None
    insurance_provider: Optional[str] = None
    policy_number: Optional[str] = None
    insurance_phone: Optional[str] = None
    additional_info: Optional[str] = None
    personal_interests: Optional[str] = None
    behavioral_history: Optional[str] = None
    client_name: Optional[str] = None
    facility_name: Optional[str] = None
    facility_location: Optional[str] = None
    contract_signed_date: Optional[str] = None
    client_printed_name: Optional[str] = None
    authorization_signature: Optional[str] = None
    contract_signature: Optional[str] = None
    send_to_guardian: Optional[bool] = None
    guardian_email: Optional[str] = None
    additional_emails: Optional[List[str]] = None

class ParentFormUpdate(ParentFormCreate):
    status: Optional[str] = None

    @field_validator('status')
    @classmethod
    def valid_status(cls, v):
        if v is not None:
            allowed = {'pending', 'completed'}
            if v not in allowed:
                raise ValueError(f'Status must be one of: {", ".join(sorted(allowed))}')
        return v

class ParentFormResponse(BaseModel):
    id: int
    trip_id: int
    status: str
    legal_guardian_name: Optional[str] = None
    youth_name: Optional[str] = None
    youth_dob: Optional[str] = None
    signed_date: Optional[str] = None
    relationship_to_youth: Optional[str] = None
    address: Optional[str] = None
    phone_numbers: Optional[str] = None
    medical_history: Optional[str] = None
    insurance_provider: Optional[str] = None
    policy_number: Optional[str] = None
    insurance_phone: Optional[str] = None
    additional_info: Optional[str] = None
    personal_interests: Optional[str] = None
    behavioral_history: Optional[str] = None
    client_name: Optional[str] = None
    facility_name: Optional[str] = None
    facility_location: Optional[str] = None
    contract_signed_date: Optional[str] = None
    client_printed_name: Optional[str] = None
    authorization_signature: Optional[str] = None
    authorization_signed_at: Optional[datetime] = None
    contract_signature: Optional[str] = None
    contract_signed_at: Optional[datetime] = None
    send_to_guardian: bool = False
    guardian_email: Optional[str] = None
    additional_emails: Optional[List[str]] = None
    emails_sent_at: Optional[datetime] = None
    emails_sent_to: Optional[List[str]] = None
    completed_at: Optional[datetime] = None
    created_at: datetime
    updated_at: datetime
