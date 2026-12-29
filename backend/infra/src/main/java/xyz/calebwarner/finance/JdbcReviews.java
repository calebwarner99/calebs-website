package xyz.calebwarner.finance;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Isolation;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;

import static java.util.stream.Collectors.groupingBy;
import static java.util.stream.Collectors.mapping;
import static java.util.stream.Collectors.toList;

/** Written as SQL, because a repository's own queries would find and save by id without checking the user. */
@Component
class JdbcReviews implements Reviews {

    private final JdbcClient jdbc;

    JdbcReviews(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<ReviewSummary> list(long userId) {
        return jdbc.sql("""
                        SELECT id, name, start_month, end_month
                        FROM review
                        WHERE user_id = :userId
                        ORDER BY edited_at DESC, id DESC
                        """)
                .param("userId", userId)
                .query(ReviewRow.class)
                .list()
                .stream()
                .map(ReviewRow::toSummary)
                .toList();
    }

    /** Repeatable read, so that a Review being saved meanwhile is read either as it was or as it will be. */
    @Override
    @Transactional(readOnly = true, isolation = Isolation.REPEATABLE_READ)
    public Optional<Review> find(long userId, long id) {
        return statement("SELECT id, name, start_month, end_month FROM review WHERE id = :id AND user_id = :userId",
                        userId, id)
                .query(ReviewRow.class)
                .optional()
                .map(ReviewRow::toSummary)
                .map(review -> new Review(
                        review.name(),
                        review.startMonth(),
                        review.endMonth(),
                        findSteps(userId, id),
                        statement("""
                                        SELECT a.name, a.amount
                                        FROM asset a
                                        JOIN review r ON r.id = a.review_id
                                        WHERE r.id = :id AND r.user_id = :userId
                                        ORDER BY a.position
                                        """, userId, id)
                                .query(Balance.class)
                                .list(),
                        statement("""
                                        SELECT l.name, l.amount
                                        FROM liability l
                                        JOIN review r ON r.id = l.review_id
                                        WHERE r.id = :id AND r.user_id = :userId
                                        ORDER BY l.position
                                        """, userId, id)
                                .query(Balance.class)
                                .list(),
                        statement("""
                                        SELECT b.name, b.target, b.actual
                                        FROM bucket b
                                        JOIN review r ON r.id = b.review_id
                                        WHERE r.id = :id AND r.user_id = :userId
                                        ORDER BY b.position
                                        """, userId, id)
                                .query(Bucket.class)
                                .list()));
    }

    private List<Step> findSteps(long userId, long id) {
        Map<Integer, List<ChecklistItem>> items = statement("""
                        SELECT i.step_position, i.name, i.ticked
                        FROM checklist_item i
                        JOIN review r ON r.id = i.review_id
                        WHERE r.id = :id AND r.user_id = :userId
                        ORDER BY i.step_position, i.position
                        """, userId, id)
                .query(ChecklistItemRow.class)
                .list()
                .stream()
                .collect(groupingBy(
                        ChecklistItemRow::stepPosition,
                        mapping(row -> new ChecklistItem(row.name(), row.ticked()), toList())));
        return statement("""
                        SELECT s.position, s.kind, s.title, s.notes, s.viewed, s.exported
                        FROM step s
                        JOIN review r ON r.id = s.review_id
                        WHERE r.id = :id AND r.user_id = :userId
                        ORDER BY s.position
                        """, userId, id)
                .query(StepRow.class)
                .list()
                .stream()
                .map(row -> new Step(
                        row.kind(),
                        row.title(),
                        row.notes(),
                        row.viewed(),
                        row.exported(),
                        items.getOrDefault(row.position(), List.of())))
                .toList();
    }

    @Override
    @Transactional
    public long create(long userId, Review review) {
        // Not now(), which is when the transaction started.
        long id = jdbc.sql("""
                        INSERT INTO review (user_id, name, start_month, end_month, edited_at)
                        VALUES (:userId, :name, :startMonth, :endMonth, clock_timestamp())
                        RETURNING id
                        """)
                .param("userId", userId)
                .param("name", review.name())
                .param("startMonth", review.startMonth().atDay(1))
                .param("endMonth", review.endMonth().atDay(1))
                .query(Long.class)
                .single();
        addContents(userId, id, review);
        return id;
    }

    @Override
    @Transactional
    public boolean update(long userId, long id, Review review) {
        // First, as it also makes another update of the same Review wait for this one.
        int updated = statement("""
                        UPDATE review
                        SET name = :name, start_month = :startMonth, end_month = :endMonth,
                            edited_at = clock_timestamp()
                        WHERE id = :id AND user_id = :userId
                        """, userId, id)
                .param("name", review.name())
                .param("startMonth", review.startMonth().atDay(1))
                .param("endMonth", review.endMonth().atDay(1))
                .update();
        if (updated == 0) {
            return false;
        }
        // Checklist items go with their Steps.
        statement("DELETE FROM step s USING review r WHERE s.review_id = r.id AND r.id = :id AND r.user_id = :userId",
                userId, id).update();
        statement("DELETE FROM asset a USING review r WHERE a.review_id = r.id AND r.id = :id AND r.user_id = :userId",
                userId, id).update();
        statement("""
                DELETE FROM liability l USING review r
                WHERE l.review_id = r.id AND r.id = :id AND r.user_id = :userId
                """, userId, id).update();
        statement("DELETE FROM bucket b USING review r WHERE b.review_id = r.id AND r.id = :id AND r.user_id = :userId",
                userId, id).update();
        addContents(userId, id, review);
        return true;
    }

    @Override
    public boolean delete(long userId, long id) {
        return statement("DELETE FROM review WHERE id = :id AND user_id = :userId", userId, id).update() > 0;
    }

    private void addContents(long userId, long id, Review review) {
        addSteps(userId, id, review.steps());
        addItems(userId, id, review.steps());
        addBalances("""
                INSERT INTO asset (review_id, position, name, amount)
                SELECT r.id, a.number - 1, a.name, a.amount
                FROM review r,
                     unnest(CAST(:names AS text[]), CAST(:amounts AS numeric[]))
                         WITH ORDINALITY AS a (name, amount, number)
                WHERE r.id = :id AND r.user_id = :userId
                """, userId, id, review.assets());
        addBalances("""
                INSERT INTO liability (review_id, position, name, amount)
                SELECT r.id, l.number - 1, l.name, l.amount
                FROM review r,
                     unnest(CAST(:names AS text[]), CAST(:amounts AS numeric[]))
                         WITH ORDINALITY AS l (name, amount, number)
                WHERE r.id = :id AND r.user_id = :userId
                """, userId, id, review.liabilities());
        List<Bucket> buckets = review.buckets();
        statement("""
                        INSERT INTO bucket (review_id, position, name, target, actual)
                        SELECT r.id, b.number - 1, b.name, b.target, b.actual
                        FROM review r,
                             unnest(CAST(:names AS text[]), CAST(:targets AS numeric[]), CAST(:actuals AS numeric[]))
                                 WITH ORDINALITY AS b (name, target, actual, number)
                        WHERE r.id = :id AND r.user_id = :userId
                        """, userId, id)
                .param("names", texts(buckets, Bucket::name))
                .param("targets", amounts(buckets, Bucket::target))
                .param("actuals", amounts(buckets, Bucket::actual))
                .update();
    }

    private void addSteps(long userId, long id, List<Step> steps) {
        statement("""
                        INSERT INTO step (review_id, position, kind, title, notes, viewed, exported)
                        SELECT r.id, s.number - 1, s.kind, s.title, s.notes, s.viewed, s.exported
                        FROM review r,
                             unnest(CAST(:kinds AS text[]), CAST(:titles AS text[]), CAST(:notes AS text[]),
                                    CAST(:viewed AS boolean[]), CAST(:exported AS boolean[]))
                                 WITH ORDINALITY AS s (kind, title, notes, viewed, exported, number)
                        WHERE r.id = :id AND r.user_id = :userId
                        """, userId, id)
                .param("kinds", texts(steps, step -> step.kind().name()))
                .param("titles", texts(steps, Step::title))
                .param("notes", texts(steps, Step::notes))
                .param("viewed", steps.stream().map(Step::viewed).toArray(Boolean[]::new))
                .param("exported", steps.stream().map(Step::exported).toArray(Boolean[]::new))
                .update();
    }

    private void addItems(long userId, long id, List<Step> steps) {
        List<Integer> stepPositions = new ArrayList<>();
        List<Integer> positions = new ArrayList<>();
        List<ChecklistItem> items = new ArrayList<>();
        for (int step = 0; step < steps.size(); step++) {
            List<ChecklistItem> ofStep = steps.get(step).items();
            for (int position = 0; position < ofStep.size(); position++) {
                stepPositions.add(step);
                positions.add(position);
                items.add(ofStep.get(position));
            }
        }
        statement("""
                        INSERT INTO checklist_item (review_id, step_position, position, name, ticked)
                        SELECT r.id, i.step_position, i.position, i.name, i.ticked
                        FROM review r,
                             unnest(CAST(:stepPositions AS integer[]), CAST(:positions AS integer[]),
                                    CAST(:names AS text[]), CAST(:ticked AS boolean[]))
                                 AS i (step_position, position, name, ticked)
                        WHERE r.id = :id AND r.user_id = :userId
                        """, userId, id)
                .param("stepPositions", stepPositions.toArray(Integer[]::new))
                .param("positions", positions.toArray(Integer[]::new))
                .param("names", texts(items, ChecklistItem::name))
                .param("ticked", items.stream().map(ChecklistItem::ticked).toArray(Boolean[]::new))
                .update();
    }

    private void addBalances(String sql, long userId, long id, List<Balance> balances) {
        statement(sql, userId, id)
                .param("names", texts(balances, Balance::name))
                .param("amounts", amounts(balances, Balance::amount))
                .update();
    }

    private JdbcClient.StatementSpec statement(String sql, long userId, long id) {
        return jdbc.sql(sql).param("userId", userId).param("id", id);
    }

    private static <T> String[] texts(List<T> rows, Function<T, String> column) {
        return rows.stream().map(column).toArray(String[]::new);
    }

    private static <T> BigDecimal[] amounts(List<T> rows, Function<T, BigDecimal> column) {
        return rows.stream().map(column).toArray(BigDecimal[]::new);
    }
}
