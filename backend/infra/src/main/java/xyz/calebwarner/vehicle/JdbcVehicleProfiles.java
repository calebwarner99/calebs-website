package xyz.calebwarner.vehicle;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.util.List;
import java.util.Optional;

/** Written as SQL, because a repository's own save would update by id without checking the user. */
@Component
class JdbcVehicleProfiles implements VehicleProfiles {

    private final JdbcClient jdbc;

    JdbcVehicleProfiles(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<VehicleProfileSummary> list(long userId) {
        return jdbc.sql("SELECT id, name FROM vehicle_profile WHERE user_id = :userId ORDER BY name, id")
                .param("userId", userId)
                .query(VehicleProfileSummary.class)
                .list();
    }

    @Override
    public Optional<VehicleProfile> find(long userId, long id) {
        return jdbc.sql("""
                        SELECT id, user_id, name, owner_name, address1, address2, phone, email,
                               make, model, year, license_plate, vin
                        FROM vehicle_profile
                        WHERE id = :id AND user_id = :userId
                        """)
                .param("id", id)
                .param("userId", userId)
                .query(VehicleProfileRow.class)
                .optional()
                .map(VehicleProfileRow::toProfile);
    }

    @Override
    public long create(long userId, VehicleProfile profile) {
        return jdbc.sql("""
                        INSERT INTO vehicle_profile (
                            user_id, name, owner_name, address1, address2, phone, email,
                            make, model, year, license_plate, vin)
                        VALUES (
                            :userId, :name, :ownerName, :address1, :address2, :phone, :email,
                            :make, :model, :year, :licensePlate, :vin)
                        RETURNING id
                        """)
                .paramSource(VehicleProfileRow.of(null, userId, profile))
                .query(Long.class)
                .single();
    }

    @Override
    public boolean update(long userId, long id, VehicleProfile profile) {
        return jdbc.sql("""
                        UPDATE vehicle_profile
                        SET name = :name, owner_name = :ownerName, address1 = :address1, address2 = :address2,
                            phone = :phone, email = :email, make = :make, model = :model, year = :year,
                            license_plate = :licensePlate, vin = :vin
                        WHERE id = :id AND user_id = :userId
                        """)
                .paramSource(VehicleProfileRow.of(id, userId, profile))
                .update() > 0;
    }

    @Override
    public boolean delete(long userId, long id) {
        return jdbc.sql("DELETE FROM vehicle_profile WHERE id = :id AND user_id = :userId")
                .param("id", id)
                .param("userId", userId)
                .update() > 0;
    }
}
