CREATE TABLE workout (
    id   bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL CHECK (btrim(name) <> '')
);

CREATE TABLE exercise (
    workout_id       bigint  NOT NULL REFERENCES workout (id) ON DELETE CASCADE,
    position         integer NOT NULL CHECK (position >= 0),
    name             text    NOT NULL CHECK (btrim(name) <> ''),
    duration_seconds integer NOT NULL CHECK (duration_seconds > 0),
    PRIMARY KEY (workout_id, position)
);
