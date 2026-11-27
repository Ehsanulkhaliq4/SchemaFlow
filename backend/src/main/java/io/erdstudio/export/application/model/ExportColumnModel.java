package io.erdstudio.export.application.model;

import java.util.Map;
import java.util.UUID;

/** A column projected from the canonical document for export generation. */
public record ExportColumnModel(
        UUID id,
        String name,
        String dataType,
        Map<String, Object> typeArgs,
        int ordinal,
        boolean primaryKey,
        boolean nullable,
        boolean unique,
        boolean identity,
        String defaultValue,
        String comment,
        Map<String, Object> metadata,
        UUID foreignKeyTargetTableId,
        String foreignKeyTargetTableName,
        String foreignKeyTargetColumnName) {

    public boolean foreignKey() {
        return foreignKeyTargetTableId != null;
    }
}
