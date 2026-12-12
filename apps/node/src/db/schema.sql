-- Core Tables & Queue Schemas (ARCHITECTURE.md Section 5.2).
-- log_entries is the source of truth; the rest are projections/queues/local.

PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL;
PRAGMA foreign_keys = ON;

-- ============================================================
-- TRUTH: append-only signed log (LOCAL & SHARE chains)
-- ============================================================
CREATE TABLE IF NOT EXISTS log_entries (
    entry_id     TEXT PRIMARY KEY,
    chain_id     TEXT NOT NULL CHECK (chain_id IN ('LOCAL', 'SHARE')),
    seq          INTEGER NOT NULL,
    prev_hash    TEXT NOT NULL,
    hash         TEXT NOT NULL,
    signature    TEXT NOT NULL,
    org_id       TEXT NOT NULL,
    patient_id   TEXT,
    type         TEXT NOT NULL,
    payload_hash TEXT NOT NULL,
    version      INTEGER NOT NULL DEFAULT 1,
    supersedes   TEXT,
    author_id    TEXT NOT NULL,
    created_at   TEXT NOT NULL,
    share_class  TEXT NOT NULL CHECK (share_class IN ('LOCAL_ONLY', 'SHAREABLE', 'SHARED')),
    UNIQUE (chain_id, seq)
);
CREATE INDEX IF NOT EXISTS idx_log_entries_chain_seq ON log_entries (chain_id, seq);

-- Mutable status row (status lives outside hashed content).
CREATE TABLE IF NOT EXISTS entry_status (
    entry_id     TEXT PRIMARY KEY REFERENCES log_entries(entry_id),
    status       TEXT NOT NULL CHECK (status IN ('LOCAL', 'PENDING', 'CONFIRMED', 'DISPUTED')),
    commit_index INTEGER,
    updated_at   TEXT NOT NULL
);

-- Encrypted body (payload stored outside the hash chain).
CREATE TABLE IF NOT EXISTS entry_payloads (
    entry_id     TEXT PRIMARY KEY REFERENCES log_entries(entry_id),
    payload_json TEXT NOT NULL,
    salt_hex     TEXT NOT NULL,
    erased_at    TEXT
);

-- ============================================================
-- LOCAL: encrypted replicas (Stage 3)
-- ============================================================
CREATE TABLE IF NOT EXISTS replica_store (
    entry_id          TEXT PRIMARY KEY,
    owner_org_id      TEXT NOT NULL,
    ciphertext        BLOB NOT NULL,
    wrapped_keys_json TEXT NOT NULL
);

-- ============================================================
-- PROJECTION: peer registry (built from SHARE governance entries)
-- ============================================================
CREATE TABLE IF NOT EXISTS peer_registry (
    org_id             TEXT PRIMARY KEY,
    signing_pub_key    TEXT NOT NULL,
    encryption_pub_key TEXT NOT NULL,
    valid_from_seq     INTEGER NOT NULL,
    valid_until_seq    INTEGER,
    status             TEXT NOT NULL CHECK (status IN ('active', 'revoked')),
    endpoint_url       TEXT
);

-- PROJECTION: access grants.
CREATE TABLE IF NOT EXISTS access_grants (
    grant_id       TEXT PRIMARY KEY,
    grantee_org_id TEXT NOT NULL,
    scope_type     TEXT NOT NULL CHECK (scope_type IN ('ENTRY', 'PATIENT')),
    scope_id       TEXT NOT NULL,
    expires_at     TEXT
);

-- ============================================================
-- QUEUE: durable internal event queue
-- ============================================================
CREATE TABLE IF NOT EXISTS event_queue (
    event_id        TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    target_module   TEXT NOT NULL,
    event_type      TEXT NOT NULL,
    payload_json    TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'PENDING'
                    CHECK (status IN ('PENDING', 'PROCESSING', 'DONE', 'DEAD_LETTER')),
    attempt_count   INTEGER NOT NULL DEFAULT 0,
    next_retry_at   TEXT,
    last_error      TEXT
);
CREATE INDEX IF NOT EXISTS idx_event_queue_status ON event_queue (status, next_retry_at);

