package io.erdstudio.diagram.application.dto;

import java.util.UUID;

public record RelationshipDto(
        UUID id,
        String kind,
        String name,
        String cardinality,
        UUID sourceTableId,
        UUID sourceColumnId,
        UUID targetTableId,
        UUID targetColumnId,
        String sourceAlias,
        String targetAlias,
        String joinType,
        String constraintName,
        String onDelete,
        String onUpdate,
        boolean deferrable,
        String description) {
}
