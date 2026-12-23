package xyz.calebwarner.workout;

import org.springframework.data.relational.core.mapping.Table;

@Table("exercise")
record ExerciseRow(String name, int durationSeconds) {
}
