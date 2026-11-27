package io.erdstudio.diagram.application.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record CreateDiagramRequest(
        @NotBlank @Size(max = 150) String name,
        String description,
        String databaseType) {
}
