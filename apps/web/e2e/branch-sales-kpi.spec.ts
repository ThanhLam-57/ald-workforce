import type {
  BranchSalesKpiAssignmentDto,
  BranchSalesKpiPlanDto,
  BranchSalesKpiPolicyDto,
  BranchSalesKpiPolicyVersionDto,
  BranchSalesKpiReportDto,
} from "@ald/contracts";
import { expect, test, type APIResponse, type Page, type Response } from "@playwright/test";

type ApiEnvelope<T> = Readonly<{ data: T }>;

const apiPaths = {
  assignment: "/api/branch-sales-kpi/assignment-form",
  plans: "/api/branch-sales-kpi/plans",
  policy: "/api/branch-sales-kpi/policy",
  reports: "/api/branch-sales-kpi/reports",
} as const;

let scenarioMonth = "";

async function responseData<T>(response: APIResponse | Response): Promise<T> {
  const body = (await response.json()) as ApiEnvelope<T> | Readonly<{ error?: unknown }>;
  expect(response.ok(), JSON.stringify(body)).toBe(true);
  expect(body).toHaveProperty("data");
  return (body as ApiEnvelope<T>).data;
}

async function signInWithUsername(page: Page, username: string, password: string) {
  await page.context().clearCookies();
  const response = await page.request.post("/api/auth/sign-in/username", {
    data: { username, password },
  });
  expect(response.ok()).toBe(true);
}

function currentBusinessMonth(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(new Date());
  return `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}`;
}

