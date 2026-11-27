package io.erdstudio.shared.security;

import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.Base64;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.UUID;
import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * Issues and verifies HMAC-SHA256 JWT access tokens and opaque refresh tokens.
 * Implemented directly so no token-library version couples to the Spring Boot major line.
 */
@Component
public class JwtService {

    private static final String HMAC_ALGORITHM = "HmacSHA256";
    private static final SecureRandom RANDOM = new SecureRandom();

    private final byte[] secret;
    private final long accessTokenTtlSeconds;
    private final long refreshTokenTtlSeconds;
    private final Clock clock;
    private final ObjectMapper objectMapper;

    public JwtService(
            @Value("${security.jwt.secret}") String secret,
            @Value("${security.jwt.access-token-ttl-seconds}") long accessTokenTtlSeconds,
            @Value("${security.jwt.refresh-token-ttl-seconds}") long refreshTokenTtlSeconds,
            Clock clock,
            ObjectMapper objectMapper) {
        this.secret = decodeSecret(secret);
        this.accessTokenTtlSeconds = accessTokenTtlSeconds;
        this.refreshTokenTtlSeconds = refreshTokenTtlSeconds;
        this.clock = clock;
        this.objectMapper = objectMapper;
    }

    public String issueAccessToken(UUID userId, String email) {
        var now = clock.instant();
        Map<String, Object> claims = new LinkedHashMap<>();
        claims.put("sub", userId.toString());
        claims.put("email", email);
        claims.put("iat", now.getEpochSecond());
        claims.put("exp", now.plusSeconds(accessTokenTtlSeconds).getEpochSecond());
        claims.put("jti", UUID.randomUUID().toString());
        return sign(claims);
    }

    public AccessTokenClaims verifyAccessToken(String token) {
        String[] parts = token.split("\\.", -1);
        if (parts.length != 3) {
            throw new InvalidJwtException("Token must have three segments");
        }

        String expectedSignature = hmac(parts[0] + "." + parts[1]);
        if (!MessageDigest.isEqual(
                expectedSignature.getBytes(StandardCharsets.UTF_8),
                parts[2].getBytes(StandardCharsets.UTF_8))) {
            throw new InvalidJwtException("Token signature is invalid");
        }

        try {
            JsonNode payload = objectMapper.readTree(urlDecode(parts[1]));
            long expiresAt = payload.path("exp").asLong(0);
            if (expiresAt <= clock.instant().getEpochSecond()) {
                throw new InvalidJwtException("Token has expired");
            }
            String subject = payload.path("sub").asText(null);
            if (subject == null) {
                throw new InvalidJwtException("Token has no subject");
            }
            return new AccessTokenClaims(
                    UUID.fromString(subject), payload.path("email").asText(""), expiresAt);
        } catch (InvalidJwtException ex) {
            throw ex;
        } catch (Exception ex) {
            throw new InvalidJwtException("Token payload is malformed");
        }
    }

    /** Returns a high-entropy opaque token; only its SHA-256 hash is persisted. */
    public String generateRefreshToken() {
        byte[] bytes = new byte[32];
        RANDOM.nextBytes(bytes);
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    public long refreshTokenTtlSeconds() {
        return refreshTokenTtlSeconds;
    }

    public String hashToken(String rawToken) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(rawToken.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest);
        } catch (Exception ex) {
            throw new IllegalStateException("SHA-256 is not available", ex);
        }
    }

    private String sign(Map<String, Object> claims) {
        try {
            String header = encode(objectMapper.writeValueAsString(
                    Map.of("alg", "HS256", "typ", "JWT")));
            String payload = encode(objectMapper.writeValueAsString(claims));
            String signingInput = header + "." + payload;
            return signingInput + "." + hmac(signingInput);
        } catch (Exception ex) {
            throw new IllegalStateException("Could not sign access token", ex);
        }
    }

    private String hmac(String signingInput) {
        try {
            Mac mac = Mac.getInstance(HMAC_ALGORITHM);
            mac.init(new SecretKeySpec(secret, HMAC_ALGORITHM));
            return encode(mac.doFinal(signingInput.getBytes(StandardCharsets.UTF_8)));
        } catch (Exception ex) {
            throw new IllegalStateException("Could not compute token signature", ex);
        }
    }

    private static String encode(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }

    private static String encode(String value) {
        return encode(value.getBytes(StandardCharsets.UTF_8));
    }

    private static byte[] urlDecode(String value) {
        return Base64.getUrlDecoder().decode(value);
    }

    private static byte[] decodeSecret(String configured) {
        try {
            byte[] decoded = Base64.getDecoder().decode(configured);
            if (decoded.length >= 32) {
                return decoded;
            }
        } catch (IllegalArgumentException ignored) {
            // Fall through to the raw UTF-8 form (useful for local development).
        }
        byte[] raw = configured.getBytes(StandardCharsets.UTF_8);
        if (raw.length < 32) {
            throw new IllegalStateException(
                    "ERD_JWT_SECRET must decode to at least 32 bytes of key material");
        }
        return raw;
    }

    public record AccessTokenClaims(UUID userId, String email, long expiresAtEpochSeconds) {
    }
}
