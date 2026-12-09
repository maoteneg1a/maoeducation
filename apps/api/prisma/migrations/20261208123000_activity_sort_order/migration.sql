ALTER TABLE "activities"
ADD COLUMN "sort_order" SMALLINT NOT NULL DEFAULT 0;

WITH ranked AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (
      PARTITION BY "course_assignment_id", "academic_period_id", COALESCE("insumo_id", '')
      ORDER BY "activity_date" ASC NULLS LAST, "name" ASC, "created_at" ASC
    ) - 1 AS position
  FROM "activities"
)
UPDATE "activities" AS activity
SET "sort_order" = ranked.position
FROM ranked
WHERE activity."id" = ranked."id";
