package io.erdstudio.diagram.application.dto;

import java.util.List;
import java.util.UUID;

public record DiagramDocumentDto(
        UUID id,
        UUID projectId,
        String name,
        String description,
        String databaseType,
        long revision,
        CanvasStateDto canvas,
        List<TableDto> tables,
        List<RelationshipDto> relationships) {
}
