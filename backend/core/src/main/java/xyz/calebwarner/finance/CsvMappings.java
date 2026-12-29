package xyz.calebwarner.finance;

import java.util.List;

/** The stored CSV mappings of each user, for all their Reviews. */
public interface CsvMappings {

    /** By name. */
    List<CsvMapping> list(long userId);

    /** Adds these, or replaces the ones for the same names. The others stay. For a name given twice, the last counts. */
    void save(long userId, List<CsvMapping> mappings);
}
