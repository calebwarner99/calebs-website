package xyz.calebwarner.vehicle;

import xyz.calebwarner.text.StorableText;

public record OwnerFields(
        @StorableText String name,
        @StorableText String address1,
        @StorableText String address2,
        @StorableText String phone,
        @StorableText String email) {
}
