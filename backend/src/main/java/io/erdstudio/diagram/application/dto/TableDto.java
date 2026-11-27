package io.erdstudio.diagram.application.dto;

import java.util.List;
import java.util.UUID;

public record TableDto(
        UUID id,
        String name,
        String description,
        double x,
        double y,
        int width,
        Integer height,
        String fillColor,
        List<ColumnDto> columns) {
}
