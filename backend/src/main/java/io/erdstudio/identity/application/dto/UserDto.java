package io.erdstudio.identity.application.dto;

import io.erdstudio.identity.domain.AppUser;
import java.time.Instant;
import java.util.UUID;

public record UserDto(UUID id, String email, String displayName, Instant createdAt) {

    public static UserDto from(AppUser user) {
        return new UserDto(user.getId(), user.getEmail(), user.getDisplayName(),
                user.getCreatedAt());
    }
}
