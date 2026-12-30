package xyz.calebwarner.workout;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import xyz.calebwarner.CurrentUser;
import xyz.calebwarner.LocalOnly;

/** Creates, changes and deletes the user's own Workouts. Its path differs from the public one: see LocalOnly. */
@RestController
@LocalOnly
@RequestMapping("/workout/my-workouts")
class MyWorkoutController {

    private final Workouts workouts;
    private final CurrentUser user;

    MyWorkoutController(Workouts workouts, CurrentUser user) {
        this.workouts = workouts;
        this.user = user;
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    WorkoutResponse create(@Valid @RequestBody WorkoutRequest request) {
        Workout workout = toWorkout(request);
        return WorkoutController.toResponse(workouts.create(user.id(), workout), workout);
    }

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void update(@PathVariable long id, @Valid @RequestBody WorkoutRequest request) {
        requireFound(workouts.update(user.id(), id, toWorkout(request)));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id) {
        requireFound(workouts.delete(user.id(), id));
    }

    private static void requireFound(boolean found) {
        if (!found) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    private static Workout toWorkout(WorkoutRequest request) {
        return new Workout(
                request.name(),
                request.exercises().stream()
                        .map(exercise -> new Exercise(exercise.name(), exercise.durationSeconds()))
                        .toList());
    }
}
