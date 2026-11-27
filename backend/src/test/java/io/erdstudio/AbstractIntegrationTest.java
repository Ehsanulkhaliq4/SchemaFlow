package io.erdstudio;

import java.nio.charset.StandardCharsets;
import java.util.Base64;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.postgresql.PostgreSQLContainer;

/** Shared PostgreSQL Testcontainer for Spring Boot integration tests. */
public abstract class AbstractIntegrationTest {

    private static final PostgreSQLContainer POSTGRES =
            new PostgreSQLContainer("postgres:17-alpine")
                    .withDatabaseName("erdstudio_test")
                    .withUsername("erdstudio_test")
                    .withPassword("erdstudio_test");

    static {
        POSTGRES.start();
    }

    @DynamicPropertySource
    static void datasourceProperties(DynamicPropertyRegistry registry) {
        registry.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        registry.add("spring.datasource.username", POSTGRES::getUsername);
        registry.add("spring.datasource.password", POSTGRES::getPassword);
        registry.add("security.jwt.secret", () -> Base64.getEncoder().encodeToString(
                "integration-test-secret-key-with-at-least-thirty-two-bytes".getBytes(
                        StandardCharsets.UTF_8)));
        registry.add("security.cors.allowed-origins", () -> "http://localhost:4200");
    }
}
