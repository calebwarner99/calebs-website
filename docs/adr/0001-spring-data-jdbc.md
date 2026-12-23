# Spring Data JDBC, not JPA

The Site uses Spring Data JDBC for database access, with Flyway owning the schema. JPA was considered because entity classes can describe tables and leave less SQL to get wrong. We rejected it: with Flyway the SQL is written either way, and JPA's mistakes (lazy loading, extra queries per row, implicit saves) are quieter than a failing SQL statement. The data expected here is small and loosely connected, so JPA's mapping features would add little.
