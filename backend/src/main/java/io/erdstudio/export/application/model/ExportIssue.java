package io.erdstudio.export.application.model;

/** A validation/export diagnostic returned to the workspace UI. */
public record ExportIssue(String severity, String code, String message) {

    public static ExportIssue error(String code, String message) {
        return new ExportIssue("ERROR", code, message);
    }

    public static ExportIssue warning(String code, String message) {
        return new ExportIssue("WARNING", code, message);
    }
}
