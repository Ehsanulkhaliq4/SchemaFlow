package io.erdstudio.health;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import io.erdstudio.AbstractIntegrationTest;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureTestRestTemplate;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureTestRestTemplate
class HealthIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void healthEndpointReportsApiAndDatabaseUp() throws Exception {
        var response = restTemplate.getForEntity("/api/v1/health", String.class);

        assertEquals(HttpStatus.OK, response.getStatusCode());
        JsonNode body = objectMapper.readTree(response.getBody());
        assertTrue(body.path("success").asBoolean());
        assertEquals("UP", body.at("/data/status").asText());
        assertEquals("UP", body.at("/data/database").asText());
    }

    @Test
    void flywayCreatedTheCompleteMetadataSchema() {
        List<String> tables = jdbcTemplate.queryForList(
                "SELECT table_name FROM information_schema.tables "
                        + "WHERE table_schema = 'public' ORDER BY table_name",
                String.class);

        assertTrue(tables.containsAll(List.of(
                "app_user",
                "refresh_token",
                "project",
                "diagram",
                "diagram_version",
                "diagram_table",
                "diagram_column",
                "relationship",
                "relationship_column",
                "table_index",
                "index_column",
                "connection_profile",
                "schema_snapshot",
                "schema_sync_run",
                "sql_execution_log",
                "audit_log")));
    }
}
