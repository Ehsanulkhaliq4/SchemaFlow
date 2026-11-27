-- Projects, diagrams and immutable diagram version snapshots.

CREATE TABLE project (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    owner_id    UUID NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    name        VARCHAR(150) NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (owner_id, name)
);

CREATE TRIGGER trg_project_updated_at
    BEFORE UPDATE ON project
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE diagram (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    project_id    UUID NOT NULL REFERENCES project(id) ON DELETE CASCADE,
    name          VARCHAR(150) NOT NULL,
    description   TEXT,
    database_type VARCHAR(20) NOT NULL DEFAULT 'POSTGRESQL'
        CHECK (database_type IN ('POSTGRESQL', 'MYSQL')),
    revision      BIGINT NOT NULL DEFAULT 1,
    canvas_state  JSONB NOT NULL DEFAULT '{"viewport":{"x":0,"y":0,"zoom":1},"selection":[]}'::jsonb,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by    UUID REFERENCES app_user(id),
    updated_by    UUID REFERENCES app_user(id),
    UNIQUE (project_id, name)
);

CREATE TRIGGER trg_diagram_updated_at
    BEFORE UPDATE ON diagram
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE diagram_version (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    diagram_id        UUID NOT NULL REFERENCES diagram(id) ON DELETE CASCADE,
    revision          BIGINT NOT NULL,
    semantic_snapshot JSONB NOT NULL,
    canvas_state      JSONB NOT NULL,
    change_summary    TEXT,
    created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by        UUID REFERENCES app_user(id),
    UNIQUE (diagram_id, revision)
);

CREATE INDEX idx_diagram_project_id ON diagram (project_id);
CREATE INDEX idx_diagram_version_diagram_id ON diagram_version (diagram_id, revision DESC);
