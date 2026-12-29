package xyz.calebwarner.vehicle;

import java.util.List;
import java.util.Optional;

/** The stored Vehicle profiles. One that belongs to another user is treated as if it did not exist. */
public interface VehicleProfiles {

    List<VehicleProfileSummary> list(long userId);

    Optional<VehicleProfile> find(long userId, long id);

    /** Returns the id of the new Vehicle profile. */
    long create(long userId, VehicleProfile profile);

    /** Returns whether there was one to update. */
    boolean update(long userId, long id, VehicleProfile profile);

    /** Returns whether there was one to delete. */
    boolean delete(long userId, long id);
}
