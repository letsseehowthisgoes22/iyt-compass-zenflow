-- Migration 004: Add parent_forms table for parent authorization forms
-- NOTE: Canonical schema lives in app/database.py _init_db_schema().
-- This file is kept for documentation purposes.

CREATE TABLE IF NOT EXISTS parent_forms (
    id SERIAL PRIMARY KEY,
    trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE UNIQUE,
    status VARCHAR(20) DEFAULT 'pending',

    -- Authorization form fields
    legal_guardian_name VARCHAR(255),
    youth_name VARCHAR(255),
    youth_dob DATE,
    signed_date DATE,
    relationship_to_youth VARCHAR(255),
    address TEXT,
    phone_numbers TEXT,
    medical_history TEXT,
    insurance_provider VARCHAR(255),
    policy_number VARCHAR(255),
    insurance_phone VARCHAR(50),
    additional_info TEXT,
    personal_interests TEXT,
    behavioral_history TEXT,

    -- Contract form fields
    client_name VARCHAR(255),
    facility_name VARCHAR(255),
    facility_location TEXT,
    contract_signed_date DATE,
    client_printed_name VARCHAR(255),

    -- Signature data (SVG path data stored as text)
    authorization_signature TEXT,
    authorization_signed_at TIMESTAMP,
    contract_signature TEXT,
    contract_signed_at TIMESTAMP,

    -- Email recipients
    send_to_guardian BOOLEAN DEFAULT FALSE,
    guardian_email VARCHAR(255),
    additional_emails TEXT,
    emails_sent_at TIMESTAMP,
    emails_sent_to TEXT,

    completed_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_parent_forms_trip ON parent_forms(trip_id);
