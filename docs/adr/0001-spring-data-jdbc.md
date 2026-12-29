# Spring Data JDBC, not JPA

The Site uses Spring Data JDBC for database access, with Flyway owning the schema. JPA was considered because entity classes can describe tables and leave less SQL to get wrong. We rejected it: with Flyway the SQL is written either way, and JPA's mistakes (lazy loading, extra queries per row, implicit saves) are quieter than a failing SQL statement. The data expected here is small and loosely connected, so JPA's mapping features would add little.

## Private data: SQL through `JdbcClient`

Data that belongs to a user is read and written with SQL through `JdbcClient`, part of the same Spring support, and every statement names the user. A repository's `save()` updates by id alone, so it would change another user's row if a check before it were forgotten. Repositories are for tables that hold no user's data. The workout table does, so built-in workouts, which have no user, are read with `JdbcClient` too.
