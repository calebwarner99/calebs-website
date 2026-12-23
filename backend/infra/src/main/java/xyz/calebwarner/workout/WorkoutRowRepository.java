package xyz.calebwarner.workout;

import org.springframework.data.jdbc.repository.query.Query;
import org.springframework.data.repository.Repository;

import java.util.List;
import java.util.Optional;

interface WorkoutRowRepository extends Repository<WorkoutRow, Long> {

    @Query("SELECT id, name FROM workout ORDER BY name, id")
    List<WorkoutSummary> findSummaries();

    Optional<WorkoutRow> findById(long id);
}