function addMonths(month: string, amount: number): string {
  const [yearText, monthText] = month.split("-");
  const date = new Date(Date.UTC(Number(yearText), Number(monthText) - 1 + amount, 1));
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function monthStart(month: string): string {
  return `${month}-01`;
}

function intervalCoversMonth(version: BranchSalesKpiPolicyVersionDto, month: string): boolean {
  const start = monthStart(month);
  return (
    version.status !== "DRAFT" &&
    version.effectiveFrom !== null &&
    version.effectiveFrom <= start &&
    (version.effectiveTo === null || version.effectiveTo > start)
  );
}

function intervalOverlapsMonth(version: BranchSalesKpiPolicyVersionDto, month: string): boolean {
  const start = monthStart(month);
  const end = monthStart(addMonths(month, 1));
  return (
    version.status !== "DRAFT" &&
    version.effectiveFrom !== null &&
    version.effectiveFrom < end &&
    (version.effectiveTo === null || version.effectiveTo > start)
  );
}

async function chooseScenarioMonthAndEnsurePolicy(page: Page): Promise<string> {
  const [policy, plans] = await Promise.all([
    page.request.get(apiPaths.policy).then(responseData<BranchSalesKpiPolicyDto>),
    page.request.get(apiPaths.plans).then(responseData<readonly BranchSalesKpiPlanDto[]>),
  ]);
  const plannedMonths = new Set(plans.map((plan) => plan.month));
  const candidates = Array.from({ length: 48 }, (_, index) =>
    addMonths(currentBusinessMonth(), index + 1),
  ).filter((month) => !plannedMonths.has(month) && !plannedMonths.has(addMonths(month, -1)));
  const covered = candidates.find((month) =>
    policy.versions.some((version) => intervalCoversMonth(version, month)),
  );
  if (covered) return covered;

  const available = candidates.find(
    (month) => !policy.versions.some((version) => intervalOverlapsMonth(version, month)),
  );
  expect(available, "Cần một tháng trống trong bốn năm tới để chạy E2E KPI cơ sở.").toBeTruthy();

  const created = await responseData<BranchSalesKpiPolicyVersionDto>(
    await page.request.post(`${apiPaths.policy}/drafts`, {
      data: {
        cloneFromVersionId: null,
        notes: "Rule tạo bởi E2E KPI doanh số cơ sở",
        reason: "Khởi tạo rule phục vụ kiểm thử E2E",
      },
    }),
  );
  const updated = await responseData<BranchSalesKpiPolicyVersionDto>(
    await page.request.patch(`${apiPaths.policy}/versions/${created.id}`, {
      data: {
        configuration: created.configuration,
        notes: "Rule E2E đã kiểm tra draft trước khi phát hành",
        rowVersion: created.rowVersion,
        reason: "Kiểm tra vòng đời draft rule trong E2E",
      },
    }),
  );
  const published = await responseData<BranchSalesKpiPolicyVersionDto>(
    await page.request.post(`${apiPaths.policy}/versions/${updated.id}/publish`, {
      data: {
        effectiveFrom: monthStart(available!),
        effectiveTo: monthStart(addMonths(available!, 1)),
        rowVersion: updated.rowVersion,
        reason: "Phát hành rule cho tháng kiểm thử E2E",
      },
    }),
  );
  expect(published.status).toMatch(/ACTIVE|SCHEDULED/);
  return available!;
}

/**
 * Publish KPI yêu cầu mọi cơ sở đang hoạt động có quản lý. Các spec khác dùng chung database
 * có thể để lại cơ sở chưa phân công, nên tạo quản lý riêng thay vì phụ thuộc thứ tự chạy.
 */
async function ensureManagersForExtraBranches(page: Page, month: string) {
  const response = await page.request.get("/api/branches");
  expect(response.ok()).toBe(true);
  const branches = (
    (await response.json()) as { data: Array<{ id: string; code: string; isActive: boolean }> }
  ).data.filter((branch) => branch.isActive && !["DEMO", "BRANCH-B"].includes(branch.code));
  for (const [index, branch] of branches.entries()) {
    const suffix = `${Date.now().toString(36)}${index}`;
    const effectiveFrom = `${month}-01`;
    const create = async (path: string, data: Record<string, unknown>) => {
      const created = await page.request.post(path, { data });
      expect(created.ok(), await created.text()).toBe(true);
      return ((await created.json()) as { data: { id: string } }).data;
    };
    const staff = await create("/api/staff", {
      staffCode: `QL${suffix}`,
      fullName: `Quản lý KPI ${suffix}`,
      jobTitle: "Quản lý đào tạo",
      employmentCategory: "OFFICIAL",
      joinedDate: effectiveFrom,
      officialDate: effectiveFrom,
    });
    await create("/api/users", {
      email: `ql_${suffix}@test.local`,
      username: `ql_${suffix}`,
      password: "Temporary-Password-123!",
      name: `Quản lý KPI ${suffix}`,
      role: "TRAINING_MANAGER",
      staffId: staff.id,
    });
    await create("/api/assignments", {
      staffId: staff.id,
      branchId: branch.id,
      assignmentType: "PRIMARY_MANAGER",
      effectiveFrom,
      effectiveTo: null,
    });
  }
}

async function selectMonth(page: Page, heading: string, month: string) {
  const [year = "", monthNumber = ""] = month.split("-");
  const section = page.locator("section").filter({
    has: page.getByRole("heading", { name: heading, exact: true }),
  });
  await expect(section).toHaveCount(1);
  const yearPicker = page.getByRole("combobox", { name: "Năm", exact: true });
  const monthPicker = page.getByRole("combobox", { name: "Tháng", exact: true });
  await expect(yearPicker).toBeVisible();
  await expect(monthPicker).toBeVisible();
  await yearPicker.selectOption(year);
  await monthPicker.selectOption(monthNumber);
  return section;
}

function actionReason(section: ReturnType<Page["locator"]>) {
  return section.locator("label").filter({ hasText: "Lý do thao tác" }).locator("textarea");
}

test.describe.serial("KPI doanh số cơ sở", () => {
  test("GM giao KPI trực tiếp rồi đi trọn lifecycle correction và revision", async ({ page }) => {
    test.slow();
    scenarioMonth = await chooseScenarioMonthAndEnsurePolicy(page);
    await ensureManagersForExtraBranches(page, scenarioMonth);

    await page.goto("/manager-kpi/assignment-forms");
    const emptyAssignmentSection = await selectMonth(page, "Phiếu giao KPI cơ sở", scenarioMonth);
    await expect(emptyAssignmentSection).toContainText("KPI có thể được giao bổ sung trong tháng");

    await page.goto("/manager-kpi/branch-settings");
    await expect(
      page.getByRole("heading", { level: 1, name: "Thiết lập KPI cơ sở", exact: true }),
    ).toBeVisible();
    await expect(page.getByText("Công thức và xếp loại (nâng cao)", { exact: true })).toBeVisible();

    const settingsSection = await selectMonth(page, "Thiết lập KPI cơ sở", scenarioMonth);
    await expect(settingsSection).toContainText("Có thể giao vào bất kỳ ngày nào trong tháng");
    await expect(settingsSection.getByText(/Chưa có kế hoạch cho/)).toBeVisible();
    const sharedReason = "Giao KPI tháng theo quyết định đã được duyệt";
    const createReason = settingsSection.getByLabel(/^Lý do giao KPI/);
    await createReason.fill(sharedReason);

    const createResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === apiPaths.plans &&
        response.request().method() === "POST",
    );
    await settingsSection.getByRole("button", { name: "Bắt đầu nhập KPI" }).click();
    const createdPlan = await responseData<BranchSalesKpiPlanDto>(await createResponsePromise);
    expect(createdPlan.status).toBe("DRAFT");
    expect(createdPlan.targets.length).toBeGreaterThanOrEqual(2);
    await expect(settingsSection.getByLabel(/^Lý do giao KPI/)).toHaveValue(sharedReason);
    await expect(
      settingsSection.getByRole("table", { name: "Bảng giao KPI tháng theo cơ sở" }),
    ).toBeVisible();
    await expect(
      settingsSection.getByRole("columnheader", { name: "KPI tháng này" }),
    ).toBeVisible();
    await expect(
      settingsSection.getByRole("columnheader", { name: /Ghi chú riêng/ }),
    ).toBeVisible();

    const keyboardTarget = createdPlan.targets[0]!;
    const keyboardKpiInput = settingsSection.getByLabel(
      `KPI tháng này ${keyboardTarget.branch.name}`,
    );
    const keyboardNoteInput = settingsSection.getByLabel(
      `Ghi chú riêng ${keyboardTarget.branch.name}`,
    );
    await keyboardKpiInput.focus();
    await page.keyboard.press("ArrowRight");
    await expect(keyboardKpiInput).toBeFocused();
    await page.keyboard.press("Control+Alt+ArrowRight");
    await expect(keyboardKpiInput).toBeFocused();
    await page.keyboard.press("Alt+ArrowRight");
    await expect(keyboardNoteInput).toBeFocused();
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(keyboardKpiInput).toBeFocused();

    const [, scenarioMonthNumber] = scenarioMonth.split("-");
    const alternateMonthNumber = scenarioMonthNumber === "12" ? "11" : "12";
    await keyboardKpiInput.fill("999999");
    page.once("dialog", (dialog) => dialog.dismiss());
    await settingsSection
      .getByRole("combobox", { name: "Tháng", exact: true })
      .selectOption(alternateMonthNumber);
    await expect(settingsSection.getByRole("combobox", { name: "Tháng", exact: true })).toHaveValue(
      scenarioMonthNumber!,
    );
    await expect(keyboardKpiInput).toHaveValue(/^999\.?999$/);
    await expect(settingsSection.getByLabel(/^Lý do giao KPI/)).toHaveValue(sharedReason);

    const advancedDetails = settingsSection
      .locator("details")
      .filter({ hasText: "Chi tiết công thức và phân bổ" });
    await advancedDetails.getByText("Chi tiết công thức và phân bổ", { exact: true }).click();
    const previousTargetInput = settingsSection.getByLabel(
      `KPI kỳ trước ${keyboardTarget.branch.name}`,
    );
    const previousActualInput = settingsSection.getByLabel(
      `Doanh số kỳ trước ${keyboardTarget.branch.name}`,
    );
    await expect(previousTargetInput).toBeVisible();
    await previousTargetInput.focus();
    await page.keyboard.press("ArrowRight");
    await expect(previousTargetInput).toBeFocused();
    await page.keyboard.press("Control+Alt+ArrowRight");
    await expect(previousTargetInput).toBeFocused();
    await page.keyboard.press("Alt+ArrowRight");
    await expect(previousActualInput).toBeFocused();
    await page.keyboard.press("Alt+ArrowLeft");
    await expect(previousTargetInput).toBeFocused();

    const keyboardManagerSelect = settingsSection.getByLabel(
      `Quản lý chịu trách nhiệm ${keyboardTarget.branch.name}`,
    );
    await keyboardManagerSelect.focus();
    await page.keyboard.press("Alt+ArrowDown");
    await expect(keyboardManagerSelect).toBeFocused();
    await page.keyboard.press("Escape");

    let expectedCompanyTarget = 0n;
    const expectedTargets = new Map<string, string>();
    for (const target of createdPlan.targets) {
      const branchName = target.branch.name;
      const managerSelect = settingsSection.getByLabel(`Quản lý chịu trách nhiệm ${branchName}`);
      if ((await managerSelect.inputValue()) === "") {
        const managerId = await managerSelect
          .locator('option:not([value=""])')
          .first()
          .getAttribute("value");
        expect(managerId, `Cơ sở ${target.branch.code} cần quản lý được phân công.`).toBeTruthy();
        await managerSelect.selectOption(managerId!);
      }
      const amount = target.branch.code === "DEMO" ? "1300000" : "1000000";
      expectedTargets.set(target.id, amount);
      expectedCompanyTarget += BigInt(amount);
      await settingsSection.getByLabel(`KPI tháng này ${branchName}`).fill(amount);
      const targetRow = settingsSection.getByRole("row").filter({ hasText: branchName }).first();
      await expect(targetRow).toContainText(new Intl.NumberFormat("vi-VN").format(BigInt(amount)));
      await expect(targetRow.getByText("Đã nhập thủ công", { exact: true })).toBeVisible();
    }

    await expect(
      advancedDetails.locator("dl > div").filter({ hasText: "KPI TikTok toàn công ty" }),
    ).toContainText(new Intl.NumberFormat("vi-VN").format(expectedCompanyTarget));
    await expect(
      advancedDetails.locator("dl > div").filter({ hasText: "Tổng KPI cơ sở" }),
    ).toContainText(new Intl.NumberFormat("vi-VN").format(expectedCompanyTarget));
    await expect(
      advancedDetails.getByText("Chênh lệch", { exact: true }).locator(".."),
    ).toContainText("0 ₫");
    await expect(advancedDetails.getByText("Khớp KPI công ty", { exact: true })).toBeVisible();

    await expect(settingsSection.getByLabel(/^Lý do giao KPI/)).toHaveValue(sharedReason);
    const saveResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${apiPaths.plans}/${createdPlan.id}` &&
        response.request().method() === "PATCH",
    );
    const publishResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${apiPaths.plans}/${createdPlan.id}/publish` &&
        response.request().method() === "POST",
    );
    page.once("dialog", (dialog) => dialog.accept());
    await settingsSection.getByRole("button", { name: "Lưu và giao KPI" }).click();
    const savedPlan = await responseData<BranchSalesKpiPlanDto>(await saveResponsePromise);
    const publishedPlan = await responseData<BranchSalesKpiPlanDto>(await publishResponsePromise);
    expect(savedPlan.companyTargetAmount).toBe(expectedCompanyTarget.toString());
    expect(savedPlan.allocationStatus).toBe("EQUAL");
    expect(publishedPlan.status).toBe("PUBLISHED");
    expect(publishedPlan.companyTargetAmount).toBe(expectedCompanyTarget.toString());
    for (const target of publishedPlan.targets) {
      expect(target).toMatchObject({
        sourceType: "MANUAL_TARGET",
        previousTargetAmount: null,
        previousActualAmount: null,
        formulaTargetAmount: null,
        directorOverrideAmount: expectedTargets.get(target.id),
        directorOverrideReason: sharedReason,
        finalTargetAmount: expectedTargets.get(target.id),
        status: "OVERRIDDEN",
      });
    }
    await expect(
      settingsSection.getByText("Đã lưu và giao KPI cho các cơ sở.", { exact: true }),
    ).toBeVisible();
    await expect(settingsSection.getByText(/Đã giao ngày \d{2}\/\d{2}\/\d{4}/)).toBeVisible();

    const boundaryTarget = publishedPlan.targets.find((target) => target.branch.code === "DEMO");
    expect(boundaryTarget?.finalTargetAmount).toBe("1300000");

    await page.goto("/manager-kpi/assignment-forms");
    const assignmentSection = await selectMonth(page, "Phiếu giao KPI cơ sở", scenarioMonth);
    const assignment = await responseData<BranchSalesKpiAssignmentDto>(
      await page.request.get(`${apiPaths.assignment}?month=${scenarioMonth}`),
    );
    expect(assignment.status).toBe("PUBLISHED");
    expect(assignment.rows).toHaveLength(publishedPlan.targets.length);
    const demoAssignment = assignment.rows.find((row) => row.branch.code === "DEMO");
    expect(demoAssignment?.gradeThresholds).toEqual([
      expect.objectContaining({ code: "D", minimumAmount: "0" }),
      expect.objectContaining({ code: "C", minimumAmount: "910000" }),
      expect.objectContaining({ code: "B-", minimumAmount: "1040000" }),
      expect.objectContaining({ code: "B", minimumAmount: "1170000" }),
      expect.objectContaining({ code: "B+", minimumAmount: "1300000" }),
      expect.objectContaining({ code: "A-", minimumAmount: "1430000" }),
      expect.objectContaining({ code: "A", minimumAmount: "1560000" }),
      expect.objectContaining({ code: "A+", minimumAmount: "1820000" }),
    ]);
    const assignmentTable = assignmentSection.getByRole("table", {
      name: "Phiếu giao KPI cơ sở gồm KPI 100% và mức tiền tối thiểu của từng xếp loại",
    });
    await expect(assignmentTable).toBeVisible();
    await expect(assignmentTable.getByRole("columnheader", { name: /A\+/ })).toBeVisible();

    await page.goto("/manager-kpi/branch-settings");
    const closeSection = await selectMonth(page, "Thiết lập KPI cơ sở", scenarioMonth);
    await expect(closeSection.getByRole("button", { name: "Chốt kết quả tháng" })).toBeVisible();
    await closeSection
      .getByText("Sửa doanh số thực đạt trước khi chốt (không bắt buộc)", { exact: true })
      .click();
    const demoBranchName = boundaryTarget!.branch.name;
    await closeSection
      .getByLabel(`Thực đạt nhập tay ${demoBranchName}`, { exact: true })
      .fill("1400000");
    await closeSection
      .getByLabel(`Lý do nhập tay ${demoBranchName}`, { exact: true })
      .fill("Actual đã được giám đốc xác nhận ngoài nguồn Live");
    await actionReason(closeSection).fill("Chốt KPI tháng sau khi đối soát doanh số");
    page.once("dialog", (dialog) => dialog.accept());
    const closeResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${apiPaths.plans}/${createdPlan.id}/close` &&
        response.request().method() === "POST",
    );
    await closeSection.getByRole("button", { name: "Chốt kết quả tháng" }).click();
    const closedReport = await responseData<BranchSalesKpiReportDto>(await closeResponsePromise);
    expect(closedReport.scope).toBe("INTERNAL");
    expect(closedReport.totals.completeBranchCount).toBe(publishedPlan.targets.length);
    const demoResult = closedReport.rows.find((row) => row.branch.code === "DEMO");
    expect(demoResult).toMatchObject({
      finalTargetAmount: "1300000",
      finalActualAmount: "1400000",
      completionBps: "10769",
      gradeCode: "B+",
      status: "CLOSED",
      actualOverrideAmount: "1400000",
    });

    await page.goto("/manager-kpi/reports");
    const reportSection = await selectMonth(page, "Báo cáo KPI và xếp loại quản lý", scenarioMonth);
    const reportTable = reportSection.getByRole("table", {
      name: "Chi tiết KPI và xếp loại quản lý theo cơ sở",
    });
    await expect(reportTable).toBeVisible();
    const demoRow = reportTable.getByRole("row", { name: /^DEMO Cơ sở Demo Lương/ });
    await expect(demoRow).toContainText("B+");
    await expect(demoRow).toContainText("Đã chốt");
    await expect(demoRow).toContainText("Lý do nhập KPI:");
    await expect(demoRow).not.toContainText("Điều chỉnh KPI:");
    await expect(reportTable.getByRole("columnheader", { name: "KPI công thức" })).toBeVisible();
    await expect(
      reportTable.getByRole("columnheader", { name: "Thực đạt nhập tay" }),
    ).toBeVisible();

    const correctionDetails = reportSection.locator("details").filter({
      has: page.getByText("Sửa sai kết quả đã chốt", { exact: true }),
    });
    await correctionDetails.getByText("Sửa sai kết quả đã chốt", { exact: true }).click();
    await correctionDetails
      .getByRole("combobox", { name: "Cơ sở", exact: true })
      .selectOption(boundaryTarget!.id);
    await correctionDetails.getByLabel("Doanh số đúng").fill("1560000");
    await correctionDetails
      .getByLabel("Lý do sửa")
      .fill("Đối soát lại chứng từ doanh số sau khi chốt");
    page.once("dialog", (dialog) => dialog.accept());
    const correctionResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === `${apiPaths.plans}/${createdPlan.id}/corrections` &&
        response.request().method() === "POST",
    );
    await correctionDetails.getByRole("button", { name: "Lưu kết quả đúng" }).click();
    const correctedReport = await responseData<BranchSalesKpiReportDto>(
      await correctionResponsePromise,
    );
    expect(correctedReport.scope).toBe("INTERNAL");
    if (correctedReport.scope !== "INTERNAL") {
      throw new Error("GM phải nhận báo cáo nội bộ sau correction.");
    }
    const correctedDemo = correctedReport.rows.find((row) => row.branch.code === "DEMO");
    expect(correctedDemo).toMatchObject({
      finalActualAmount: "1560000",
      completionBps: "12000",
      gradeCode: "A",
      resultRevision: 2,
      status: "CLOSED",
    });
    expect(correctedDemo?.correctionReason).toBe("Đối soát lại chứng từ doanh số sau khi chốt");

    await page.goto("/manager-kpi/branch-settings");
    const revisionSection = await selectMonth(page, "Thiết lập KPI cơ sở", scenarioMonth);
    await actionReason(revisionSection).fill("Tạo revision kế hoạch sau khi đã phát hành");
    page.once("dialog", (dialog) => dialog.accept());
    const revisionResponsePromise = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === apiPaths.plans &&
        response.request().method() === "POST",
    );
    await revisionSection.getByRole("button", { name: "Sửa KPI" }).click();
    const revision = await responseData<BranchSalesKpiPlanDto>(await revisionResponsePromise);
    expect(revision).toMatchObject({
      month: scenarioMonth,
      revision: publishedPlan.revision + 1,
      status: "DRAFT",
      companyTargetAmount: publishedPlan.companyTargetAmount,
    });
    expect(revision.targets.map((target) => target.finalTargetAmount)).toEqual(
      publishedPlan.targets.map((target) => target.finalTargetAmount),
    );

    const revisionTarget = revision.targets[0]!;
    const changedRevisionAmount = "1400000";
    await revisionSection
      .getByLabel(`KPI tháng này ${revisionTarget.branch.name}`)
      .fill(changedRevisionAmount);
    const revisionPicker = revisionSection.getByRole("combobox", { name: "Bản KPI" });
    page.once("dialog", (dialog) => dialog.dismiss());
    await revisionPicker.selectOption(publishedPlan.id);
    await expect(revisionPicker).toHaveValue(revision.id);
    await expect(
      revisionSection.getByLabel(`KPI tháng này ${revisionTarget.branch.name}`),
    ).toHaveValue(/^1\.?400\.?000$/);

    page.once("dialog", (dialog) => dialog.accept());
    await revisionSection
      .getByRole("combobox", { name: "Tháng", exact: true })
      .selectOption(alternateMonthNumber);
    await expect(revisionSection.getByRole("combobox", { name: "Tháng", exact: true })).toHaveValue(
      alternateMonthNumber,
    );
    await expect(revisionSection.getByLabel(/^Lý do (giao KPI|thao tác)/)).toHaveValue("");
  });

  test("TM chỉ xem phiếu và báo cáo đúng cơ sở, không thấy dữ liệu nội bộ hay thiết lập", async ({
    page,
  }) => {
    await signInWithUsername(
      page,
      "manager_demo",
      process.env.SEED_MANAGER_PASSWORD ?? process.env.SEED_GM_PASSWORD ?? "ChangeMe-12345!",
    );
    await page.goto("/dashboard");
    const kpiGroup = page.getByRole("button", { name: "KPI Quản lý", exact: true });
    await expect(kpiGroup).toBeVisible();
    await kpiGroup.click();
    await expect(page.getByRole("link", { name: "Thiết lập KPI cơ sở" })).toHaveCount(0);
    await expect(
      page.getByRole("link", { name: "Phiếu giao KPI cơ sở", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByRole("link", { name: "Báo cáo KPI và xếp loại quản lý", exact: true }),
    ).toBeVisible();

    await page.goto("/manager-kpi/branch-settings");
    await expect(page).toHaveURL(/\/forbidden$/);

    await page.goto("/manager-kpi/assignment-forms");
    const assignmentSection = await selectMonth(page, "Phiếu giao KPI cơ sở", scenarioMonth);
    const assignment = await responseData<BranchSalesKpiAssignmentDto>(
      await page.request.get(`${apiPaths.assignment}?month=${scenarioMonth}`),
    );
    expect(assignment.status).toBe("PUBLISHED");
    expect(assignment.rows.map((row) => row.branch.code)).toEqual(["DEMO"]);
    const assignmentTable = assignmentSection.getByRole("table", {
      name: "Phiếu giao KPI cơ sở gồm KPI 100% và mức tiền tối thiểu của từng xếp loại",
    });
    await expect(assignmentTable.locator("tbody tr")).toHaveCount(1);
    await expect(assignmentTable).toContainText("DEMO");
    await expect(assignmentTable).not.toContainText("BRANCH-B");

    await page.goto("/manager-kpi/reports");
    const reportSection = await selectMonth(page, "Báo cáo KPI và xếp loại quản lý", scenarioMonth);
    const report = await responseData<BranchSalesKpiReportDto>(
      await page.request.get(`${apiPaths.reports}?month=${scenarioMonth}`),
    );
    expect(report.scope).toBe("BRANCH");
    expect(report.rows.map((row) => row.branch.code)).toEqual(["DEMO"]);
    expect(report).not.toHaveProperty("companyTargetAmount");
    expect(report.rows[0]).not.toHaveProperty("formulaTargetAmount");
    expect(report.rows[0]).not.toHaveProperty("sourceActualAmount");
    expect(report.rows[0]).not.toHaveProperty("actualOverrideAmount");
    const reportTable = reportSection.getByRole("table", {
      name: "Chi tiết KPI và xếp loại quản lý theo cơ sở",
    });
    await expect(reportTable.locator("tbody tr")).toHaveCount(1);
    await expect(reportTable.getByRole("columnheader", { name: "KPI công thức" })).toHaveCount(0);
    await expect(reportTable.getByRole("columnheader", { name: "Thực đạt nhập tay" })).toHaveCount(
      0,
    );

    const mutation = await page.request.post(`${apiPaths.policy}/drafts`, {
      data: {
        cloneFromVersionId: null,
        notes: null,
        reason: "TM không được phép tạo rule",
      },
    });
    expect(mutation.status()).toBe(403);
  });

  test("nhân viên không thấy nhóm KPI và bị chặn ở page lẫn API", async ({ page }) => {
    await signInWithUsername(
      page,
      "live_b01",
      process.env.SEED_EMPLOYEE_PASSWORD ?? process.env.SEED_GM_PASSWORD ?? "ChangeMe-12345!",
    );
    await page.goto("/dashboard");
    await expect(page.getByRole("button", { name: "KPI Quản lý" })).toHaveCount(0);

    for (const path of [
      "/manager-kpi/branch-settings",
      "/manager-kpi/assignment-forms",
      "/manager-kpi/reports",
    ]) {
      await page.goto(path);
      await expect(page).toHaveURL(/\/forbidden$/);
      await expect(
        page.getByRole("heading", { name: "Bạn không có quyền mở trang này" }),
      ).toBeVisible();
    }

    for (const path of [
      apiPaths.policy,
      `${apiPaths.assignment}?month=${scenarioMonth}`,
      `${apiPaths.reports}?month=${scenarioMonth}`,
    ]) {
      const response = await page.request.get(path);
      expect(response.status()).toBe(403);
    }
  });

  test("mobile mở nhóm, chọn phiếu, không tràn ngang và vẫn đóng drawer bằng Escape", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/dashboard");
    await page.getByRole("button", { name: "Mở menu" }).click();
    const drawer = page.getByRole("dialog", { name: "Menu di động" });
    await expect(drawer.getByRole("button", { name: "Đóng" })).toBeFocused();
    const kpiGroup = drawer.getByRole("button", { name: "KPI Quản lý", exact: true });
    await kpiGroup.click();
    await expect(kpiGroup).toHaveAttribute("aria-expanded", "true");
    await drawer.getByRole("link", { name: "Phiếu giao KPI cơ sở", exact: true }).click();
    await expect(page).toHaveURL(/\/manager-kpi\/assignment-forms$/);
    await expect(drawer).toBeHidden();

    await selectMonth(page, "Phiếu giao KPI cơ sở", scenarioMonth);
    await expect(
      page.getByRole("table", {
        name: "Phiếu giao KPI cơ sở gồm KPI 100% và mức tiền tối thiểu của từng xếp loại",
      }),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
      ),
    ).toBe(true);

    await page.getByRole("button", { name: "Mở menu" }).click();
    await expect(drawer).toBeVisible();
    expect(await drawer.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
      true,
    );
    await page.keyboard.press("Escape");
    await expect(drawer).toBeHidden();
  });

  test("màn hình KPI quản lý đào tạo cũ vẫn mở trực tiếp", async ({ page }) => {
    await page.goto("/manager-kpi");
    await expect(page).toHaveURL(/\/manager-kpi$/);
    await expect(
      page.getByRole("heading", { level: 1, name: "KPI quản lý đào tạo", exact: true }),
    ).toBeVisible();
    const response = await page.request.get(
      `/api/manager-kpi/evaluations?month=${currentBusinessMonth()}`,
    );
    expect(response.ok()).toBe(true);
  });
});
