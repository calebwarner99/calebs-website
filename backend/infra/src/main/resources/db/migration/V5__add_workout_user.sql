-- Built-in Workouts, such as every one added before this, have no user. Everyone can see them.
ALTER TABLE workout ADD COLUMN user_id bigint REFERENCES site_user (id) ON DELETE CASCADE;

CREATE INDEX workout_user_id ON workout (user_id);
