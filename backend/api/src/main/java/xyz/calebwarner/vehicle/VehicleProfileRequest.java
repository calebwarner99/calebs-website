package xyz.calebwarner.vehicle;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;

/** The fields of the Owner and Vehicle can be blank, but not missing. */
public record VehicleProfileRequest(
        @NotBlank String name,
        @NotNull @Valid OwnerFields owner,
        @NotNull @Valid VehicleFields vehicle) {
}
