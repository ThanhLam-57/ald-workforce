-- Branch sales KPI is a separate, versioned ledger from manager KPI evaluations.
-- Published plans and closed results are preserved as immutable snapshots.
ALTER TYPE "RuleSetType" ADD VALUE 'BRANCH_SALES_KPI_POLICY';

CREATE TYPE "BranchSalesKpiPlanStatus" AS ENUM ('DRAFT', 'PUBLISHED', 'SUPERSEDED');
CREATE TYPE "BranchSalesKpiTargetInputSource" AS ENUM ('PREVIOUS_CLOSED_RESULT', 'MANUAL_BASELINE');
CREATE TYPE "BranchSalesKpiResultStatus" AS ENUM ('CLOSED', 'SUPERSEDED');

CREATE TABLE "branch_sales_kpi_plans" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "businessMonth" DATE NOT NULL,
  "revision" INTEGER NOT NULL,
  "sourcePlanId" UUID,
  "ruleVersionId" UUID NOT NULL,
  "revenueUnit" "RevenueUnit" NOT NULL,
  "revenueScale" INTEGER NOT NULL,
  "companyTargetAmount" BIGINT,
  "status" "BranchSalesKpiPlanStatus" NOT NULL DEFAULT 'DRAFT',
  "version" INTEGER NOT NULL DEFAULT 1,
  "creationReason" TEXT NOT NULL,
  "correctionReason" TEXT,
  "createdByUserId" UUID NOT NULL,
  "publishedByUserId" UUID,
  "publishedAt" TIMESTAMPTZ(3),
  "publishReason" TEXT,
  "supersededByUserId" UUID,
  "supersededAt" TIMESTAMPTZ(3),
  "supersedeReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "branch_sales_kpi_plans_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_sales_kpi_plans_month_alignment_check"
    CHECK ("businessMonth" = date_trunc('month', "businessMonth")::date),
  CONSTRAINT "branch_sales_kpi_plans_positive_values_check"
    CHECK (
      "revision" > 0
      AND "version" > 0
      AND "revenueScale" > 0
      AND ("companyTargetAmount" IS NULL OR "companyTargetAmount" > 0)
      AND btrim("creationReason") <> ''
    ),
  CONSTRAINT "branch_sales_kpi_plans_revision_lineage_check"
    CHECK (
      ("revision" = 1 AND "sourcePlanId" IS NULL AND "correctionReason" IS NULL)
      OR
      ("revision" > 1 AND "sourcePlanId" IS NOT NULL
        AND "correctionReason" IS NOT NULL AND btrim("correctionReason") <> '')
    ),
  CONSTRAINT "branch_sales_kpi_plans_lifecycle_fields_check"
    CHECK (
      ("status" = 'DRAFT'
        AND "publishedByUserId" IS NULL AND "publishedAt" IS NULL AND "publishReason" IS NULL
        AND "supersededByUserId" IS NULL AND "supersededAt" IS NULL AND "supersedeReason" IS NULL)
      OR
      ("status" = 'PUBLISHED'
        AND "companyTargetAmount" IS NOT NULL
        AND "publishedByUserId" IS NOT NULL AND "publishedAt" IS NOT NULL
        AND "publishReason" IS NOT NULL AND btrim("publishReason") <> ''
        AND "supersededByUserId" IS NULL AND "supersededAt" IS NULL AND "supersedeReason" IS NULL)
      OR
      ("status" = 'SUPERSEDED'
        AND "companyTargetAmount" IS NOT NULL
        AND "publishedByUserId" IS NOT NULL AND "publishedAt" IS NOT NULL
        AND "publishReason" IS NOT NULL AND btrim("publishReason") <> ''
        AND "supersededByUserId" IS NOT NULL AND "supersededAt" IS NOT NULL
        AND "supersedeReason" IS NOT NULL AND btrim("supersedeReason") <> '')
    )
);

