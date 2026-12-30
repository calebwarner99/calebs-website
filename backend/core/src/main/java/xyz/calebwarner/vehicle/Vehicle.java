package xyz.calebwarner.vehicle;

/** The thing being maintained. Any field can be blank. */
public record Vehicle(String make, String model, String year, String licensePlate, String vin) {
}
