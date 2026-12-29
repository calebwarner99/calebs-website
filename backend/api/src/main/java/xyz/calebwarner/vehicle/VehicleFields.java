package xyz.calebwarner.vehicle;

import jakarta.validation.constraints.NotNull;

public record VehicleFields(
        @NotNull String make,
        @NotNull String model,
        @NotNull String year,
        @NotNull String licensePlate,
        @NotNull String vin) {
}
