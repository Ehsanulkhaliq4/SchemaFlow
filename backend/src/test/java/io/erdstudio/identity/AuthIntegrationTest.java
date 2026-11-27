package io.erdstudio.identity;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import io.erdstudio.AbstractIntegrationTest;
import java.util.Map;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.resttestclient.TestRestTemplate;
import org.springframework.boot.resttestclient.autoconfigure.AutoConfigureTestRestTemplate;
import org.springframework.http.HttpEntity;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.HttpStatus;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@AutoConfigureTestRestTemplate
class AuthIntegrationTest extends AbstractIntegrationTest {

    @Autowired
    private TestRestTemplate restTemplate;

    @Autowired
    private ObjectMapper objectMapper;

    @Test
    void registerLoginRefreshLogoutAndProtectedEndpointWork() throws Exception {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        JsonNode registered = register(email, "SecurePass123!", "Test User");
        String accessToken = registered.at("/data/accessToken").asText();
        String refreshToken = registered.at("/data/refreshToken").asText();
        assertFalse(accessToken.isBlank());
        assertFalse(refreshToken.isBlank());

        var me = restTemplate.exchange("/api/v1/auth/me", HttpMethod.GET,
                bearer(accessToken), String.class);
        assertEquals(HttpStatus.OK, me.getStatusCode());
        assertEquals(email, objectMapper.readTree(me.getBody()).at("/data/email").asText());

        var refreshed = restTemplate.postForEntity("/api/v1/auth/refresh",
                Map.of("refreshToken", refreshToken), String.class);
        assertEquals(HttpStatus.OK, refreshed.getStatusCode());
        JsonNode refreshBody = objectMapper.readTree(refreshed.getBody());
        String newAccessToken = refreshBody.at("/data/accessToken").asText();
        String newRefreshToken = refreshBody.at("/data/refreshToken").asText();
        assertFalse(newAccessToken.isBlank());
        assertFalse(newRefreshToken.equals(refreshToken));

        var loggedOut = restTemplate.exchange("/api/v1/auth/logout", HttpMethod.POST,
                authenticatedBody(Map.of("refreshToken", newRefreshToken), newAccessToken),
                String.class);
        assertEquals(HttpStatus.OK, loggedOut.getStatusCode());

        var afterLogout = restTemplate.postForEntity("/api/v1/auth/refresh",
                Map.of("refreshToken", newRefreshToken), String.class);
        assertEquals(HttpStatus.UNAUTHORIZED, afterLogout.getStatusCode());
    }

    @Test
    void loginWithWrongPasswordReturnsUnauthorized() throws Exception {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        register(email, "SecurePass123!", "Test User");

        var response = restTemplate.postForEntity("/api/v1/auth/login",
                Map.of("email", email, "password", "WrongPassword123!"), String.class);

        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
    }

    @Test
    void duplicateRegistrationReturnsConflict() throws Exception {
        String email = "user-" + UUID.randomUUID() + "@example.com";
        register(email, "SecurePass123!", "Test User");

        var response = restTemplate.postForEntity("/api/v1/auth/register",
                Map.of("email", email.toUpperCase(), "password", "SecurePass123!",
                        "displayName", "Duplicate"), String.class);

        assertEquals(HttpStatus.CONFLICT, response.getStatusCode());
    }

    @Test
    void protectedEndpointWithoutTokenReturnsUnauthorized() {
        var response = restTemplate.getForEntity("/api/v1/auth/me", String.class);
        assertEquals(HttpStatus.UNAUTHORIZED, response.getStatusCode());
    }

    @Test
    void invalidRegistrationPayloadReturnsValidationError() {
        var response = restTemplate.postForEntity("/api/v1/auth/register",
                Map.of("email", "not-an-email", "password", "short", "displayName", ""),
                String.class);
        assertEquals(HttpStatus.BAD_REQUEST, response.getStatusCode());
    }

    private JsonNode register(String email, String password, String displayName)
            throws Exception {
        var response = restTemplate.postForEntity("/api/v1/auth/register",
                Map.of("email", email, "password", password, "displayName", displayName),
                String.class);
        assertEquals(HttpStatus.CREATED, response.getStatusCode());
        return objectMapper.readTree(response.getBody());
    }

    private HttpEntity<Void> bearer(String token) {
        return new HttpEntity<>(authHeaders(token));
    }

    private <T> HttpEntity<T> authenticatedBody(T body, String token) {
        return new HttpEntity<>(body, authHeaders(token));
    }

    private HttpHeaders authHeaders(String token) {
        HttpHeaders headers = new HttpHeaders();
        headers.setBearerAuth(token);
        return headers;
    }
}
