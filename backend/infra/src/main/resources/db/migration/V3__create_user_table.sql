-- Private data refers to site_user (id). "user" is a reserved word.
CREATE TABLE site_user (
    id       bigint  GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    is_local boolean NOT NULL DEFAULT false
);

-- Local mode has one user, however many others there are.
CREATE UNIQUE INDEX site_user_one_local ON site_user (is_local) WHERE is_local;
