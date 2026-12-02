-- Milestone 3: task reward terms frozen at creation, plus DB-level guards.

-- AlterTable (no tasks could be created before M3; defaults only cover hand-made rows)
ALTER TABLE "task" RENAME COLUMN "notes" TO "description";
ALTER TABLE "task"
  ADD COLUMN "cancelled_at" TIMESTAMPTZ(3),
  ADD COLUMN "min_work_ratio" DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  ADD COLUMN "reward_coins" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN "rewarded" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "task" ALTER COLUMN "min_work_ratio" DROP DEFAULT;
ALTER TABLE "task" ALTER COLUMN "reward_coins" DROP DEFAULT;

ALTER TABLE "task"
  ADD CONSTRAINT "task_reward_non_negative" CHECK ("reward_coins" >= 0),
  ADD CONSTRAINT "task_min_work_ratio_range" CHECK ("min_work_ratio" >= 0 AND "min_work_ratio" <= 1),
  ADD CONSTRAINT "task_rewarded_only_when_done" CHECK (NOT "rewarded" OR "status" = 'DONE');

-- ---------------------------------------------------------------------------
-- Hand-written additions (not expressible in schema.prisma)
-- ---------------------------------------------------------------------------

-- The estimate and reward terms are locked at creation, DONE/CANCELLED are final, and a
-- granted reward can never be un-flagged (so it cannot be granted a second time).
CREATE OR REPLACE FUNCTION sekke_task_guard() RETURNS trigger AS $$
BEGIN
  IF NEW.estimate_minutes IS DISTINCT FROM OLD.estimate_minutes
     OR NEW.reward_coins IS DISTINCT FROM OLD.reward_coins
     OR NEW.min_work_ratio IS DISTINCT FROM OLD.min_work_ratio THEN
    RAISE EXCEPTION 'Task "%": the estimate is locked after creation', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.status IN ('DONE', 'CANCELLED') AND NEW.status IS DISTINCT FROM OLD.status THEN
    RAISE EXCEPTION 'Task "%": status % is final', OLD.id, OLD.status
      USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD.rewarded AND NOT NEW.rewarded THEN
    RAISE EXCEPTION 'Task "%": a granted reward cannot be revoked by update', OLD.id
      USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER task_guard
  BEFORE UPDATE ON "task"
  FOR EACH ROW EXECUTE FUNCTION sekke_task_guard();
