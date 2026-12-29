package xyz.calebwarner.finance;

import jakarta.validation.Valid;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.ExceptionHandler;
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

import java.math.BigDecimal;
import java.time.YearMonth;
import java.util.List;

@RestController
@LocalOnly
@RequestMapping("/finance/reviews")
class ReviewController {

    private final Reviews reviews;
    private final CurrentUser user;

    ReviewController(Reviews reviews, CurrentUser user) {
        this.reviews = reviews;
        this.user = user;
    }

    @GetMapping
    List<ReviewSummaryResponse> list() {
        return reviews.list(user.id()).stream()
                .map(review -> new ReviewSummaryResponse(
                        review.id(), review.name(), review.startMonth().toString(), review.endMonth().toString()))
                .toList();
    }

    @GetMapping("/{id}")
    ReviewResponse get(@PathVariable long id) {
        return reviews.find(user.id(), id)
                .map(review -> toResponse(id, review))
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND));
    }

    @PostMapping
    @ResponseStatus(HttpStatus.CREATED)
    ReviewResponse create(@Valid @RequestBody ReviewRequest request) {
        Review review = toReview(request);
        return toResponse(reviews.create(user.id(), review), review);
    }

    @PutMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void update(@PathVariable long id, @Valid @RequestBody ReviewRequest request) {
        requireFound(reviews.update(user.id(), id, toReview(request)));
    }

    @DeleteMapping("/{id}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    void delete(@PathVariable long id) {
        requireFound(reviews.delete(user.id(), id));
    }

    /** PostgreSQL finds a few more Bucket names equal than the Review does, such as "İ" and "i". */
    @ExceptionHandler(DuplicateKeyException.class)
    @ResponseStatus(HttpStatus.BAD_REQUEST)
    void rejectSameBucketNames() {
        // The status says enough.
    }

    private static void requireFound(boolean found) {
        if (!found) {
            throw new ResponseStatusException(HttpStatus.NOT_FOUND);
        }
    }

    /** The request's own checks cover each field. How the fields fit together is up to the Review. */
    private static Review toReview(ReviewRequest request) {
        try {
            return new Review(
                    request.name(),
                    YearMonth.parse(request.startMonth()),
                    YearMonth.parse(request.endMonth()),
                    request.steps().stream().map(ReviewController::toStep).toList(),
                    toBalances(request.assets()),
                    toBalances(request.liabilities()),
                    request.buckets().stream()
                            .map(bucket -> new Bucket(
                                    bucket.name(), toAmount(bucket.target()), toAmount(bucket.actual())))
                            .toList());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, e.getMessage(), e);
        }
    }

    private static Step toStep(StepFields step) {
        return new Step(
                StepKind.valueOf(step.kind()),
                step.title(),
                step.notes(),
                step.viewed(),
                step.exported(),
                step.items().stream().map(item -> new ChecklistItem(item.name(), item.ticked())).toList());
    }

    private static List<Balance> toBalances(List<BalanceFields> balances) {
        return balances.stream()
                .map(balance -> new Balance(balance.name(), toAmount(balance.amount())))
                .toList();
    }

    private static BigDecimal toAmount(String amount) {
        return amount == null ? null : new BigDecimal(amount);
    }

    private static ReviewResponse toResponse(long id, Review review) {
        return new ReviewResponse(
                id,
                review.name(),
                review.startMonth().toString(),
                review.endMonth().toString(),
                review.steps().stream().map(ReviewController::toFields).toList(),
                toFields(review.assets()),
                toFields(review.liabilities()),
                review.buckets().stream()
                        .map(bucket -> new BucketFields(
                                bucket.name(), toText(bucket.target()), toText(bucket.actual())))
                        .toList());
    }

    private static StepFields toFields(Step step) {
        return new StepFields(
                step.kind().name(),
                step.title(),
                step.notes(),
                step.viewed(),
                step.exported(),
                step.items().stream().map(item -> new ChecklistItemFields(item.name(), item.ticked())).toList());
    }

    private static List<BalanceFields> toFields(List<Balance> balances) {
        return balances.stream()
                .map(balance -> new BalanceFields(balance.name(), toText(balance.amount())))
                .toList();
    }

    /** Always with two decimals. */
    private static String toText(BigDecimal amount) {
        return amount == null ? null : amount.toPlainString();
    }
}
