package xyz.calebwarner.vehicle;

import jakarta.validation.constraints.NotNull;

public record OwnerFields(
        @NotNull String name,
        @NotNull String address1,
        @NotNull String address2,
        @NotNull String phone,
        @NotNull String email) {
}