CREATE TABLE "branch_sales_kpi_targets" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "planId" UUID NOT NULL,
  "responsibleManagerStaffId" UUID,
  "inputSource" "BranchSalesKpiTargetInputSource",
  "previousTargetAmount" BIGINT,
  "previousActualAmount" BIGINT,
  "completionBps" BIGINT,
  "growthBandCode" TEXT,
  "growthRateBps" INTEGER,
  "formulaTargetAmount" BIGINT,
  "directorOverrideAmount" BIGINT,
  "directorOverrideReason" TEXT,
  "directorOverrideByUserId" UUID,
  "directorOverrideAt" TIMESTAMPTZ(3),
  "finalTargetAmount" BIGINT,
  "manualBaselineReason" TEXT,
  "manualBaselineByUserId" UUID,
  "manualBaselineAt" TIMESTAMPTZ(3),
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdByUserId" UUID NOT NULL,
  "updatedByUserId" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "branch_sales_kpi_targets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_sales_kpi_targets_amounts_check"
    CHECK (
      "version" > 0
      AND ("previousTargetAmount" IS NULL OR "previousTargetAmount" > 0)
      AND ("previousActualAmount" IS NULL OR "previousActualAmount" >= 0)
      AND ("completionBps" IS NULL OR "completionBps" >= 0)
      AND ("growthRateBps" IS NULL OR "growthRateBps" >= 0)
      AND ("formulaTargetAmount" IS NULL OR "formulaTargetAmount" > 0)
      AND ("directorOverrideAmount" IS NULL OR "directorOverrideAmount" > 0)
      AND ("finalTargetAmount" IS NULL OR "finalTargetAmount" > 0)
    ),
  CONSTRAINT "branch_sales_kpi_targets_baseline_fields_check"
    CHECK (
      ("inputSource" = 'MANUAL_BASELINE'
        AND "manualBaselineReason" IS NOT NULL AND btrim("manualBaselineReason") <> ''
        AND "manualBaselineByUserId" IS NOT NULL AND "manualBaselineAt" IS NOT NULL)
      OR
      ("inputSource" IS DISTINCT FROM 'MANUAL_BASELINE'
        AND "manualBaselineReason" IS NULL
        AND "manualBaselineByUserId" IS NULL AND "manualBaselineAt" IS NULL)
    ),
  CONSTRAINT "branch_sales_kpi_targets_override_fields_check"
    CHECK (
      ("directorOverrideAmount" IS NULL
        AND "directorOverrideReason" IS NULL
        AND "directorOverrideByUserId" IS NULL AND "directorOverrideAt" IS NULL)
      OR
      ("directorOverrideAmount" IS NOT NULL
        AND "directorOverrideReason" IS NOT NULL AND btrim("directorOverrideReason") <> ''
        AND "directorOverrideByUserId" IS NOT NULL AND "directorOverrideAt" IS NOT NULL)
    ),
  CONSTRAINT "branch_sales_kpi_targets_final_amount_check"
    CHECK (
      "finalTargetAmount" IS NULL
      OR "finalTargetAmount" = COALESCE("directorOverrideAmount", "formulaTargetAmount")
    )
);

