-- Keep baseline provenance explicit and close the remaining identity/concurrency
-- gaps without rewriting migrations that may already be deployed.
BEGIN;

ALTER TABLE "branch_sales_kpi_targets"
  ADD COLUMN "baselineSourceResultId" UUID;

-- Backfill from the exact immediately preceding monthly snapshot. Matching the
-- stored KPI/actual amounts also preserves provenance when that old result has
-- since been superseded by a correction.
ALTER TABLE "branch_sales_kpi_targets"
  DISABLE TRIGGER "branch_sales_kpi_targets_10_guard";

WITH baseline_matches AS (
  SELECT
    current_target.id AS "targetId",
    (
      SELECT source_result.id
      FROM "branch_sales_kpi_plans" source_plan
      JOIN "branch_sales_kpi_targets" source_target
        ON source_target."planId" = source_plan.id
       AND source_target."companyId" = source_plan."companyId"
       AND source_target."branchId" = current_target."branchId"
      JOIN "branch_sales_kpi_results" source_result
        ON source_result."targetId" = source_target.id
       AND source_result."companyId" = source_target."companyId"
       AND source_result."branchId" = source_target."branchId"
      WHERE source_plan."companyId" = current_target."companyId"
        AND source_plan."businessMonth" =
          (current_plan."businessMonth" - INTERVAL '1 month')::date
        AND source_plan.status IN ('PUBLISHED', 'SUPERSEDED')
        AND source_plan."revenueUnit" = current_plan."revenueUnit"
        AND source_plan."revenueScale" = current_plan."revenueScale"
        AND source_target."finalTargetAmount" = current_target."previousTargetAmount"
        AND source_result."finalActualAmount" = current_target."previousActualAmount"
        AND source_result.status IN ('CLOSED', 'SUPERSEDED')
      ORDER BY source_plan.revision DESC, source_result.revision DESC
      LIMIT 1
    ) AS "sourceResultId"
  FROM "branch_sales_kpi_targets" current_target
  JOIN "branch_sales_kpi_plans" current_plan ON current_plan.id = current_target."planId"
  WHERE current_target."inputSource" = 'PREVIOUS_CLOSED_RESULT'
)
UPDATE "branch_sales_kpi_targets" target
SET "baselineSourceResultId" = baseline_matches."sourceResultId"
FROM baseline_matches
WHERE target.id = baseline_matches."targetId";

ALTER TABLE "branch_sales_kpi_targets"
  ENABLE TRIGGER "branch_sales_kpi_targets_10_guard";

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "branch_sales_kpi_targets"
    WHERE "inputSource" = 'PREVIOUS_CLOSED_RESULT'
      AND "baselineSourceResultId" IS NULL
  ) THEN
    RAISE EXCEPTION 'Cannot backfill branch sales KPI baseline result provenance';
  END IF;
END;
$$;

CREATE INDEX "branch_sales_kpi_targets_company_baseline_source_idx"
  ON "branch_sales_kpi_targets"("companyId", "baselineSourceResultId");

ALTER TABLE "branch_sales_kpi_targets"
  ADD CONSTRAINT "branch_sales_kpi_targets_baselineSourceResultId_fkey"
    FOREIGN KEY ("baselineSourceResultId")
    REFERENCES "branch_sales_kpi_results"("id")
    ON DELETE RESTRICT ON UPDATE CASCADE
    DEFERRABLE INITIALLY IMMEDIATE;

