package io.erdstudio.health.application.dto;

import java.time.Instant;

public record HealthDto(
        String status,
        String database,
        String application,
        String version,
        Instant checkedAt) {
}
