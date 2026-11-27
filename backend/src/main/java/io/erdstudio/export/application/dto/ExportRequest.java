package io.erdstudio.export.application.dto;

import io.erdstudio.diagram.application.dto.DiagramDocumentDto;
import jakarta.validation.constraints.NotNull;
import java.util.List;
import java.util.Map;

/** Export request carrying the current canonical document and optional scope filters. */
public record ExportRequest(
        @NotNull DiagramDocumentDto document,
        List<String> serviceIds,
        List<String> tableIds,
        Map<String, String> sheetMappings,
        String serviceId) {

    public List<String> safeServiceIds() {
        return serviceIds == null ? List.of() : serviceIds;
    }

    public List<String> safeTableIds() {
        return tableIds == null ? List.of() : tableIds;
    }

    public Map<String, String> safeSheetMappings() {
        return sheetMappings == null ? Map.of() : sheetMappings;
    }
}