ALTER TABLE "branch_sales_kpi_targets"
  DROP CONSTRAINT "branch_sales_kpi_targets_baseline_fields_check",
  ADD CONSTRAINT "branch_sales_kpi_targets_baseline_fields_check"
    CHECK (
      ("inputSource" = 'PREVIOUS_CLOSED_RESULT'
        AND "baselineSourceResultId" IS NOT NULL
        AND "manualBaselineReason" IS NULL
        AND "manualBaselineByUserId" IS NULL
        AND "manualBaselineAt" IS NULL)
      OR
      ("inputSource" = 'MANUAL_BASELINE'
        AND "baselineSourceResultId" IS NULL
        AND "manualBaselineReason" IS NOT NULL
        AND btrim("manualBaselineReason") <> ''
        AND "manualBaselineByUserId" IS NOT NULL
        AND "manualBaselineAt" IS NOT NULL)
      OR
      ("inputSource" IS NULL
        AND "baselineSourceResultId" IS NULL
        AND "manualBaselineReason" IS NULL
        AND "manualBaselineByUserId" IS NULL
        AND "manualBaselineAt" IS NULL)
    );

-- There is one policy family per tenant. Versions live below this singleton
-- rule set, so names cannot accidentally split the policy into parallel sets.
CREATE UNIQUE INDEX "rule_sets_one_branch_sales_kpi_policy_per_company_key"
  ON "rule_sets"("companyId")
  WHERE "type" = 'BRANCH_SALES_KPI_POLICY';

ALTER TABLE "rule_sets"
  ADD CONSTRAINT "rule_sets_branch_sales_kpi_policy_versioned_check"
    CHECK (
      "type" <> 'BRANCH_SALES_KPI_POLICY'
      OR "managementMode" = 'VERSIONED'
    );

CREATE OR REPLACE FUNCTION protect_branch_sales_kpi_rule_set()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD.type = 'BRANCH_SALES_KPI_POLICY' THEN
      RAISE EXCEPTION 'Branch sales KPI policy sets cannot be hard-deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.type = 'BRANCH_SALES_KPI_POLICY' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW."companyId" IS DISTINCT FROM OLD."companyId"
      OR NEW.type IS DISTINCT FROM OLD.type
      OR NEW."managementMode" IS DISTINCT FROM OLD."managementMode"
      OR NEW."createdByUserId" IS DISTINCT FROM OLD."createdByUserId"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
    THEN
      RAISE EXCEPTION 'Branch sales KPI policy set identity and management mode cannot change';
    END IF;
  ELSIF NEW.type = 'BRANCH_SALES_KPI_POLICY' THEN
    RAISE EXCEPTION 'An existing rule set cannot be converted into a branch sales KPI policy set';
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "branch_sales_kpi_rule_sets_10_guard"
BEFORE UPDATE OR DELETE ON "rule_sets"
FOR EACH ROW EXECUTE FUNCTION protect_branch_sales_kpi_rule_set();

