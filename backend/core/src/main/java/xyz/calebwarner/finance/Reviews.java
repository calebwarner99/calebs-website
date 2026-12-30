package xyz.calebwarner.finance;

import java.util.List;
import java.util.Optional;

/** The stored Reviews. One that belongs to another user is treated as if it did not exist. */
public interface Reviews {

    /** The most recently edited first. */
    List<ReviewSummary> list(long userId);

    Optional<Review> find(long userId, long id);

    /** Returns the id of the new Review, which is higher than those of the ones before it. */
    long create(long userId, Review review);

    /** Replaces the whole Review. Returns whether there was one to update. */
    boolean update(long userId, long id, Review review);

    /** Returns whether there was one to delete. */
    boolean delete(long userId, long id);
}
