BEGIN;

-- Serialize first-revision publishing with result corrections and preceding-month
-- plan revisions. Lock source plans before source results to match the application
-- service lock order, then validate against the post-lock row versions.
CREATE OR REPLACE FUNCTION validate_branch_sales_kpi_current_baseline_on_publish()
RETURNS trigger AS $$
DECLARE
  source_plan_id UUID;
  source_result_id UUID;
BEGIN
  IF OLD.status = 'DRAFT'
    AND NEW.status = 'PUBLISHED'
    AND NEW."sourcePlanId" IS NULL
  THEN
    FOR source_plan_id IN
      SELECT source_plan.id
      FROM "branch_sales_kpi_targets" current_target
      JOIN "branch_sales_kpi_results" source_result
        ON source_result.id = current_target."baselineSourceResultId"
      JOIN "branch_sales_kpi_targets" source_target
        ON source_target.id = source_result."targetId"
      JOIN "branch_sales_kpi_plans" source_plan
        ON source_plan.id = source_target."planId"
      WHERE current_target."planId" = NEW.id
        AND current_target."inputSource" = 'PREVIOUS_CLOSED_RESULT'
      GROUP BY source_plan.id
      ORDER BY source_plan.id
    LOOP
      PERFORM 1
      FROM "branch_sales_kpi_plans"
      WHERE id = source_plan_id
      FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch sales KPI baseline source plan no longer exists';
      END IF;
    END LOOP;

    FOR source_result_id IN
      SELECT current_target."baselineSourceResultId"
      FROM "branch_sales_kpi_targets" current_target
      WHERE current_target."planId" = NEW.id
        AND current_target."inputSource" = 'PREVIOUS_CLOSED_RESULT'
      ORDER BY current_target."baselineSourceResultId"
    LOOP
      IF source_result_id IS NULL THEN
        RAISE EXCEPTION 'Branch sales KPI baseline source result is required';
      END IF;

      PERFORM 1
      FROM "branch_sales_kpi_results"
      WHERE id = source_result_id
      FOR SHARE;
      IF NOT FOUND THEN
        RAISE EXCEPTION 'Branch sales KPI baseline source result no longer exists';
      END IF;
    END LOOP;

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
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
