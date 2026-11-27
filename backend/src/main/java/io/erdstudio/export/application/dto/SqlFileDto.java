package io.erdstudio.export.application.dto;

/** A generated per-service PostgreSQL script. */
public record SqlFileDto(
        String serviceId,
        String serviceName,
        String fileName,
        String sql,
        int tableCount,
        int foreignKeyCount) {
}
