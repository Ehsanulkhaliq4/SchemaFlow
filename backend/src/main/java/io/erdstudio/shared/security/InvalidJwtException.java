package io.erdstudio.shared.security;

/** Raised when a bearer token is malformed, tampered with or expired. */
public class InvalidJwtException extends RuntimeException {

    public InvalidJwtException(String message) {
        super(message);
    }
}
