package xyz.calebwarner.finance;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import xyz.calebwarner.text.StorableText;
import xyz.calebwarner.text.VisibleName;

/**
 * What a name in a CSV stands for: a Bucket by its name, or null to ignore it. Case does not matter in the
 * CSV's name, which comes back in lower case. Its length is limited to what the database can index.
 */
public record CsvMappingFields(
        @VisibleName @Size(max = 500) String csvName,
        @Pattern(regexp = StorableText.PATTERN) @Pattern(regexp = VisibleName.PATTERN) String bucket) {
}
