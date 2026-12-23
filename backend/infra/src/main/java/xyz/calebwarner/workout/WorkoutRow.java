package xyz.calebwarner.workout;

import org.springframework.data.annotation.Id;
import org.springframework.data.relational.core.mapping.MappedCollection;
import org.springframework.data.relational.core.mapping.Table;

import java.util.List;

@Table("workout")
record WorkoutRow(
        @Id long id,
        String name,
        @MappedCollection(idColumn = "workout_id", keyColumn = "position") List<ExerciseRow> exercises) {
}
