package xyz.calebwarner.vehicle;

/** A saved Vehicle and Owner that can be picked to fill in the form. */
public record VehicleProfile(String name, Owner owner, Vehicle vehicle) {
}
