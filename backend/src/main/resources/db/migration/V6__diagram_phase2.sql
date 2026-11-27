-- Phase 2 invariants and list-query indexes.

ALTER TABLE relationship
    ADD CONSTRAINT ck_relationship_no_application_fk CHECK (
        kind <> 'APPLICATION' OR (
            constraint_name IS NULL
            AND on_delete IS NULL
            AND on_update IS NULL
            AND is_deferrable = false
        )
    );

CREATE INDEX idx_project_owner_updated ON project (owner_id, updated_at DESC);
CREATE INDEX idx_diagram_project_updated ON diagram (project_id, updated_at DESC);
