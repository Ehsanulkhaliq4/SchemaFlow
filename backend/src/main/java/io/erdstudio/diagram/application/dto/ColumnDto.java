package io.erdstudio.diagram.application.dto;

import java.util.Map;
import java.util.UUID;

public record ColumnDto(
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
        String comment) {
}
