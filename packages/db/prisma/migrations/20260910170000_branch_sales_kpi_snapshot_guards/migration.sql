-- A same-month plan revision must retain the revenue unit/scale of its source
-- snapshot even when the company's current display configuration has changed.
-- First revisions still snapshot the company's current configuration.
CREATE OR REPLACE FUNCTION validate_branch_sales_kpi_plan_scope()
RETURNS trigger AS $$
DECLARE
  require_current_revenue_snapshot BOOLEAN := FALSE;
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
      AND source.status IN ('PUBLISHED', 'SUPERSEDED')
      AND source."revenueUnit" = NEW."revenueUnit"
      AND source."revenueScale" = NEW."revenueScale";
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI source plan must be the preceding published revision with the same revenue snapshot';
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

  IF NEW."sourcePlanId" IS NULL THEN
    IF TG_OP = 'INSERT' THEN
      require_current_revenue_snapshot := TRUE;
    ELSIF OLD.status = 'DRAFT' THEN
      require_current_revenue_snapshot := TRUE;
    END IF;
  END IF;

  IF require_current_revenue_snapshot THEN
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