CREATE TABLE "branch_sales_kpi_results" (
  "id" UUID NOT NULL,
  "companyId" UUID NOT NULL,
  "branchId" UUID NOT NULL,
  "targetId" UUID NOT NULL,
  "ruleVersionId" UUID NOT NULL,
  "revision" INTEGER NOT NULL,
  "sourceResultId" UUID,
  "status" "BranchSalesKpiResultStatus" NOT NULL DEFAULT 'CLOSED',
  "sourceActualAmount" BIGINT NOT NULL,
  "actualOverrideAmount" BIGINT,
  "actualOverrideReason" TEXT,
  "actualOverrideByUserId" UUID,
  "actualOverrideAt" TIMESTAMPTZ(3),
  "finalActualAmount" BIGINT NOT NULL,
  "completionBps" BIGINT NOT NULL,
  "gradeCode" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "correctionReason" TEXT,
  "closedByUserId" UUID NOT NULL,
  "closedAt" TIMESTAMPTZ(3) NOT NULL,
  "closeReason" TEXT NOT NULL,
  "supersededByUserId" UUID,
  "supersededAt" TIMESTAMPTZ(3),
  "supersedeReason" TEXT,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,

  CONSTRAINT "branch_sales_kpi_results_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_sales_kpi_results_values_check"
    CHECK (
      "revision" > 0 AND "version" > 0
      AND "sourceActualAmount" >= 0
      AND ("actualOverrideAmount" IS NULL OR "actualOverrideAmount" >= 0)
      AND "finalActualAmount" >= 0
      AND "completionBps" >= 0
      AND btrim("gradeCode") <> ''
      AND btrim("closeReason") <> ''
    ),
  CONSTRAINT "branch_sales_kpi_results_revision_lineage_check"
    CHECK (
      ("revision" = 1 AND "sourceResultId" IS NULL AND "correctionReason" IS NULL)
      OR
      ("revision" > 1 AND "sourceResultId" IS NOT NULL
        AND "correctionReason" IS NOT NULL AND btrim("correctionReason") <> '')
    ),
  CONSTRAINT "branch_sales_kpi_results_override_fields_check"
    CHECK (
      ("actualOverrideAmount" IS NULL
        AND "actualOverrideReason" IS NULL
        AND "actualOverrideByUserId" IS NULL AND "actualOverrideAt" IS NULL)
      OR
      ("actualOverrideAmount" IS NOT NULL
        AND "actualOverrideReason" IS NOT NULL AND btrim("actualOverrideReason") <> ''
        AND "actualOverrideByUserId" IS NOT NULL AND "actualOverrideAt" IS NOT NULL)
    ),
  CONSTRAINT "branch_sales_kpi_results_final_amount_check"
    CHECK ("finalActualAmount" = COALESCE("actualOverrideAmount", "sourceActualAmount")),
  CONSTRAINT "branch_sales_kpi_results_lifecycle_fields_check"
    CHECK (
      ("status" = 'CLOSED'
        AND "supersededByUserId" IS NULL AND "supersededAt" IS NULL AND "supersedeReason" IS NULL)
      OR
      ("status" = 'SUPERSEDED'
        AND "supersededByUserId" IS NOT NULL AND "supersededAt" IS NOT NULL
        AND "supersedeReason" IS NOT NULL AND btrim("supersedeReason") <> '')
    )
);

CREATE UNIQUE INDEX "branch_sales_kpi_plans_company_month_revision_key"
  ON "branch_sales_kpi_plans"("companyId", "businessMonth", "revision");
CREATE UNIQUE INDEX "branch_sales_kpi_plans_one_published_per_month_key"
  ON "branch_sales_kpi_plans"("companyId", "businessMonth")
  WHERE "status" = 'PUBLISHED';
CREATE INDEX "branch_sales_kpi_plans_company_month_status_idx"
  ON "branch_sales_kpi_plans"("companyId", "businessMonth", "status");
CREATE INDEX "branch_sales_kpi_plans_company_rule_version_idx"
  ON "branch_sales_kpi_plans"("companyId", "ruleVersionId");
CREATE INDEX "branch_sales_kpi_plans_company_source_idx"
  ON "branch_sales_kpi_plans"("companyId", "sourcePlanId");

CREATE UNIQUE INDEX "branch_sales_kpi_targets_plan_branch_key"
  ON "branch_sales_kpi_targets"("planId", "branchId");
CREATE INDEX "branch_sales_kpi_targets_company_branch_plan_idx"
  ON "branch_sales_kpi_targets"("companyId", "branchId", "planId");
CREATE INDEX "branch_sales_kpi_targets_company_manager_plan_idx"
  ON "branch_sales_kpi_targets"("companyId", "responsibleManagerStaffId", "planId");

CREATE UNIQUE INDEX "branch_sales_kpi_results_source_key"
  ON "branch_sales_kpi_results"("sourceResultId");
CREATE UNIQUE INDEX "branch_sales_kpi_results_target_revision_key"
  ON "branch_sales_kpi_results"("targetId", "revision");
CREATE UNIQUE INDEX "branch_sales_kpi_results_one_closed_per_target_key"
  ON "branch_sales_kpi_results"("targetId")
  WHERE "status" = 'CLOSED';
CREATE INDEX "branch_sales_kpi_results_company_branch_closed_idx"
  ON "branch_sales_kpi_results"("companyId", "branchId", "closedAt" DESC);
CREATE INDEX "branch_sales_kpi_results_company_target_status_idx"
  ON "branch_sales_kpi_results"("companyId", "targetId", "status");
CREATE INDEX "branch_sales_kpi_results_company_rule_version_idx"
  ON "branch_sales_kpi_results"("companyId", "ruleVersionId");

