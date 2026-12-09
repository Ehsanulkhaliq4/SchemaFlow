package io.erdstudio.export.application;

import io.erdstudio.export.application.dto.ExcelPreviewResponse;
import io.erdstudio.export.application.dto.ExportRequest;
import io.erdstudio.export.application.dto.ExportValidationResponse;
import io.erdstudio.export.application.dto.SqlFileDto;
import io.erdstudio.export.application.dto.SqlPreviewResponse;
import io.erdstudio.export.application.model.ExportIssue;
import io.erdstudio.export.application.model.ExportModel;
import io.erdstudio.shared.api.ApiException;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.function.Supplier;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

/** Orchestrates validation, previewing and binary generation for all export targets. */
@Service
public class ExportFacade {

    private final ExportModelFactory modelFactory;
    private final ExportValidator validator;
    private final ExportScope scope;
    private final ExcelExportService excelExportService;
    private final SqlExportService sqlExportService;

    public ExportFacade(
            ExportModelFactory modelFactory,
            ExportValidator validator,
            ExportScope scope,
            ExcelExportService excelExportService,
            SqlExportService sqlExportService) {
        this.modelFactory = modelFactory;
        this.validator = validator;
        this.scope = scope;
        this.excelExportService = excelExportService;
        this.sqlExportService = sqlExportService;
    }

    public ExportValidationResponse validate(ExportRequest request) {
        Prepared prepared = prepare(request);
        List<ExportIssue> errors = filter(prepared.issues(), "ERROR");
        List<ExportIssue> warnings = filter(prepared.issues(), "WARNING");
        return new ExportValidationResponse(
                errors.isEmpty(),
                errors,
                warnings,
                prepared.model().tables().size(),
                prepared.model().tables().stream().mapToInt(table -> table.columns().size()).sum(),
                (int) prepared.model().relationships().stream()
                        .filter(rel -> "DATABASE".equalsIgnoreCase(rel.kind())).count(),
                (int) prepared.model().relationships().stream()
                        .filter(rel -> !"DATABASE".equalsIgnoreCase(rel.kind())).count(),
                prepared.model().services().stream().map(service -> service.name()).toList());
    }

    public ExcelPreviewResponse previewExcel(ExportRequest request) {
        Scoped scoped = scoped(request);
        return excelRequest(
                () -> excelExportService.preview(scoped.model(), scoped.warnings()),
                HttpStatus.UNPROCESSABLE_ENTITY,
                "EXCEL_EXPORT_INVALID");
    }

    public ExcelPreviewResponse previewExcel(
            ExportRequest request, byte[] template, String templateName) {
        Scoped scoped = scoped(request);
        return excelRequest(
                () -> excelExportService.preview(
                        scoped.model(), scoped.warnings(), template, templateName),
                HttpStatus.BAD_REQUEST,
                "INVALID_EXCEL_TEMPLATE");
    }

    public byte[] exportExcel(ExportRequest request) {
        Scoped scoped = scoped(request);
        return excelRequest(
                () -> excelExportService.generate(scoped.model(), scoped.warnings()),
                HttpStatus.UNPROCESSABLE_ENTITY,
                "EXCEL_EXPORT_INVALID");
    }

    public byte[] exportExcel(ExportRequest request, byte[] template) {
        Scoped scoped = scoped(request);
        return excelRequest(
                () -> excelExportService.generate(scoped.model(), scoped.warnings(), template),
                HttpStatus.BAD_REQUEST,
                "INVALID_EXCEL_TEMPLATE");
    }

    public SqlPreviewResponse previewSql(ExportRequest request) {
        Scoped scoped = scoped(request);
        List<SqlFileDto> files = sqlExportService.generate(scoped.model(), scoped.warnings());
        return new SqlPreviewResponse(files, scoped.warnings());
    }

    /** A generated file plus the human-readable name chosen for the download. */
    public record BinaryDownload(String fileName, byte[] bytes) {
    }

    public BinaryDownload exportSql(ExportRequest request) {
        ExportRequest single = request.serviceId() == null || request.serviceId().isBlank()
                ? request
                : new ExportRequest(
                        request.document(),
                        List.of(request.serviceId()),
                        request.safeTableIds(),
                        request.safeSheetMappings(),
                        request.serviceId());
        Scoped scoped = scoped(single);
        List<SqlFileDto> files = sqlExportService.generate(scoped.model(), scoped.warnings());
        SqlFileDto file = files.stream()
                .filter(item -> request.serviceId() == null
                        || request.serviceId().isBlank()
                        || item.serviceId().equals(request.serviceId()))
                .findFirst()
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "SERVICE_NOT_FOUND", "No SQL script was generated for that service"));
        return new BinaryDownload(file.fileName(), file.sql().getBytes(StandardCharsets.UTF_8));
    }

    public byte[] exportSqlZip(ExportRequest request) {
        Scoped scoped = scoped(request);
        List<SqlFileDto> files = sqlExportService.generate(scoped.model(), scoped.warnings());
        try (ByteArrayOutputStream output = new ByteArrayOutputStream();
             ZipOutputStream zip = new ZipOutputStream(output)) {
            for (SqlFileDto file : files) {
                zip.putNextEntry(new ZipEntry(safeZipName(file.fileName())));
                zip.write(file.sql().getBytes(StandardCharsets.UTF_8));
                zip.closeEntry();
            }
            zip.finish();
            return output.toByteArray();
        } catch (IOException exception) {
            throw new IllegalStateException("Unable to generate the SQL ZIP archive", exception);
        }
    }

    private Prepared prepare(ExportRequest request) {
        List<ExportIssue> issues = new ArrayList<>();
        ExportModel model = modelFactory.build(request.document(), request, issues);
        validator.validate(model, issues);
        return new Prepared(model, issues);
    }

    private Scoped scoped(ExportRequest request) {
        Prepared prepared = prepare(request);
        List<ExportIssue> errors = filter(prepared.issues(), "ERROR");
        if (!errors.isEmpty()) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY,
                    "EXPORT_VALIDATION_FAILED",
                    "Resolve export validation errors before downloading: "
                            + errors.getFirst().message());
        }
        List<ExportIssue> warnings = new ArrayList<>(filter(prepared.issues(), "WARNING"));
        ExportModel model = scope.apply(prepared.model(), request, warnings);
        return new Scoped(model, warnings);
    }

    private static List<ExportIssue> filter(List<ExportIssue> issues, String severity) {
        return issues.stream().filter(issue -> severity.equals(issue.severity())).toList();
    }

    private static <T> T excelRequest(
            Supplier<T> action, HttpStatus status, String code) {
        try {
            return action.get();
        } catch (IllegalArgumentException exception) {
            throw new ApiException(status, code, exception.getMessage());
        }
    }

    private static String safeZipName(String fileName) {
        return fileName == null ? "script.sql" : fileName.replaceAll("[\\\\/:*?\"<>|]", "_");
    }

    private record Prepared(ExportModel model, List<ExportIssue> issues) {
    }

    private record Scoped(ExportModel model, List<ExportIssue> warnings) {
    }
}
