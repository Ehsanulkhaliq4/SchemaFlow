package io.erdstudio.diagram.application.dto;

import java.time.Instant;
import java.util.UUID;

public record DiagramSummaryDto(
        UUID id,
        UUID projectId,
        String name,
        String description,
        String databaseType,
        long revision,
        Instant updatedAt) {
}
