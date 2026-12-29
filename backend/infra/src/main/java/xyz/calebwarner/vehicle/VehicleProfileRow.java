package xyz.calebwarner.vehicle;

/** A row of vehicle_profile. A new one has no id yet. */
record VehicleProfileRow(
        Long id,
        long userId,
        String name,
        String ownerName,
        String address1,
        String address2,
        String phone,
        String email,
        String make,
        String model,
        String year,
        String licensePlate,
        String vin) {

    static VehicleProfileRow of(Long id, long userId, VehicleProfile profile) {
        Owner owner = profile.owner();
        Vehicle vehicle = profile.vehicle();
        return new VehicleProfileRow(
                id,
                userId,
                profile.name(),
                owner.name(), owner.address1(), owner.address2(), owner.phone(), owner.email(),
                vehicle.make(), vehicle.model(), vehicle.year(), vehicle.licensePlate(), vehicle.vin());
    }

    VehicleProfile toProfile() {
        return new VehicleProfile(
                name,
                new Owner(ownerName, address1, address2, phone, email),
                new Vehicle(make, model, year, licensePlate, vin));
    }
}
