package io.erdstudio.health.web;

import io.erdstudio.health.application.dto.HealthDto;
import io.erdstudio.shared.api.ApiResponse;
import java.time.Instant;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** Public liveness endpoint that also verifies metadata database connectivity. */
@RestController
@RequestMapping("/api/v1/health")
public class HealthController {

    private static final String VERSION = "0.1.0";

    private final JdbcTemplate jdbcTemplate;
    private final String applicationName;

    public HealthController(
            JdbcTemplate jdbcTemplate,
            @Value("${spring.application.name}") String applicationName) {
        this.jdbcTemplate = jdbcTemplate;
        this.applicationName = applicationName;
    }

    @GetMapping
    public ResponseEntity<ApiResponse<HealthDto>> health() {
        String databaseStatus = "UP";
        try {
            Integer result = jdbcTemplate.queryForObject("SELECT 1", Integer.class);
            if (result == null || result != 1) {
                databaseStatus = "DOWN";
            }
        } catch (Exception ex) {
            databaseStatus = "DOWN";
        }

        var body = ApiResponse.ok(new HealthDto(
                databaseStatus.equals("UP") ? "UP" : "DEGRADED",
                databaseStatus,
                applicationName,
                VERSION,
                Instant.now()));

        return ResponseEntity
                .status(databaseStatus.equals("UP") ? HttpStatus.OK : HttpStatus.SERVICE_UNAVAILABLE)
                .body(body);
    }
}
