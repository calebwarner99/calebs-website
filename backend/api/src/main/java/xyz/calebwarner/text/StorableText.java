package xyz.calebwarner.text;

import jakarta.validation.Constraint;
import jakarta.validation.Payload;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/** Text that PostgreSQL can store, which is any without a null character. It can be blank, but not missing. */
@NotNull
@Pattern(regexp = "[^\\x00]*", message = "must not contain a null character")
@Constraint(validatedBy = {})
@Target({ElementType.FIELD, ElementType.ANNOTATION_TYPE})
@Retention(RetentionPolicy.RUNTIME)
public @interface StorableText {

    String message() default "must be text that can be stored";

    Class<?>[] groups() default {};

    Class<? extends Payload>[] payload() default {};
}
