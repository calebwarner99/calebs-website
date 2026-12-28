package xyz.calebwarner;

import org.springframework.boot.autoconfigure.condition.ConditionalOnBooleanProperty;

import java.lang.annotation.ElementType;
import java.lang.annotation.Retention;
import java.lang.annotation.RetentionPolicy;
import java.lang.annotation.Target;

/**
 * Marks a controller whose endpoints exist only in local mode. Otherwise it is never created, so its paths
 * return 404. Give it paths of its own: one shared with another controller returns 405 instead.
 */
@Target(ElementType.TYPE)
@Retention(RetentionPolicy.RUNTIME)
@ConditionalOnBooleanProperty("app.local-mode")
public @interface LocalOnly {
}
