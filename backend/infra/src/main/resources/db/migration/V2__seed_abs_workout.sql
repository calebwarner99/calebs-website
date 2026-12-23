WITH abs AS (
    INSERT INTO workout (name) VALUES ('Abs') RETURNING id
)
INSERT INTO exercise (workout_id, position, name, duration_seconds)
SELECT abs.id, seed.position, seed.name, 30
FROM abs, (VALUES
    (0, 'Crunch'),
    (1, 'Crunch w/ Knee Lift'),
    (2, 'Bicycle Crunch'),
    (3, 'Toe Reach Crunch'),
    (4, 'Crunch w/ Leg Lift'),
    (5, 'Reach Out - Tuck In'),
    (6, 'Roll In'),
    (7, 'Bicycle Crunch'),
    (8, 'Oblique Crunch - Right'),
    (9, 'Oblique Crunch - Left'),
    (10, 'Sitting Crunch'),
    (11, 'Sitting Oblique Crunch - Right'),
    (12, 'Sitting Oblique Crunch - Left'),
    (13, 'Jack Knife'),
    (14, 'Starfish Crunch'),
    (15, 'Reach Out - Tuck In'),
    (16, 'Starfish to Jack Knife'),
    (17, 'Roll In'),
    (18, 'Hold'),
    (19, 'Plank')
) AS seed (position, name);
