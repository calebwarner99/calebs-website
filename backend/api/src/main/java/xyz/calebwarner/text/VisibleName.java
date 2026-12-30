package xyz.calebwarner.text;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import jakarta.validation.constraints.Pattern;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** Text to tell things apart by. Unlike {@code @NotBlank}, it also refuses only no-break or zero-width spaces. */
@StorableText
@Pattern(regexp = VisibleName.PATTERN, message = "must not be blank")
@Constraint(validatedBy = {})
@Target({ElementType.FIELD, ElementType.ANNOTATION_TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface VisibleName {

    /** The rule by itself, for a name that may be missing. Goes with that of {@link StorableText}. */
    String PATTERN = "[\\p{Z}\\p{Cc}\\p{Cf}]*[^\\p{Z}\\p{Cc}\\p{Cf}][^\\x00]*";

    String message() default "must be a name that can be seen";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
