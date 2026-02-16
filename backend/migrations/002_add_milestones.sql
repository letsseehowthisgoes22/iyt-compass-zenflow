-- Migration 002: Add milestones table for trip milestone tracking
-- Applied automatically by init_db() via CREATE TABLE IF NOT EXISTS

CREATE TABLE IF NOT EXISTS milestones (
    id SERIAL PRIMARY KEY,
    trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE,
    milestone_type VARCHAR(50) NOT NULL,
    label VARCHAR(255) NOT NULL,
    description TEXT,
    completed BOOLEAN DEFAULT FALSE,
    completed_at TIMESTAMP,
    completed_by_id INTEGER REFERENCES users(id),
    notification_sent BOOLEAN DEFAULT FALSE,
    email_sent BOOLEAN DEFAULT FALSE,
    sort_order INTEGER DEFAULT 0,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_milestones_trip ON milestones(trip_id, sort_order);
CREATE UNIQUE INDEX IF NOT EXISTS idx_milestones_trip_type ON milestones(trip_id, milestone_type);
