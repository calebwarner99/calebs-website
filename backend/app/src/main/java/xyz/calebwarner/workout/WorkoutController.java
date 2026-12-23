package xyz.calebwarner.workout;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

import java.util.List;

@RestController
@RequestMapping("/workout/workouts")
class WorkoutController {

    private final Workouts workouts;

    WorkoutController(Workouts workouts) {
        this.workouts = workouts;
    }

    @GetMapping
    List<WorkoutSummaryResponse> list() {
        return workouts.list().stream()
                .map(workout -> new WorkoutSummaryResponse(workout.id(), workout.name()))
                .toList();
    }

    @GetMapping("/{id}")
    WorkoutResponse get(@PathVariable long id) {
        Workout workout = workouts.find(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
        return new WorkoutResponse(
                workout.id(),
                workout.name(),
                workout.exercises().stream()
                        .map(exercise -> new ExerciseResponse(exercise.name(), exercise.durationSeconds()))
                        .toList());
    }
}
