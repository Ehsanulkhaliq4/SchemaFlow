package io.erdstudio.diagram.application.dto;

import jakarta.validation.constraints.Size;
import java.util.List;

public record UpdateDiagramRequest(
        @Size(max = 150) String name,
        String description,
        String databaseType,
        long revision,
        CanvasStateDto canvas,
        List<TableDto> tables,
        List<RelationshipDto> relationships) {
}
