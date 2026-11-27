-- Normalized diagram semantics: tables, columns, relationships, indexes.

CREATE TABLE diagram_table (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    diagram_id  UUID NOT NULL REFERENCES diagram(id) ON DELETE CASCADE,
    name        VARCHAR(63) NOT NULL,
    description TEXT,
    pos_x       DOUBLE PRECISION NOT NULL DEFAULT 0,
    pos_y       DOUBLE PRECISION NOT NULL DEFAULT 0,
    width       INTEGER NOT NULL DEFAULT 260,
    height      INTEGER,
    fill_color  VARCHAR(20),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (diagram_id, name)
);

CREATE TRIGGER trg_diagram_table_updated_at
    BEFORE UPDATE ON diagram_table
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE diagram_column (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    table_id       UUID NOT NULL REFERENCES diagram_table(id) ON DELETE CASCADE,
    name           VARCHAR(63) NOT NULL,
    data_type      VARCHAR(64) NOT NULL,
    type_args      JSONB NOT NULL DEFAULT '{}'::jsonb,
    ordinal        INTEGER NOT NULL CHECK (ordinal >= 0),
    is_primary_key BOOLEAN NOT NULL DEFAULT false,
    is_nullable    BOOLEAN NOT NULL DEFAULT true,
    is_unique      BOOLEAN NOT NULL DEFAULT false,
    is_identity    BOOLEAN NOT NULL DEFAULT false,
    default_value  TEXT,
    comment        TEXT,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (table_id, name),
    UNIQUE (table_id, ordinal)
);

CREATE TRIGGER trg_diagram_column_updated_at
    BEFORE UPDATE ON diagram_column
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE relationship (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    diagram_id      UUID NOT NULL REFERENCES diagram(id) ON DELETE CASCADE,
    kind            VARCHAR(16) NOT NULL
        CHECK (kind IN ('DATABASE', 'APPLICATION')),
    name            VARCHAR(120),
    cardinality     VARCHAR(20) NOT NULL
        CHECK (cardinality IN ('ONE_TO_ONE', 'ONE_TO_MANY', 'MANY_TO_ONE', 'MANY_TO_MANY')),
    source_table_id UUID NOT NULL REFERENCES diagram_table(id) ON DELETE CASCADE,
    target_table_id UUID NOT NULL REFERENCES diagram_table(id) ON DELETE CASCADE,
    source_alias    VARCHAR(40),
    target_alias    VARCHAR(40),
    join_type       VARCHAR(20)
        CHECK (join_type IS NULL OR join_type IN ('INNER', 'LEFT', 'RIGHT', 'FULL_OUTER')),
    constraint_name VARCHAR(63),
    on_delete       VARCHAR(20)
        CHECK (on_delete IS NULL OR on_delete IN
            ('NO_ACTION', 'RESTRICT', 'CASCADE', 'SET_NULL', 'SET_DEFAULT')),
    on_update       VARCHAR(20)
        CHECK (on_update IS NULL OR on_update IN
            ('NO_ACTION', 'RESTRICT', 'CASCADE', 'SET_NULL', 'SET_DEFAULT')),
    is_deferrable   BOOLEAN NOT NULL DEFAULT false,
    description     TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    CONSTRAINT ck_relationship_join_type CHECK (
        kind = 'APPLICATION' OR (kind = 'DATABASE' AND join_type IS NULL)
    )
);

CREATE TRIGGER trg_relationship_updated_at
    BEFORE UPDATE ON relationship
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE relationship_column (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    relationship_id  UUID NOT NULL REFERENCES relationship(id) ON DELETE CASCADE,
    ordinal          INTEGER NOT NULL CHECK (ordinal >= 0),
    source_column_id UUID NOT NULL REFERENCES diagram_column(id) ON DELETE CASCADE,
    target_column_id UUID NOT NULL REFERENCES diagram_column(id) ON DELETE CASCADE,
    operator         VARCHAR(10) NOT NULL DEFAULT '=',
    UNIQUE (relationship_id, ordinal)
);

CREATE TABLE table_index (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    table_id    UUID NOT NULL REFERENCES diagram_table(id) ON DELETE CASCADE,
    name        VARCHAR(63) NOT NULL,
    is_unique   BOOLEAN NOT NULL DEFAULT false,
    method      VARCHAR(16) NOT NULL DEFAULT 'btree'
        CHECK (method IN ('btree', 'hash', 'gin', 'gist')),
    where_clause TEXT,
    UNIQUE (table_id, name)
);

CREATE TABLE index_column (
    index_id      UUID NOT NULL REFERENCES table_index(id) ON DELETE CASCADE,
    column_id     UUID NOT NULL REFERENCES diagram_column(id) ON DELETE CASCADE,
    ordinal       INTEGER NOT NULL CHECK (ordinal >= 0),
    is_descending BOOLEAN NOT NULL DEFAULT false,
    PRIMARY KEY (index_id, ordinal)
);

CREATE INDEX idx_diagram_table_diagram_id ON diagram_table (diagram_id);
CREATE INDEX idx_diagram_column_table_id ON diagram_column (table_id);
CREATE INDEX idx_relationship_diagram_id ON relationship (diagram_id);
CREATE INDEX idx_relationship_source_table ON relationship (source_table_id);
CREATE INDEX idx_relationship_target_table ON relationship (target_table_id);
CREATE INDEX idx_relationship_column_relationship ON relationship_column (relationship_id);
CREATE INDEX idx_table_index_table_id ON table_index (table_id);
CREATE INDEX idx_index_column_index_id ON index_column (index_id);
