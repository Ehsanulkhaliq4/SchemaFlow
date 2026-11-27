package io.erdstudio.export.application.dto;

import io.erdstudio.export.application.model.ExportIssue;
import java.util.List;

/** Result of validating the current document before an export is generated. */
public record ExportValidationResponse(
        boolean valid,
        List<ExportIssue> errors,
        List<ExportIssue> warnings,
        int tableCount,
        int columnCount,
        int databaseRelationshipCount,
        int applicationRelationshipCount,
        List<String> services) {
}
