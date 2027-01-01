BEGIN;

ALTER TYPE "BranchSalesKpiTargetInputSource" ADD VALUE 'MANUAL_TARGET';

COMMIT;

-- PostgreSQL requires a newly-added enum value to be committed before it can
-- be referenced by constraints or functions.
BEGIN;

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
    ("inputSource" = 'MANUAL_TARGET'
      AND "baselineSourceResultId" IS NULL
      AND "manualBaselineReason" IS NULL
      AND "manualBaselineByUserId" IS NULL
      AND "manualBaselineAt" IS NULL)
    OR
    ("inputSource" IS NULL
      AND "baselineSourceResultId" IS NULL
      AND "manualBaselineReason" IS NULL
      AND "manualBaselineByUserId" IS NULL
      AND "manualBaselineAt" IS NULL)
  );

ALTER TABLE "branch_sales_kpi_targets"
  ADD CONSTRAINT "branch_sales_kpi_targets_manual_target_shape_check"
  CHECK (
    "inputSource" IS DISTINCT FROM 'MANUAL_TARGET'
    OR (
      "baselineSourceResultId" IS NULL
      AND "previousTargetAmount" IS NULL
      AND "previousActualAmount" IS NULL
      AND "completionBps" IS NULL
      AND "growthBandCode" IS NULL
      AND "growthRateBps" IS NULL
      AND "formulaTargetAmount" IS NULL
      AND "manualBaselineReason" IS NULL
      AND "manualBaselineByUserId" IS NULL
      AND "manualBaselineAt" IS NULL
      AND "directorOverrideAmount" IS NOT NULL
      AND "directorOverrideReason" IS NOT NULL
      AND btrim("directorOverrideReason") <> ''
      AND "directorOverrideByUserId" IS NOT NULL
      AND "directorOverrideAt" IS NOT NULL
      AND "finalTargetAmount" = "directorOverrideAmount"
    )
  );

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
        OR target."finalTargetAmount" IS NULL
        OR (
          target."inputSource" = 'MANUAL_TARGET'
          AND (
            target."baselineSourceResultId" IS NOT NULL
            OR target."previousTargetAmount" IS NOT NULL
            OR target."previousActualAmount" IS NOT NULL
            OR target."completionBps" IS NOT NULL
            OR target."growthBandCode" IS NOT NULL
            OR target."growthRateBps" IS NOT NULL
            OR target."formulaTargetAmount" IS NOT NULL
            OR target."manualBaselineReason" IS NOT NULL
            OR target."manualBaselineByUserId" IS NOT NULL
            OR target."manualBaselineAt" IS NOT NULL
            OR target."directorOverrideAmount" IS NULL
            OR target."directorOverrideReason" IS NULL
            OR btrim(target."directorOverrideReason") = ''
            OR target."directorOverrideByUserId" IS NULL
            OR target."directorOverrideAt" IS NULL
            OR target."finalTargetAmount" IS DISTINCT FROM target."directorOverrideAmount"
          )
        )
        OR (
          target."inputSource" <> 'MANUAL_TARGET'
          AND (
            target."inputSource" NOT IN ('PREVIOUS_CLOSED_RESULT', 'MANUAL_BASELINE')
            OR target."previousTargetAmount" IS NULL
            OR target."previousActualAmount" IS NULL
            OR target."completionBps" IS NULL
            OR target."growthBandCode" IS NULL
            OR btrim(target."growthBandCode") = ''
            OR target."growthRateBps" IS NULL
            OR target."formulaTargetAmount" IS NULL
          )
        )
      );
    IF FOUND THEN
      RAISE EXCEPTION 'Every branch sales KPI target must be complete before publishing';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
