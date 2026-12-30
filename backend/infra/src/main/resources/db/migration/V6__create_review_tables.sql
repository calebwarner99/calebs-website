CREATE TABLE review (
    id          bigint      GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id     bigint      NOT NULL REFERENCES site_user (id) ON DELETE CASCADE,
    name        text        NOT NULL CHECK (btrim(name) <> ''),
    -- The first day of each month.
    start_month date        NOT NULL CHECK (extract(day FROM start_month) = 1),
    end_month   date        NOT NULL CHECK (extract(day FROM end_month) = 1),
    edited_at   timestamptz NOT NULL,
    CHECK (end_month >= start_month)
);

CREATE INDEX review_user_id ON review (user_id);

CREATE TABLE step (
    review_id bigint  NOT NULL REFERENCES review (id) ON DELETE CASCADE,
    position  integer NOT NULL CHECK (position >= 0),
    kind      text    NOT NULL CHECK (
        kind IN ('ASSETS', 'LIABILITIES', 'NET_WORTH', 'BUCKETS', 'CHECKLIST', 'NOTES', 'SUMMARY')),
    title     text    NOT NULL CHECK (btrim(title) <> ''),
    notes     text    NOT NULL,
    viewed    boolean NOT NULL,
    exported  boolean NOT NULL,
    PRIMARY KEY (review_id, position)
);

CREATE UNIQUE INDEX step_once ON step (review_id, kind) WHERE kind NOT IN ('CHECKLIST', 'NOTES');

CREATE TABLE checklist_item (
    review_id     bigint  NOT NULL,
    step_position integer NOT NULL,
    position      integer NOT NULL CHECK (position >= 0),
    name          text    NOT NULL CHECK (btrim(name) <> ''),
    ticked        boolean NOT NULL,
    PRIMARY KEY (review_id, step_position, position),
    FOREIGN KEY (review_id, step_position) REFERENCES step (review_id, position) ON DELETE CASCADE
);

-- A null amount is a blank one, which is not zero.
CREATE TABLE asset (
    review_id bigint  NOT NULL REFERENCES review (id) ON DELETE CASCADE,
    position  integer NOT NULL CHECK (position >= 0),
    name      text    NOT NULL CHECK (btrim(name) <> ''),
    amount    numeric(15, 2),
    PRIMARY KEY (review_id, position)
);

CREATE TABLE liability (
    review_id bigint  NOT NULL REFERENCES review (id) ON DELETE CASCADE,
    position  integer NOT NULL CHECK (position >= 0),
    name      text    NOT NULL CHECK (btrim(name) <> ''),
    amount    numeric(15, 2),
    PRIMARY KEY (review_id, position)
);

CREATE TABLE bucket (
    review_id bigint  NOT NULL REFERENCES review (id) ON DELETE CASCADE,
    position  integer NOT NULL CHECK (position >= 0),
    name      text    NOT NULL CHECK (btrim(name) <> ''),
    target    numeric(15, 2) CHECK (target >= 0),
    actual    numeric(15, 2),
    PRIMARY KEY (review_id, position)
);

CREATE UNIQUE INDEX bucket_name ON bucket (review_id, lower(name));
