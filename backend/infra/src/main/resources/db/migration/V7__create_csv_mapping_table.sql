CREATE TABLE csv_mapping (
    user_id  bigint NOT NULL REFERENCES site_user (id) ON DELETE CASCADE,
    -- In lower case, by the backend's rules. PostgreSQL's own lower() differs for a few letters.
    csv_name text   NOT NULL CHECK (btrim(csv_name) <> ''),
    -- A name, as each Review has its own Buckets. Null means "Ignore".
    bucket   text   CHECK (btrim(bucket) <> ''),
    PRIMARY KEY (user_id, csv_name)
);
