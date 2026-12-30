package xyz.calebwarner.vehicle;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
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

import java.util.List;

@RestController
@LocalOnly
@RequestMapping("/vehicle/profiles")
class VehicleProfileController {

    private final VehicleProfiles profiles;
    private final CurrentUser user;

    VehicleProfileController(VehicleProfiles profiles, CurrentUser user) {
        this.profiles = profiles;
        this.user = user;
    }

    @GetMapping
    List<VehicleProfileSummaryResponse> list() {
        return profiles.list(user.id()).stream()
                .map(profile -> new VehicleProfileSummaryResponse(profile.id(), profile.name()))
                .toList();
    }

    @GetMapping("/{id}")
    VehicleProfileResponse get(@PathVariable long id) {
        return profiles.find(user.id(), id)
                .map(profile -> toResponse(id, profile))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    VehicleProfileResponse create(@Valid @RequestBody VehicleProfileRequest request) {
        VehicleProfile profile = toProfile(request);
        return toResponse(profiles.create(user.id(), profile), profile);
    }

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void update(@PathVariable long id, @Valid @RequestBody VehicleProfileRequest request) {
        requireFound(profiles.update(user.id(), id, toProfile(request)));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id) {
        requireFound(profiles.delete(user.id(), id));
    }

    private static void requireFound(boolean found) {
        if (!found) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    private static VehicleProfile toProfile(VehicleProfileRequest request) {
        OwnerFields owner = request.owner();
        VehicleFields vehicle = request.vehicle();
        return new VehicleProfile(
                request.name(),
                new Owner(owner.name(), owner.address1(), owner.address2(), owner.phone(), owner.email()),
                new Vehicle(vehicle.make(), vehicle.model(), vehicle.year(), vehicle.licensePlate(), vehicle.vin()));
    }

    private static VehicleProfileResponse toResponse(long id, VehicleProfile profile) {
        Owner owner = profile.owner();
        Vehicle vehicle = profile.vehicle();
        return new VehicleProfileResponse(
                id,
                profile.name(),
                new OwnerFields(owner.name(), owner.address1(), owner.address2(), owner.phone(), owner.email()),
                new VehicleFields(
                        vehicle.make(), vehicle.model(), vehicle.year(), vehicle.licensePlate(), vehicle.vin()));
    }
}