-- QUEUE: sync outbox (entries awaiting peer delivery).
CREATE TABLE IF NOT EXISTS sync_outbox (
    outbox_id           TEXT PRIMARY KEY,
    idempotency_key     TEXT NOT NULL UNIQUE,
    entry_id            TEXT NOT NULL REFERENCES log_entries(entry_id),
    target_peer_org_id  TEXT,
    status              TEXT NOT NULL DEFAULT 'PENDING'
                        CHECK (status IN ('PENDING', 'SENT', 'ACKED')),
    attempt_count       INTEGER NOT NULL DEFAULT 0,
    next_retry_at       TEXT
);

-- ============================================================
-- PROJECTION: clinical operational views (rebuilt from log)
-- ============================================================
CREATE TABLE IF NOT EXISTS patients (
    patient_id      TEXT PRIMARY KEY,
    mrn             TEXT NOT NULL UNIQUE,
    patient_key     TEXT,
    demographics_json TEXT NOT NULL,
    is_temporary    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS identity_links (
    link_id           TEXT PRIMARY KEY,
    origin_org_id     TEXT NOT NULL,
    origin_patient_id TEXT NOT NULL,
    local_patient_id  TEXT NOT NULL,
    status            TEXT NOT NULL CHECK (status IN ('confirmed', 'suspected', 'disputed'))
);

CREATE TABLE IF NOT EXISTS encounters (
    encounter_id TEXT PRIMARY KEY,
    patient_id   TEXT NOT NULL REFERENCES patients(patient_id),
    ward_id      TEXT NOT NULL,
    attending_id TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'active'
                 CHECK (status IN ('active', 'discharged', 'cancelled')),
    admitted_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS beds (
    bed_id       TEXT PRIMARY KEY,
    ward_id      TEXT NOT NULL,
    status       TEXT NOT NULL DEFAULT 'free'
                 CHECK (status IN ('free', 'occupied', 'cleaning', 'reserved', 'blocked')),
    encounter_id TEXT REFERENCES encounters(encounter_id)
);

CREATE TABLE IF NOT EXISTS orders (
    order_id     TEXT PRIMARY KEY,
    patient_id   TEXT NOT NULL REFERENCES patients(patient_id),
    encounter_id TEXT REFERENCES encounters(encounter_id),
    test_codes   TEXT NOT NULL,
    priority     TEXT NOT NULL DEFAULT 'routine'
                 CHECK (priority IN ('routine', 'urgent', 'stat')),
    status       TEXT NOT NULL DEFAULT 'awaiting_lab'
                 CHECK (status IN ('awaiting_lab', 'in_progress', 'result_ready', 'verified', 'cancelled'))
);

CREATE TABLE IF NOT EXISTS results (
    result_id   TEXT PRIMARY KEY,
    order_id    TEXT NOT NULL REFERENCES orders(order_id),
    patient_id  TEXT NOT NULL REFERENCES patients(patient_id),
    author_id   TEXT NOT NULL,
    verifier_id TEXT,
    values_json TEXT NOT NULL,
    status      TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'verified'))
);

CREATE TABLE IF NOT EXISTS stock (
    medication_code TEXT PRIMARY KEY,
    quantity        INTEGER NOT NULL DEFAULT 0,
    unit            TEXT NOT NULL DEFAULT 'unit'
);

CREATE TABLE IF NOT EXISTS schedules (
    procedure_id     TEXT PRIMARY KEY,
    patient_id       TEXT NOT NULL REFERENCES patients(patient_id),
    modality_or_room TEXT NOT NULL,
    scheduled_at     TEXT NOT NULL,
    status           TEXT NOT NULL DEFAULT 'scheduled'
                     CHECK (status IN ('scheduled', 'ready', 'completed', 'cancelled'))
);

