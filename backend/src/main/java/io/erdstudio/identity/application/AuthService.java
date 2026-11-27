package io.erdstudio.identity.application;

import io.erdstudio.identity.application.dto.AuthResponse;
import io.erdstudio.identity.application.dto.LoginRequest;
import io.erdstudio.identity.application.dto.RegisterRequest;
import io.erdstudio.identity.application.dto.UserDto;
import io.erdstudio.identity.domain.AppUser;
import io.erdstudio.identity.domain.AppUserRepository;
import io.erdstudio.identity.domain.RefreshToken;
import io.erdstudio.identity.domain.RefreshTokenRepository;
import io.erdstudio.shared.api.ApiException;
import io.erdstudio.shared.security.JwtService;
import java.time.Clock;
import java.time.Instant;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/** Registration, login, token rotation and logout use cases. */
@Service
public class AuthService {

    private final AppUserRepository userRepository;
    private final RefreshTokenRepository refreshTokenRepository;
    private final AuthenticationManager authenticationManager;
    private final PasswordEncoder passwordEncoder;
    private final JwtService jwtService;
    private final Clock clock;
    private final long accessTokenTtlSeconds;

    public AuthService(
            AppUserRepository userRepository,
            RefreshTokenRepository refreshTokenRepository,
            AuthenticationManager authenticationManager,
            PasswordEncoder passwordEncoder,
            JwtService jwtService,
            Clock clock,
            @Value("${security.jwt.access-token-ttl-seconds}") long accessTokenTtlSeconds) {
        this.userRepository = userRepository;
        this.refreshTokenRepository = refreshTokenRepository;
        this.authenticationManager = authenticationManager;
        this.passwordEncoder = passwordEncoder;
        this.jwtService = jwtService;
        this.clock = clock;
        this.accessTokenTtlSeconds = accessTokenTtlSeconds;
    }

    @Transactional
    public AuthResponse register(RegisterRequest request) {
        if (userRepository.existsByEmailIgnoreCase(request.email())) {
            throw new ApiException(HttpStatus.CONFLICT, "EMAIL_IN_USE",
                    "An account with this email already exists");
        }
        var user = new AppUser(
                request.email().trim().toLowerCase(),
                passwordEncoder.encode(request.password()),
                request.displayName().trim());
        return issueTokenPair(userRepository.save(user));
    }

    @Transactional
    public AuthResponse login(LoginRequest request) {
        authenticationManager.authenticate(new UsernamePasswordAuthenticationToken(
                request.email(), request.password()));
        var user = userRepository.findByEmailIgnoreCase(request.email())
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED,
                        "INVALID_CREDENTIALS", "Invalid email or password"));
        return issueTokenPair(user);
    }

    @Transactional
    public AuthResponse refresh(String rawRefreshToken) {
        String hash = jwtService.hashToken(rawRefreshToken);
        var stored = refreshTokenRepository.findByTokenHash(hash)
                .orElseThrow(() -> new ApiException(HttpStatus.UNAUTHORIZED,
                        "INVALID_REFRESH_TOKEN", "Refresh token is not recognized"));

        if (!stored.isUsable(clock.instant())) {
            throw new ApiException(HttpStatus.UNAUTHORIZED,
                    "INVALID_REFRESH_TOKEN", "Refresh token has expired or been revoked");
        }

        stored.revoke(clock.instant());
        refreshTokenRepository.save(stored);
        return issueTokenPair(stored.getUser());
    }

    @Transactional
    public void logout(String rawRefreshToken) {
        String hash = jwtService.hashToken(rawRefreshToken);
        refreshTokenRepository.findByTokenHash(hash).ifPresent(token ->
                token.revoke(clock.instant()));
    }

    @Transactional(readOnly = true)
    public UserDto currentUser(UUID userId) {
        var user = userRepository.findById(userId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND,
                        "USER_NOT_FOUND", "User account no longer exists"));
        return UserDto.from(user);
    }

    private AuthResponse issueTokenPair(AppUser user) {
        String accessToken = jwtService.issueAccessToken(user.getId(), user.getEmail());
        String refreshToken = jwtService.generateRefreshToken();
        Instant expiresAt = clock.instant().plusSeconds(jwtService.refreshTokenTtlSeconds());
        refreshTokenRepository.save(new RefreshToken(
                user, jwtService.hashToken(refreshToken), expiresAt));

        return new AuthResponse(
                accessToken,
                refreshToken,
                "Bearer",
                accessTokenTtlSeconds,
                UserDto.from(user));
    }
}
