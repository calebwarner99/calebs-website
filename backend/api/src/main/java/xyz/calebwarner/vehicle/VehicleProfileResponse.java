package xyz.calebwarner.vehicle;

public record VehicleProfileResponse(long id, String name, OwnerFields owner, VehicleFields vehicle) {
}
