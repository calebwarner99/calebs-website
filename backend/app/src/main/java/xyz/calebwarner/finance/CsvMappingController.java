package xyz.calebwarner.finance;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import xyz.calebwarner.CurrentUser;
import xyz.calebwarner.LocalOnly;

import java.util.List;

@RestController
@LocalOnly
@RequestMapping("/finance/csv-mappings")
class CsvMappingController {

    private final CsvMappings mappings;
    private final CurrentUser user;

    CsvMappingController(CsvMappings mappings, CurrentUser user) {
        this.mappings = mappings;
        this.user = user;
    }

    @GetMapping
    List<CsvMappingFields> list() {
        return mappings.list(user.id()).stream()
                .map(mapping -> new CsvMappingFields(mapping.csvName(), mapping.bucket()))
                .toList();
    }

    /** Keeps the mappings of names that are not in the request, so that another tab's are not lost. */
    @PutMapping
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void save(@RequestBody List<@NotNull @Valid CsvMappingFields> request) {
        mappings.save(
                user.id(),
                request.stream()
                        .map(mapping -> new CsvMapping(mapping.csvName(), mapping.bucket()))
                        .toList());
    }
}
