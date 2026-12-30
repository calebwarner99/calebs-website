package xyz.calebwarner.vehicle;

/** The person who owns the Vehicle. Any field can be blank. */
public record Owner(String name, String address1, String address2, String phone, String email) {
}
