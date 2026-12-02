-- Milestone 5: statistics index and Web Push tables.

-- Statistics read every time entry overlapping a range of days. A GiST index on the entry's
-- time span answers "overlaps [from, to)" directly, including entries that started before the
-- range (e.g. a sleep crossing midnight). Running entries extend to infinity; GREATEST guards
-- against an end before the start so the range constructor can never fail.
-- Queries must use exactly this expression (see src/server/stats.ts).
CREATE INDEX "time_entry_span_idx" ON "time_entry"
  USING gist (tstzrange("started_at", GREATEST("started_at", COALESCE("ended_at", 'infinity'::timestamptz)), '[)'))
  WHERE "deleted_at" IS NULL;

-- CreateTable
CREATE TABLE "push_subscription" (
    "id" UUID NOT NULL,
    "endpoint" TEXT NOT NULL,
    "p256dh" TEXT NOT NULL,
    "auth" TEXT NOT NULL,
    "user_agent" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_success_at" TIMESTAMPTZ(3),
    "failure_count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "push_subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "push_delivery" (
    "key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "due_at" TIMESTAMPTZ(3) NOT NULL,
    "sent_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "push_delivery_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "push_subscription_endpoint_key" ON "push_subscription"("endpoint");

-- CreateIndex
CREATE INDEX "push_delivery_sent_at_idx" ON "push_delivery"("sent_at");
