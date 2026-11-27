package io.erdstudio.export.application.model;

import java.util.Map;
import java.util.UUID;

/** A relationship projected from the canonical document for export generation. */
public record ExportRelationshipModel(
        UUID id,
        String kind,
        String name,
        String cardinality,
        UUID sourceTableId,
        UUID sourceColumnId,
        UUID targetTableId,
        UUID targetColumnId,
        String joinType,
        String constraintName,
        String onDelete,
        String onUpdate,
        boolean deferrable,
        String description,
        Map<String, Object> metadata) {

    public boolean isDatabase() {
        return "DATABASE".equalsIgnoreCase(kind);
    }
}
