-- Schema synchronization previews, SQL execution logs and audit trail.

CREATE TABLE schema_sync_run (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    diagram_id        UUID NOT NULL REFERENCES diagram(id) ON DELETE CASCADE,
    connection_id     UUID NOT NULL REFERENCES connection_profile(id) ON DELETE RESTRICT,
    direction         VARCHAR(16) NOT NULL
        CHECK (direction IN ('DIAGRAM_TO_DB', 'DB_TO_DIAGRAM')),
    status            VARCHAR(20) NOT NULL DEFAULT 'PREVIEWED'
        CHECK (status IN ('PREVIEWED', 'CONFIRMED', 'APPLIED', 'FAILED', 'CANCELLED')),
    diff              JSONB NOT NULL,
    confirmation_token UUID,
    confirmed_at      TIMESTAMPTZ,
    started_by        UUID REFERENCES app_user(id),
    started_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at       TIMESTAMPTZ
);

CREATE TABLE sql_execution_log (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    connection_id  UUID REFERENCES connection_profile(id) ON DELETE SET NULL,
    diagram_id     UUID REFERENCES diagram(id) ON DELETE SET NULL,
    statement_count INTEGER NOT NULL,
    status         VARCHAR(16) NOT NULL CHECK (status IN ('SUCCESS', 'FAILED')),
    error_message  TEXT,
    duration_ms    INTEGER,
    executed_by    UUID REFERENCES app_user(id),
    executed_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_log (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    actor_id    UUID REFERENCES app_user(id) ON DELETE SET NULL,
    action      VARCHAR(80) NOT NULL,
    entity_type VARCHAR(80) NOT NULL,
    entity_id   UUID,
    metadata    JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_sync_run_diagram_id ON schema_sync_run (diagram_id, started_at DESC);
CREATE INDEX idx_sync_run_confirmation_token ON schema_sync_run (confirmation_token);
CREATE INDEX idx_sql_log_connection_id ON sql_execution_log (connection_id, executed_at DESC);
CREATE INDEX idx_audit_log_actor_id ON audit_log (actor_id, created_at DESC);
CREATE INDEX idx_audit_log_created_at ON audit_log (created_at DESC);
