package io.erdstudio.export.application.dto;

import io.erdstudio.export.application.model.ExportIssue;
import java.util.List;

/** SQL preview payload with one script per selected service. */
public record SqlPreviewResponse(List<SqlFileDto> files, List<ExportIssue> issues) {
}
