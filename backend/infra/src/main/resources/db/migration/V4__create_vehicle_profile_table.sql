CREATE TABLE vehicle_profile (
    id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id       bigint NOT NULL REFERENCES site_user (id) ON DELETE CASCADE,
    name          text   NOT NULL CHECK (btrim(name) <> ''),
    owner_name    text   NOT NULL,
    address1      text   NOT NULL,
    address2      text   NOT NULL,
    phone         text   NOT NULL,
    email         text   NOT NULL,
    make          text   NOT NULL,
    model         text   NOT NULL,
    year          text   NOT NULL,
    license_plate text   NOT NULL,
    vin           text   NOT NULL
);

CREATE INDEX vehicle_profile_user_id ON vehicle_profile (user_id);
