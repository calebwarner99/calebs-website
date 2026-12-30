package xyz.calebwarner;

import org.springframework.boot.test.context.TestComponent;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

/** A local-only endpoint for tests to call. It counts the requests that reach it. */
@TestComponent
@RestController
@LocalOnly
class LocalOnlyTestController {

    int calls;

    @GetMapping("/local-only-test")
    String read() {
        calls++;
        return "read";
    }

    @PostMapping("/local-only-test")
    String save() {
        calls++;
        return "saved";
    }
}
