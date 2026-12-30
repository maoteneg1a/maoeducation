CREATE TABLE "simple_courses" (
  "id" TEXT PRIMARY KEY,
  "institution_id" TEXT NOT NULL REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "owner_id" TEXT NOT NULL,
  "config" JSONB NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "simple_courses_institution_id_owner_id_idx" ON "simple_courses" ("institution_id","owner_id");
CREATE TABLE "simple_entries" (
  "id" TEXT PRIMARY KEY,
  "course_id" TEXT NOT NULL REFERENCES "simple_courses"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "period" INTEGER NOT NULL,
  "subject" INTEGER NOT NULL,
  "day" VARCHAR(10) NOT NULL,
  "activity" VARCHAR(120) NOT NULL,
  "marks" JSONB NOT NULL
);
CREATE UNIQUE INDEX "simple_entries_course_id_period_subject_day_activity_key"
  ON "simple_entries" ("course_id","period","subject","day","activity");