ALTER TABLE "branch_sales_kpi_plans"
  ADD CONSTRAINT "branch_sales_kpi_plans_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_plans_sourcePlanId_fkey"
    FOREIGN KEY ("sourcePlanId") REFERENCES "branch_sales_kpi_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_plans_ruleVersionId_fkey"
    FOREIGN KEY ("ruleVersionId") REFERENCES "rule_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_plans_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_plans_publishedByUserId_fkey"
    FOREIGN KEY ("publishedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_plans_supersededByUserId_fkey"
    FOREIGN KEY ("supersededByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "branch_sales_kpi_targets"
  ADD CONSTRAINT "branch_sales_kpi_targets_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_planId_fkey"
    FOREIGN KEY ("planId") REFERENCES "branch_sales_kpi_plans"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_responsibleManagerStaffId_fkey"
    FOREIGN KEY ("responsibleManagerStaffId") REFERENCES "staff_members"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_directorOverrideByUserId_fkey"
    FOREIGN KEY ("directorOverrideByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_manualBaselineByUserId_fkey"
    FOREIGN KEY ("manualBaselineByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_createdByUserId_fkey"
    FOREIGN KEY ("createdByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_targets_updatedByUserId_fkey"
    FOREIGN KEY ("updatedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "branch_sales_kpi_results"
  ADD CONSTRAINT "branch_sales_kpi_results_companyId_fkey"
    FOREIGN KEY ("companyId") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_branchId_fkey"
    FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_targetId_fkey"
    FOREIGN KEY ("targetId") REFERENCES "branch_sales_kpi_targets"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_ruleVersionId_fkey"
    FOREIGN KEY ("ruleVersionId") REFERENCES "rule_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_sourceResultId_fkey"
    FOREIGN KEY ("sourceResultId") REFERENCES "branch_sales_kpi_results"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_actualOverrideByUserId_fkey"
    FOREIGN KEY ("actualOverrideByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_closedByUserId_fkey"
    FOREIGN KEY ("closedByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "branch_sales_kpi_results_supersededByUserId_fkey"
    FOREIGN KEY ("supersededByUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Tenant and lineage checks supplement ordinary foreign keys so redundant scope
-- columns can never point at another company's branch, staff, rule, or actor.
CREATE OR REPLACE FUNCTION validate_branch_sales_kpi_plan_scope()
RETURNS trigger AS $$
BEGIN
  PERFORM 1
  FROM "rule_versions" version
  JOIN "rule_sets" rule_set ON rule_set.id = version."ruleSetId"
  WHERE version.id = NEW."ruleVersionId"
    AND version."companyId" = NEW."companyId"
    AND rule_set."companyId" = NEW."companyId"
    AND rule_set.type = 'BRANCH_SALES_KPI_POLICY'
    AND rule_set."managementMode" = 'VERSIONED';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI plan rule must be a VERSIONED BRANCH_SALES_KPI_POLICY in the same company';
  END IF;

  IF NEW."sourcePlanId" IS NOT NULL THEN
    PERFORM 1
    FROM "branch_sales_kpi_plans" source
    WHERE source.id = NEW."sourcePlanId"
      AND source."companyId" = NEW."companyId"
      AND source."businessMonth" = NEW."businessMonth"
      AND source.revision = NEW.revision - 1
      AND source.status IN ('PUBLISHED', 'SUPERSEDED');
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI source plan must be the preceding published revision for the same company and month';
    END IF;
  END IF;

  PERFORM 1 FROM "users"
  WHERE id = NEW."createdByUserId" AND "companyId" = NEW."companyId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI plan creator must belong to the same company';
  END IF;

  IF NEW."publishedByUserId" IS NOT NULL THEN
    PERFORM 1 FROM "users"
    WHERE id = NEW."publishedByUserId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI plan publisher must belong to the same company';
    END IF;
  END IF;

  IF NEW."supersededByUserId" IS NOT NULL THEN
    PERFORM 1 FROM "users"
    WHERE id = NEW."supersededByUserId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI plan superseding actor must belong to the same company';
    END IF;
  END IF;

  IF TG_OP = 'INSERT' OR OLD.status = 'DRAFT' THEN
    PERFORM 1 FROM "companies"
    WHERE id = NEW."companyId"
      AND "revenueUnit" = NEW."revenueUnit"
      AND "revenueScale" = NEW."revenueScale"
    FOR SHARE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI revenue unit and scale must snapshot the company configuration';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "branch_sales_kpi_plans_00_scope"
BEFORE INSERT OR UPDATE ON "branch_sales_kpi_plans"
FOR EACH ROW EXECUTE FUNCTION validate_branch_sales_kpi_plan_scope();

CREATE OR REPLACE FUNCTION protect_branch_sales_kpi_plan()
RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Branch sales KPI plans cannot be hard-deleted';
  END IF;

  IF NEW."companyId" IS DISTINCT FROM OLD."companyId"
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

CREATE TRIGGER "branch_sales_kpi_plans_10_guard"
BEFORE UPDATE OR DELETE ON "branch_sales_kpi_plans"
FOR EACH ROW EXECUTE FUNCTION protect_branch_sales_kpi_plan();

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

CREATE TRIGGER "branch_sales_kpi_targets_00_scope"
BEFORE INSERT OR UPDATE ON "branch_sales_kpi_targets"
FOR EACH ROW EXECUTE FUNCTION validate_branch_sales_kpi_target_scope();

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
    IF NEW."companyId" IS DISTINCT FROM OLD."companyId"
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

CREATE TRIGGER "branch_sales_kpi_targets_10_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "branch_sales_kpi_targets"
FOR EACH ROW EXECUTE FUNCTION protect_branch_sales_kpi_target();

CREATE OR REPLACE FUNCTION validate_branch_sales_kpi_result_scope()
RETURNS trigger AS $$
BEGIN
  PERFORM 1
  FROM "branch_sales_kpi_targets" target
  JOIN "branch_sales_kpi_plans" plan ON plan.id = target."planId"
  WHERE target.id = NEW."targetId"
    AND target."companyId" = NEW."companyId"
    AND target."branchId" = NEW."branchId"
    AND plan."companyId" = NEW."companyId"
    AND plan."ruleVersionId" = NEW."ruleVersionId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI result scope and rule must match its target plan';
  END IF;

  IF NEW."sourceResultId" IS NOT NULL THEN
    PERFORM 1 FROM "branch_sales_kpi_results" source
    WHERE source.id = NEW."sourceResultId"
      AND source."companyId" = NEW."companyId"
      AND source."branchId" = NEW."branchId"
      AND source."targetId" = NEW."targetId"
      AND source.revision = NEW.revision - 1
      AND source.status = 'SUPERSEDED';
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI source result must be the preceding superseded revision of the same target';
    END IF;
  END IF;

  PERFORM 1 FROM "users"
  WHERE id = NEW."closedByUserId" AND "companyId" = NEW."companyId";
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Branch sales KPI closing actor must belong to the same company';
  END IF;

  IF NEW."actualOverrideByUserId" IS NOT NULL THEN
    PERFORM 1 FROM "users"
    WHERE id = NEW."actualOverrideByUserId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI actual override actor must belong to the same company';
    END IF;
  END IF;

  IF NEW."supersededByUserId" IS NOT NULL THEN
    PERFORM 1 FROM "users"
    WHERE id = NEW."supersededByUserId" AND "companyId" = NEW."companyId";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI result superseding actor must belong to the same company';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "branch_sales_kpi_results_00_scope"
BEFORE INSERT OR UPDATE ON "branch_sales_kpi_results"
FOR EACH ROW EXECUTE FUNCTION validate_branch_sales_kpi_result_scope();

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

    IF NEW.revision = 1 AND parent_status <> 'PUBLISHED' THEN
      RAISE EXCEPTION 'Initial branch sales KPI results require a published plan';
    END IF;
    IF NEW.revision > 1 AND parent_status NOT IN ('PUBLISHED', 'SUPERSEDED') THEN
      RAISE EXCEPTION 'Branch sales KPI result corrections require a published plan history';
    END IF;
    RETURN NEW;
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

CREATE TRIGGER "branch_sales_kpi_results_10_guard"
BEFORE INSERT OR UPDATE OR DELETE ON "branch_sales_kpi_results"
FOR EACH ROW EXECUTE FUNCTION protect_branch_sales_kpi_result();
