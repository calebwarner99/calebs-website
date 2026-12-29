package xyz.calebwarner.finance;

import org.springframework.jdbc.core.simple.JdbcClient;
import org.springframework.stereotype.Component;

import java.util.List;

@Component
class JdbcCsvMappings implements CsvMappings {

    private final JdbcClient jdbc;

    JdbcCsvMappings(JdbcClient jdbc) {
        this.jdbc = jdbc;
    }

    @Override
    public List<CsvMapping> list(long userId) {
        return jdbc.sql("SELECT csv_name, bucket FROM csv_mapping WHERE user_id = :userId ORDER BY csv_name")
                .param("userId", userId)
                .query(CsvMapping.class)
                .list();
    }

    @Override
    public void save(long userId, List<CsvMapping> mappings) {
        // One row per name, as a statement can't update the same row twice.
        jdbc.sql("""
                        INSERT INTO csv_mapping (user_id, csv_name, bucket)
                        SELECT DISTINCT ON (m.csv_name) :userId, m.csv_name, m.bucket
                        FROM unnest(CAST(:csvNames AS text[]), CAST(:buckets AS text[]))
                                 WITH ORDINALITY AS m (csv_name, bucket, number)
                        ORDER BY m.csv_name, m.number DESC
                        ON CONFLICT (user_id, csv_name) DO UPDATE SET bucket = excluded.bucket
                        """)
                .param("userId", userId)
                .param("csvNames", mappings.stream().map(CsvMapping::csvName).toArray(String[]::new))
                .param("buckets", mappings.stream().map(CsvMapping::bucket).toArray(String[]::new))
                .update();
    }
}
