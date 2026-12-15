CREATE TABLE "teacher_library_items" (
  "id" TEXT NOT NULL,
  "institution_id" TEXT NOT NULL,
  "user_id" TEXT NOT NULL,
  "parent_id" TEXT,
  "planning_week_id" TEXT,
  "idempotency_key" VARCHAR(100),
  "kind" VARCHAR(30) NOT NULL,
  "title" VARCHAR(200) NOT NULL,
  "content" TEXT NOT NULL,
  "metadata" JSONB NOT NULL DEFAULT '{}',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "teacher_library_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "teacher_library_items_institution_id_user_id_kind_created_at_idx"
  ON "teacher_library_items"("institution_id", "user_id", "kind", "created_at");
CREATE INDEX "teacher_library_items_parent_id_idx" ON "teacher_library_items"("parent_id");
CREATE UNIQUE INDEX "teacher_library_items_idempotency_key_key" ON "teacher_library_items"("idempotency_key");
