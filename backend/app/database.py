import os
from dotenv import load_dotenv
import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://postgres:postgres@localhost:5432/iyt_transport")

# Pool sizing — configurable via environment variables
DB_POOL_MIN = max(1, int(os.getenv("DB_POOL_MIN", "2")))
DB_POOL_MAX = max(DB_POOL_MIN, int(os.getenv("DB_POOL_MAX", "10")))

# Connection pool — opened explicitly via open_pool(), lazy fallback for backwards compat
_pool: ConnectionPool | None = None


def open_pool() -> None:
    """Create and open the connection pool. Call once at application startup."""
    global _pool
    if _pool is not None:
        return
    _pool = ConnectionPool(
        DATABASE_URL,
        min_size=DB_POOL_MIN,
        max_size=DB_POOL_MAX,
        open=True,
        kwargs={"row_factory": dict_row},
    )
    _pool.wait()  # block until min_size connections are ready


def _get_pool() -> ConnectionPool:
    """Return the global connection pool, creating it if needed (lazy fallback)."""
    if _pool is None:
        open_pool()
    return _pool


class _PooledConnection:
    """Thin wrapper so that ``conn.close()`` returns the connection to the pool
    instead of destroying it."""

    def __init__(self, conn, pool):
        self._conn = conn
        self._pool = pool

    def cursor(self, *args, **kwargs):
        return self._conn.cursor(*args, **kwargs)

    def commit(self):
        return self._conn.commit()

    def rollback(self):
        return self._conn.rollback()

    def close(self):
        # Return the connection to the pool instead of closing it
        self._pool.putconn(self._conn)

    def __getattr__(self, name):
        # Delegate any other attribute access to the underlying connection
        return getattr(self._conn, name)

    def __enter__(self):
        return self

    def __exit__(self, *exc):
        self.close()


# Lazy import to avoid circular dependency at module scope
def _hash_password(password: str) -> str:
    from app.auth import hash_password
    return hash_password(password)


def get_db_connection():
    """Get a database connection from the pool."""
    pool = _get_pool()
    conn = pool.getconn()
    return _PooledConnection(conn, pool)


