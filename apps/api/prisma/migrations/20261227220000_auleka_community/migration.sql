-- CreateTable
CREATE TABLE "community_profiles" (
    "public_id" TEXT NOT NULL,
    "display_name" VARCHAR(80) NOT NULL DEFAULT '',
    "visible" BOOLEAN NOT NULL DEFAULT false,
    "institution_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "subject" VARCHAR(90) NOT NULL DEFAULT '',
    "bio" VARCHAR(400) NOT NULL DEFAULT '',
    "sound" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "community_profiles_pkey" PRIMARY KEY ("institution_id","user_id")
);

-- CreateTable
CREATE TABLE "play_banks" (
    "id" TEXT NOT NULL,
    "institution_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "published" JSONB,
    "published_at" TIMESTAMP(3),
    "revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "play_banks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "community_profiles_public_id_key" ON "community_profiles"("public_id");

-- CreateIndex
CREATE INDEX "play_banks_institution_id_user_id_idx" ON "play_banks"("institution_id", "user_id");

-- CreateIndex
CREATE INDEX "play_banks_institution_id_published_at_idx" ON "play_banks"("institution_id", "published_at");

-- AddForeignKey
ALTER TABLE "community_profiles" ADD CONSTRAINT "community_profiles_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "institutions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "community_profiles" ADD CONSTRAINT "community_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "play_banks" ADD CONSTRAINT "play_banks_institution_id_user_id_fkey" FOREIGN KEY ("institution_id", "user_id") REFERENCES "community_profiles"("institution_id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;