CREATE OR REPLACE FUNCTION validate_branch_sales_kpi_target_scope()
RETURNS trigger AS $$
BEGIN
  PERFORM 1 FROM "branch_sales_kpi_plans"
  WHERE id = NEW."planId" AND "companyId" = NEW."companyId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI target plan must belong to the same company';
  END IF;

  PERFORM 1 FROM "branches"
  WHERE id = NEW."branchId" AND "companyId" = NEW."companyId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI target branch must belong to the same company';
  END IF;

  IF NEW."responsibleManagerStaffId" IS NOT NULL THEN
    PERFORM 1 FROM "staff_members"
    WHERE id = NEW."responsibleManagerStaffId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI responsible manager must belong to the same company';
    END IF;
  END IF;

  IF NEW."baselineSourceResultId" IS NOT NULL THEN
    PERFORM 1
    FROM "branch_sales_kpi_plans" current_plan
    JOIN "branch_sales_kpi_results" source_result
      ON source_result.id = NEW."baselineSourceResultId"
    JOIN "branch_sales_kpi_targets" source_target
      ON source_target.id = source_result."targetId"
    JOIN "branch_sales_kpi_plans" source_plan
      ON source_plan.id = source_target."planId"
    WHERE current_plan.id = NEW."planId"
      AND current_plan."companyId" = NEW."companyId"
      AND source_result."companyId" = NEW."companyId"
      AND source_result."branchId" = NEW."branchId"
      AND source_result.status IN ('CLOSED', 'SUPERSEDED')
      AND source_target."companyId" = NEW."companyId"
      AND source_target."branchId" = NEW."branchId"
      AND source_target."finalTargetAmount" = NEW."previousTargetAmount"
      AND source_result."finalActualAmount" = NEW."previousActualAmount"
      AND source_plan."companyId" = NEW."companyId"
      AND source_plan."businessMonth" =
        (current_plan."businessMonth" - INTERVAL '1 month')::date
      AND source_plan.status IN ('PUBLISHED', 'SUPERSEDED')
      AND source_plan."revenueUnit" = current_plan."revenueUnit"
      AND source_plan."revenueScale" = current_plan."revenueScale";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI baseline source must be a compatible result from the immediately preceding month';
    END IF;
  END IF;

  PERFORM 1 FROM "users"
  WHERE id = NEW."createdByUserId" AND "companyId" = NEW."companyId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI target creator must belong to the same company';
  END IF;

  PERFORM 1 FROM "users"
  WHERE id = NEW."updatedByUserId" AND "companyId" = NEW."companyId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI target updater must belong to the same company';
  END IF;

  IF NEW."manualBaselineByUserId" IS NOT NULL THEN
    PERFORM 1 FROM "users"
    WHERE id = NEW."manualBaselineByUserId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI baseline actor must belong to the same company';
    END IF;
  END IF;

  IF NEW."directorOverrideByUserId" IS NOT NULL THEN
    PERFORM 1 FROM "users"
    WHERE id = NEW."directorOverrideByUserId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI override actor must belong to the same company';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION protect_branch_sales_kpi_plan()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Branch sales KPI plans cannot be hard-deleted';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
    OR NEW."companyId" IS DISTINCT FROM OLD."companyId"
    OR NEW."businessMonth" IS DISTINCT FROM OLD."businessMonth"
    OR NEW.revision IS DISTINCT FROM OLD.revision
    OR NEW."sourcePlanId" IS DISTINCT FROM OLD."sourcePlanId"
    OR NEW."createdByUserId" IS DISTINCT FROM OLD."createdByUserId"
    OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
  THEN
    RAISE EXCEPTION 'Branch sales KPI plan identity cannot change';
  END IF;

  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Branch sales KPI plan version must increment by one';
  END IF;

  IF OLD.status = 'SUPERSEDED' THEN
    RAISE EXCEPTION 'Superseded branch sales KPI plans are immutable';
  END IF;

  IF OLD.status = 'PUBLISHED' THEN
    IF NEW.status = 'SUPERSEDED'
      AND (to_jsonb(NEW) - ARRAY[
        'status', 'version', 'supersededByUserId', 'supersededAt',
        'supersedeReason', 'updatedAt'
      ]) = (to_jsonb(OLD) - ARRAY[
        'status', 'version', 'supersededByUserId', 'supersededAt',
        'supersedeReason', 'updatedAt'
      ])
    THEN
      RETURN NEW;
    END IF;
    RAISE EXCEPTION 'Published branch sales KPI plans are immutable except for superseding';
  END IF;

  IF NEW.status NOT IN ('DRAFT', 'PUBLISHED') THEN
    RAISE EXCEPTION 'Invalid branch sales KPI plan lifecycle transition';
  END IF;

  IF OLD.status = 'DRAFT' AND NEW.status = 'PUBLISHED' THEN
    PERFORM 1
    FROM "rule_versions" version
    JOIN "rule_sets" rule_set ON rule_set.id = version."ruleSetId"
    WHERE version.id = NEW."ruleVersionId"
      AND version."companyId" = NEW."companyId"
      AND rule_set.type = 'BRANCH_SALES_KPI_POLICY'
      AND rule_set."managementMode" = 'VERSIONED'
      AND version.status <> 'DRAFT'
      AND version."supersededAt" IS NULL
      AND version."effectiveFrom" IS NOT NULL
      AND version."effectiveFrom" <= NEW."businessMonth"
      AND (version."effectiveTo" IS NULL OR NEW."businessMonth" < version."effectiveTo")
    FOR SHARE OF version;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI plan requires a published rule effective on the business month';
    END IF;

    PERFORM 1 FROM "branch_sales_kpi_targets"
    WHERE "planId" = NEW.id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI plan requires at least one branch target before publishing';
    END IF;

    PERFORM 1
    FROM "branch_sales_kpi_targets" target
    WHERE target."planId" = NEW.id
      AND (
        target."responsibleManagerStaffId" IS NULL
        OR target."inputSource" IS NULL
        OR target."previousTargetAmount" IS NULL
        OR target."previousActualAmount" IS NULL
        OR target."completionBps" IS NULL
        OR target."growthBandCode" IS NULL OR btrim(target."growthBandCode") = ''
        OR target."growthRateBps" IS NULL
        OR target."formulaTargetAmount" IS NULL
        OR target."finalTargetAmount" IS NULL
      );
    IF FOUND THEN
      RAISE EXCEPTION 'Every branch sales KPI target must be complete before publishing';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION protect_branch_sales_kpi_target()
