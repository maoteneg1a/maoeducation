ALTER TABLE "subscription_payments"
  ADD COLUMN "payment_method" VARCHAR(30) NOT NULL DEFAULT 'bank_transfer',
  ADD COLUMN "provider_transaction_id" VARCHAR(120);

CREATE UNIQUE INDEX "subscription_payments_provider_transaction_id_key"
  ON "subscription_payments"("provider_transaction_id");