CREATE TABLE IF NOT EXISTS referrals (
    referral_id         TEXT PRIMARY KEY,
    patient_id          TEXT NOT NULL REFERENCES patients(patient_id),
    destination         TEXT NOT NULL,
    reason              TEXT,
    attached_result_ids TEXT NOT NULL DEFAULT '[]'
);

-- ============================================================
-- LOCAL: auth & care relationships
-- ============================================================
CREATE TABLE IF NOT EXISTS users (
    user_id      TEXT PRIMARY KEY,
    username     TEXT NOT NULL UNIQUE,
    password_hash TEXT NOT NULL,
    role         TEXT NOT NULL,
    department   TEXT,
    display_name TEXT
);

CREATE TABLE IF NOT EXISTS care_relationships (
    clinician_id TEXT NOT NULL,
    patient_id   TEXT NOT NULL REFERENCES patients(patient_id),
    started_at   TEXT NOT NULL,
    ended_at     TEXT,
    PRIMARY KEY (clinician_id, patient_id)
);

-- ============================================================
-- PHASE 7: Warehouse & Inventory
-- ============================================================
CREATE TABLE IF NOT EXISTS inventory_items (
    item_id        TEXT PRIMARY KEY,
    name           TEXT NOT NULL,
    category       TEXT NOT NULL,
    unit           TEXT NOT NULL,
    reorder_level  INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_batches (
    batch_id       TEXT PRIMARY KEY,
    item_id        TEXT NOT NULL REFERENCES inventory_items(item_id),
    quantity       INTEGER NOT NULL CHECK (quantity >= 0),
    expiry_date    TEXT NOT NULL,
    supplier       TEXT NOT NULL,
    received_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS stock_movements (
    movement_id    TEXT PRIMARY KEY,
    item_id        TEXT NOT NULL REFERENCES inventory_items(item_id),
    batch_id       TEXT REFERENCES inventory_batches(batch_id),
    direction      TEXT NOT NULL CHECK (direction IN ('in', 'out')),
    quantity       INTEGER NOT NULL CHECK (quantity > 0),
    reason         TEXT NOT NULL,
    authorized_by  TEXT NOT NULL,
    created_at     TEXT NOT NULL
);

-- ============================================================
-- PHASE 7: Inter-Hospital Transfers
-- ============================================================
CREATE TABLE IF NOT EXISTS patient_transfers (
    transfer_id        TEXT PRIMARY KEY,
    origin_org         TEXT NOT NULL,
    destination_org    TEXT NOT NULL,
    patient_id         TEXT NOT NULL,
    clinical_summary   TEXT NOT NULL,
    urgency            TEXT NOT NULL CHECK (urgency IN ('routine', 'urgent', 'emergent')),
    reason             TEXT NOT NULL,
    status             TEXT NOT NULL CHECK (status IN ('proposed', 'accepted', 'rejected', 'departed', 'arrived')),
    assigned_attending TEXT,
    assigned_bed_id    TEXT,
    rejection_reason   TEXT,
    new_encounter_id   TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
);

-- ============================================================
-- PHASE 7: Multi-Node Synchronization & Conflict Resolution
-- ============================================================
CREATE TABLE IF NOT EXISTS sync_inbox (
    inbox_id        TEXT PRIMARY KEY,
    idempotency_key TEXT NOT NULL UNIQUE,
    source_org_id   TEXT NOT NULL,
    entry_id        TEXT NOT NULL,
    status          TEXT NOT NULL CHECK (status IN ('RECEIVED', 'PROCESSED', 'CONFLICT')),
    received_at     TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conflict_records (
    conflict_id     TEXT PRIMARY KEY,
    entry_id_a      TEXT NOT NULL,
    entry_id_b      TEXT NOT NULL,
    field           TEXT NOT NULL,
    resolution      TEXT NOT NULL CHECK (resolution IN ('pending', 'resolved')),
    resolved_by     TEXT,
    resolved_at     TEXT,
    notes           TEXT
);

-- ============================================================
-- PHASE 7: Clinical Records Extension
-- ============================================================
CREATE TABLE IF NOT EXISTS clinical_notes (
    note_id       TEXT PRIMARY KEY,
    patient_id    TEXT NOT NULL REFERENCES patients(patient_id),
    encounter_id  TEXT,
    author_id     TEXT NOT NULL,
    category      TEXT NOT NULL,
    content       TEXT NOT NULL,
    created_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clinical_observations (
    observation_id TEXT PRIMARY KEY,
    patient_id     TEXT NOT NULL REFERENCES patients(patient_id),
    encounter_id   TEXT,
    author_id      TEXT NOT NULL,
    loinc_code     TEXT NOT NULL,
    value          TEXT NOT NULL,
    unit           TEXT,
    recorded_at    TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS clinical_diagnoses (
    diagnosis_id  TEXT PRIMARY KEY,
    patient_id    TEXT NOT NULL REFERENCES patients(patient_id),
    encounter_id  TEXT,
    author_id     TEXT NOT NULL,
    icd10_code    TEXT NOT NULL,
    description   TEXT NOT NULL,
    confidence    TEXT NOT NULL CHECK (confidence IN ('provisional', 'confirmed', 'differential')),
    status        TEXT NOT NULL CHECK (status IN ('active', 'resolved', 'ruled_out')),
    share_class   TEXT NOT NULL DEFAULT 'LOCAL_ONLY' CHECK (share_class IN ('LOCAL_ONLY', 'SHAREABLE', 'SHARED')),
    created_at    TEXT NOT NULL
);

-- ============================================================
-- PHASE 7: Notifications & Workflow State Machine
-- ============================================================
CREATE TABLE IF NOT EXISTS notifications (
    notification_id TEXT PRIMARY KEY,
    user_id         TEXT NOT NULL,
    category        TEXT NOT NULL,
    title           TEXT NOT NULL,
    body            TEXT NOT NULL,
    reference_id    TEXT,
    read_at         TEXT,
    created_at      TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS workflow_states (
    workflow_id     TEXT PRIMARY KEY,
    entity_type     TEXT NOT NULL,
    entity_id       TEXT NOT NULL,
    current_state   TEXT NOT NULL CHECK (current_state IN ('created', 'accepted', 'in_progress', 'completed', 'rejected')),
    history_json    TEXT NOT NULL DEFAULT '[]',
    updated_at      TEXT NOT NULL
);

-- ============================================================
-- CONFIG: reference data (seeded by seed/config-fixtures.ts)
-- ============================================================
CREATE TABLE IF NOT EXISTS wards (
    ward_id   TEXT PRIMARY KEY,
    name      TEXT NOT NULL,
    type      TEXT NOT NULL,
    bed_count INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS lab_tests (
    test_code        TEXT PRIMARY KEY,
    name             TEXT NOT NULL,
    unit             TEXT,
    default_priority TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS exams (
    exam_code            TEXT PRIMARY KEY,
    name                 TEXT NOT NULL,
    default_duration_min INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS triage_levels (
    level INTEGER PRIMARY KEY,
    label TEXT NOT NULL,
    color TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS services (
    service_id TEXT PRIMARY KEY,
    name       TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS org_config (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS workflow_steps (
    workflow   TEXT NOT NULL,
    step_index INTEGER NOT NULL,
    label      TEXT NOT NULL,
    PRIMARY KEY (workflow, step_index)
);

-- ============================================================
-- Referrals received from / answered by peer hospitals
-- ============================================================
CREATE TABLE IF NOT EXISTS incoming_referrals (
    referral_id   TEXT PRIMARY KEY,
    source_org_id TEXT NOT NULL,
    packet_json   TEXT NOT NULL,
    status        TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'accepted', 'declined')),
    note          TEXT,
    response_entry_id TEXT,
    received_at   TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS referral_responses (
    referral_id TEXT PRIMARY KEY,
    status      TEXT NOT NULL CHECK (status IN ('accepted', 'declined')),
    note        TEXT,
    from_org_id TEXT NOT NULL,
    received_at TEXT NOT NULL
);