def close_pool():
    """Close the connection pool (call on application shutdown)."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None

def init_db():
    """Initialize database schema"""
    conn = get_db_connection()
    cursor = conn.cursor()
    try:
        _init_db_schema(cursor, conn)
    finally:
        cursor.close()
        conn.close()
    print("Database initialized successfully!")


def _init_db_schema(cursor, conn):
    """Run all DDL and seed statements (called within init_db's try/finally)."""
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            email VARCHAR(255) UNIQUE NOT NULL,
            password VARCHAR(255) NOT NULL,
            role VARCHAR(50) NOT NULL,
            first_name VARCHAR(100),
            last_name VARCHAR(100),
            phone VARCHAR(20),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS trips (
            id SERIAL PRIMARY KEY,
            client_name VARCHAR(255) NOT NULL,
            pickup_location VARCHAR(255) NOT NULL,
            dropoff_location VARCHAR(255) NOT NULL,
            pickup_lat DECIMAL(10, 8),
            pickup_lng DECIMAL(11, 8),
            dropoff_lat DECIMAL(10, 8),
            dropoff_lng DECIMAL(11, 8),
            scheduled_start TIMESTAMP NOT NULL,
            scheduled_end TIMESTAMP,
            actual_start TIMESTAMP,
            actual_end TIMESTAMP,
            status VARCHAR(50) DEFAULT 'scheduled',
            transport_mode VARCHAR(20) DEFAULT 'ground',
            flight_number VARCHAR(50),
            airline VARCHAR(100),
            assigned_agent_id INTEGER REFERENCES users(id),
            assigned_parent_id INTEGER REFERENCES users(id),
            assigned_clinician_id INTEGER REFERENCES users(id),
            clinician_name VARCHAR(255),
            clinician_phone VARCHAR(50),
            clinician_email VARCHAR(255),
            additional_info TEXT,
            created_by_id INTEGER REFERENCES users(id),
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    
    cursor.execute("""
        ALTER TABLE trips 
        ADD COLUMN IF NOT EXISTS clinician_name VARCHAR(255),
        ADD COLUMN IF NOT EXISTS clinician_phone VARCHAR(50),
        ADD COLUMN IF NOT EXISTS clinician_email VARCHAR(255),
        ADD COLUMN IF NOT EXISTS additional_info TEXT;
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS location_updates (
            id SERIAL PRIMARY KEY,
            trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE,
            agent_id INTEGER REFERENCES users(id),
            latitude DECIMAL(10, 8) NOT NULL,
            longitude DECIMAL(11, 8) NOT NULL,
            accuracy DECIMAL(10, 2),
            timestamp TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            source VARCHAR(50) DEFAULT 'gps'
        );
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS documents (
            id SERIAL PRIMARY KEY,
            trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE,
            uploaded_by_id INTEGER REFERENCES users(id),
            filename VARCHAR(255) NOT NULL,
            file_url VARCHAR(500) NOT NULL,
            file_type VARCHAR(50),
            file_size INTEGER,
            uploaded_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS messages (
            id SERIAL PRIMARY KEY,
            trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE,
            sender_id INTEGER REFERENCES users(id),
            message_text TEXT NOT NULL,
            sent_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            read_by_recipient BOOLEAN DEFAULT FALSE
        );
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS client_notes (
            id SERIAL PRIMARY KEY,
            trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE,
            created_by_id INTEGER REFERENCES users(id),
            note_text TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)
    
    cursor.execute("""
        CREATE TABLE IF NOT EXISTS device_tokens (
            id SERIAL PRIMARY KEY,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            token VARCHAR(500) UNIQUE NOT NULL,
            device_type VARCHAR(20) DEFAULT 'unknown',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS flight_cache (
            id SERIAL PRIMARY KEY,
            flight_number VARCHAR(50) NOT NULL,
            airline VARCHAR(100),
            cached_data JSONB,
            cached_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            expires_at TIMESTAMP
        );
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS document_access_log (
            id SERIAL PRIMARY KEY,
            document_id INTEGER REFERENCES documents(id) ON DELETE CASCADE,
            user_id INTEGER REFERENCES users(id),
            action VARCHAR(50) NOT NULL,
            ip_address VARCHAR(50),
            accessed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            success BOOLEAN NOT NULL
        );
    """)

    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_trips_agent ON trips(assigned_agent_id);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_trips_parent ON trips(assigned_parent_id);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_trips_clinician ON trips(assigned_clinician_id);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_trips_status ON trips(status);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_location_trip ON location_updates(trip_id, timestamp DESC);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_documents_trip ON documents(trip_id);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_messages_trip ON messages(trip_id, sent_at);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_messages_read ON messages(trip_id, read_by_recipient);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_device_tokens_user ON device_tokens(user_id);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_flight_cache_flight ON flight_cache(flight_number, cached_at DESC);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_access_log_document ON document_access_log(document_id);
    """)
    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_access_log_user ON document_access_log(user_id);
    """)

    cursor.execute("""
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
    """)

    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_milestones_trip ON milestones(trip_id, sort_order);
    """)
    cursor.execute("""
        CREATE UNIQUE INDEX IF NOT EXISTS idx_milestones_trip_type ON milestones(trip_id, milestone_type);
    """)

    cursor.execute("""
        CREATE TABLE IF NOT EXISTS expenses (
            id SERIAL PRIMARY KEY,
            trip_id INTEGER REFERENCES trips(id) ON DELETE CASCADE,
            created_by_id INTEGER REFERENCES users(id),
            vendor VARCHAR(255) NOT NULL,
            amount DECIMAL(10, 2) NOT NULL,
            date DATE NOT NULL,
            category VARCHAR(50) NOT NULL,
            image_url VARCHAR(500),
            latitude DECIMAL(10, 8),
            longitude DECIMAL(11, 8),
            location_name VARCHAR(255),
            notes TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );
    """)

    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_expenses_trip ON expenses(trip_id);
    """)

    cursor.execute("""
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
    """)

    cursor.execute("""
        CREATE INDEX IF NOT EXISTS idx_parent_forms_trip ON parent_forms(trip_id);
    """)

    # Seed users with bcrypt-hashed passwords
    seed_users = [
        ('admin@iyt.com', _hash_password('admin123'), 'admin', 'Admin', 'User'),
        ('agent@iyt.com', _hash_password('agent123'), 'agent', 'Transport', 'Agent'),
        ('parent@iyt.com', _hash_password('parent123'), 'parent', 'Parent', 'User'),
        ('clinician@iyt.com', _hash_password('clinician123'), 'clinician', 'Dr', 'Smith'),
    ]
    for email, pw_hash, role, first, last in seed_users:
        cursor.execute("""
            INSERT INTO users (email, password, role, first_name, last_name)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (email) DO NOTHING
        """, (email, pw_hash, role, first, last))
    
    cursor.execute("""
        INSERT INTO trips (client_name, pickup_location, dropoff_location, scheduled_start, assigned_agent_id, assigned_parent_id, created_by_id)
        SELECT 'John Doe', '123 Main St, Los Angeles, CA', '456 Oak Ave, San Francisco, CA', '2025-11-10 09:00:00', 
               (SELECT id FROM users WHERE email = 'agent@iyt.com'),
               (SELECT id FROM users WHERE email = 'parent@iyt.com'),
               (SELECT id FROM users WHERE email = 'admin@iyt.com')
        WHERE NOT EXISTS (SELECT 1 FROM trips WHERE client_name = 'John Doe');
    """)
    
    conn.commit()
