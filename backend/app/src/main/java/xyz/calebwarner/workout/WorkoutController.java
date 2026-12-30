package xyz.calebwarner.workout;

import org.springframework.beans.factory.ObjectProvider;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import xyz.calebwarner.CurrentUser;

import java.util.List;

/** Reads Workouts, for everyone: with local mode off there is no user, so only built-in ones. */
@RestController
@RequestMapping("/workout/workouts")
class WorkoutController {

    private final Workouts workouts;
    private final ObjectProvider<CurrentUser> user;

    WorkoutController(Workouts workouts, ObjectProvider<CurrentUser> user) {
        this.workouts = workouts;
        this.user = user;
    }

    @GetMapping
    List<WorkoutSummaryResponse> list() {
        return workouts.list(userId()).stream()
                .map(workout -> new WorkoutSummaryResponse(
                        workout.id(), workout.name(), workout.totalSeconds(), workout.builtIn()))
                .toList();
    }

    @GetMapping("/{id}")
    WorkoutResponse get(@PathVariable long id) {
        return workouts.find(userId(), id)
                .map(workout -> toResponse(id, workout))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    private Long userId() {
        CurrentUser currentUser = user.getIfAvailable();
        return currentUser == null ? null : currentUser.id();
    }

    static WorkoutResponse toResponse(long id, Workout workout) {
        return new WorkoutResponse(
                id,
                workout.name(),
                workout.exercises().stream()
                        .map(exercise -> new ExerciseFields(exercise.name(), exercise.durationSeconds()))
                        .toList());
    }
}
