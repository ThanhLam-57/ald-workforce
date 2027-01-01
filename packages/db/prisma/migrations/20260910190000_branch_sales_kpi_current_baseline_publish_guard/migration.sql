BEGIN;

-- First-revision plans must publish from the current result of the current
-- preceding-month plan. Same-month plan revisions intentionally retain their
-- source plan's historical baseline snapshot.
CREATE OR REPLACE FUNCTION validate_branch_sales_kpi_current_baseline_on_publish()
RETURNS trigger AS $$
BEGIN
  IF OLD.status = 'DRAFT'
    AND NEW.status = 'PUBLISHED'
    AND NEW."sourcePlanId" IS NULL
  THEN
    PERFORM 1
    FROM "branch_sales_kpi_targets" current_target
    WHERE current_target."planId" = NEW.id
      AND current_target."inputSource" = 'PREVIOUS_CLOSED_RESULT'
      AND NOT EXISTS (
        SELECT 1
        FROM "branch_sales_kpi_results" source_result
        JOIN "branch_sales_kpi_targets" source_target
          ON source_target.id = source_result."targetId"
        JOIN "branch_sales_kpi_plans" source_plan
          ON source_plan.id = source_target."planId"
        WHERE source_result.id = current_target."baselineSourceResultId"
          AND source_result."companyId" = NEW."companyId"
          AND source_result."branchId" = current_target."branchId"
          AND source_result.status = 'CLOSED'
          AND source_target."companyId" = NEW."companyId"
          AND source_target."branchId" = current_target."branchId"
          AND source_plan."companyId" = NEW."companyId"
          AND source_plan."businessMonth" =
            (NEW."businessMonth" - INTERVAL '1 month')::date
          AND source_plan.status = 'PUBLISHED'
          AND source_plan."revenueUnit" = NEW."revenueUnit"
          AND source_plan."revenueScale" = NEW."revenueScale"
      );
    IF FOUND THEN
      RAISE EXCEPTION 'Branch sales KPI publish requires the current published result from the immediately preceding month';
    END IF;

    PERFORM source_result.id
    FROM "branch_sales_kpi_targets" current_target
    JOIN "branch_sales_kpi_results" source_result
      ON source_result.id = current_target."baselineSourceResultId"
    JOIN "branch_sales_kpi_targets" source_target
      ON source_target.id = source_result."targetId"
    JOIN "branch_sales_kpi_plans" source_plan
      ON source_plan.id = source_target."planId"
    WHERE current_target."planId" = NEW.id
      AND current_target."inputSource" = 'PREVIOUS_CLOSED_RESULT'
      AND source_result.status = 'CLOSED'
      AND source_plan.status = 'PUBLISHED'
    FOR SHARE OF source_result, source_plan;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "branch_sales_kpi_plans_05_current_baseline"
BEFORE UPDATE ON "branch_sales_kpi_plans"
FOR EACH ROW EXECUTE FUNCTION validate_branch_sales_kpi_current_baseline_on_publish();

COMMIT;