RETURNS trigger AS $$
DECLARE
  parent_status "BranchSalesKpiPlanStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Branch sales KPI targets cannot be hard-deleted';
  END IF;

  SELECT status INTO parent_status
  FROM "branch_sales_kpi_plans"
  WHERE id = NEW."planId"
  FOR SHARE;

  IF parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Targets of published or superseded branch sales KPI plans are immutable';
  END IF;

  IF TG_OP = 'UPDATE' THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW."companyId" IS DISTINCT FROM OLD."companyId"
      OR NEW."branchId" IS DISTINCT FROM OLD."branchId"
      OR NEW."planId" IS DISTINCT FROM OLD."planId"
      OR NEW."createdByUserId" IS DISTINCT FROM OLD."createdByUserId"
      OR NEW."createdAt" IS DISTINCT FROM OLD."createdAt"
    THEN
      RAISE EXCEPTION 'Branch sales KPI target identity cannot change';
    END IF;
    IF NEW.version <> OLD.version + 1 THEN
      RAISE EXCEPTION 'Branch sales KPI target version must increment by one';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION protect_branch_sales_kpi_result()
RETURNS trigger AS $$
DECLARE
  parent_status "BranchSalesKpiPlanStatus";
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Branch sales KPI results cannot be hard-deleted';
  END IF;

  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'CLOSED' THEN
      RAISE EXCEPTION 'A branch sales KPI result must be inserted as CLOSED';
    END IF;

    SELECT plan.status INTO parent_status
    FROM "branch_sales_kpi_targets" target
    JOIN "branch_sales_kpi_plans" plan ON plan.id = target."planId"
    WHERE target.id = NEW."targetId"
    FOR SHARE OF plan;

    IF parent_status IS DISTINCT FROM 'PUBLISHED' THEN
      RAISE EXCEPTION 'Branch sales KPI results require the current published plan';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id THEN
    RAISE EXCEPTION 'Branch sales KPI result identity cannot change';
  END IF;

  IF NEW.version <> OLD.version + 1 THEN
    RAISE EXCEPTION 'Branch sales KPI result version must increment by one';
  END IF;

  IF OLD.status = 'CLOSED'
    AND NEW.status = 'SUPERSEDED'
    AND (to_jsonb(NEW) - ARRAY[
      'status', 'version', 'supersededByUserId', 'supersededAt',
      'supersedeReason', 'updatedAt'
    ]) = (to_jsonb(OLD) - ARRAY[
      'status', 'version', 'supersededByUserId', 'supersededAt',
      'supersedeReason', 'updatedAt'
    ])
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Closed or superseded branch sales KPI results are immutable except for superseding';
END;
$$ LANGUAGE plpgsql;

COMMIT;
