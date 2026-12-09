ALTER TABLE "parallels" ADD COLUMN "attendance_mode" VARCHAR(20);
ALTER TABLE "parallels" ADD CONSTRAINT "parallels_attendance_mode_check" CHECK ("attendance_mode" IS NULL OR "attendance_mode" IN ('daily', 'per_subject'));
