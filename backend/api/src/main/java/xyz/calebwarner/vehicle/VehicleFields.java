package xyz.calebwarner.vehicle;

import xyz.calebwarner.text.StorableText;

public record VehicleFields(
        @StorableText String make,
        @StorableText String model,
        @StorableText String year,
        @StorableText String licensePlate,
        @StorableText String vin) {
}
