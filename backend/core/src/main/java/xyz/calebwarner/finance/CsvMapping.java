package xyz.calebwarner.finance;

import java.util.Locale;

/**
 * What a user chose for a name that a CSV has for a Bucket, for the next time. The name is in lower case. The
 * Bucket is a name too, which not every Review has, or null to ignore what the CSV has under the name.
 */
public record CsvMapping(String csvName, String bucket) {

    public CsvMapping {
        if (csvName == null || csvName.isBlank()) {
            throw new IllegalArgumentException("A CSV mapping needs the name in the CSV");
        }
        if (bucket != null && bucket.isBlank()) {
            throw new IllegalArgumentException("A CSV mapping can't have a blank Bucket");
        }
        csvName = csvName.toLowerCase(Locale.ROOT);
    }
}
