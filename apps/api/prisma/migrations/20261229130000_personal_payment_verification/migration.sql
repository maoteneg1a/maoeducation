ALTER TABLE "subscription_payments"
  ADD COLUMN "payment_method" VARCHAR(30) NOT NULL DEFAULT 'bank_transfer',
  ADD COLUMN "personal_offer_url" VARCHAR(250),
  ADD COLUMN "personal_offer_code" VARCHAR(16),
  ADD COLUMN "provider_transaction_id" VARCHAR(120);

CREATE UNIQUE INDEX "subscription_payments_provider_transaction_id_key"
  ON "subscription_payments"("provider_transaction_id");

ALTER TABLE "subscriptions" ADD COLUMN "personal_tier" VARCHAR(16);
CREATE INDEX "personal_offer_status_idx" ON "subscription_payments" ("personal_offer_code", "status", "institution_id");

CREATE UNIQUE INDEX "one_pending_personal_receipt" ON "subscription_payments" ("institution_id")
  WHERE "personal_offer_code" IS NOT NULL AND "status" = 'pending';
