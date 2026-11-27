-- Encrypted external database connection profiles and introspection snapshots.
-- Ciphertext, IV and key version are never exposed through any API DTO.

CREATE TABLE connection_profile (
    id                       UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id                 UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name                     VARCHAR(120) NOT NULL,
    host                     VARCHAR(255) NOT NULL,
    port                     INTEGER NOT NULL DEFAULT 5432 CHECK (port BETWEEN 1 AND 65535),
    database_name            VARCHAR(63) NOT NULL,
    username                 VARCHAR(63) NOT NULL,
    password_cipher          BYTEA NOT NULL,
    password_iv              BYTEA NOT NULL,
    key_version              INTEGER NOT NULL DEFAULT 1,
    ssl_mode                 VARCHAR(16) NOT NULL DEFAULT 'require'
        CHECK (ssl_mode IN ('disable', 'allow', 'prefer', 'require', 'verify-ca', 'verify-full')),
    ssl_root_cert_ref        TEXT,
    application_name         VARCHAR(63),
    connect_timeout_seconds  INTEGER NOT NULL DEFAULT 10,
    last_tested_at           TIMESTAMPTZ,
    last_test_status         VARCHAR(16),
    created_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at               TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (owner_id, name)
);

CREATE TRIGGER trg_connection_profile_updated_at
    BEFORE UPDATE ON connection_profile
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE schema_snapshot (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id UUID NOT NULL REFERENCES connection_profile(id) ON DELETE CASCADE,
    captured_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    database_type VARCHAR(20) NOT NULL DEFAULT 'POSTGRESQL',
    content_hash  CHAR(64) NOT NULL,
    metadata      JSONB NOT NULL
);

CREATE INDEX idx_connection_profile_owner_id ON connection_profile (owner_id);
CREATE INDEX idx_schema_snapshot_connection_id ON schema_snapshot (connection_id, captured_at DESC);
