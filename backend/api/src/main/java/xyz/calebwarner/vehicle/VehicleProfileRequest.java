package xyz.calebwarner.vehicle;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import xyz.calebwarner.text.VisibleName;

/** The fields of the Owner and Vehicle can be blank, but not missing. */
public record VehicleProfileRequest(
        @VisibleName String name,
        @NotNull @Valid OwnerFields owner,
        @NotNull @Valid VehicleFields vehicle) {
}
