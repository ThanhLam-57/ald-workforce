import type { AdminStaffDto } from "@ald/contracts";
import { expect, test, type Page } from "@playwright/test";

async function signInWithUsername(page: Page, username: string, password: string) {
  await page.context().clearCookies();
  const response = await page.request.post("/api/auth/sign-in/username", {
    data: { username, password },
  });
  expect(response.ok()).toBe(true);
}

/** Mở menu con hoặc menu tài khoản nếu liên kết đang được gập lại. */
async function openMenuLink(page: Page, name: string) {
  const link = page.getByRole("link", { name, exact: true });
  for (const button of [/^Báo cáo$/, /^Tài khoản /]) {
    if (await link.isVisible()) break;
    await page.getByRole("button", { name: button }).click();
  }
  await link.click();
}

test("GM mở từng khu vực từ menu và trình duyệt back/forward giữ đúng route", async ({ page }) => {
  test.slow();
  const destinations = [
    ["/attendance", "Chấm công", "Chấm công"],
    ["/branch-overview", "Tổng quan cơ sở", "Tổng quan cơ sở"],
    ["/company-report", "Báo cáo công ty", "Báo cáo công ty"],
    ["/rules", "Thưởng & phạt", "Thưởng, phạt & lương"],
    ["/payroll", "Bảng lương", "Bảng lương"],
    ["/data-governance", "Nhập, xuất & nhật ký", "Nhập, xuất dữ liệu và nhật ký"],
    ["/administration", "Quản trị nền tảng", "Quản trị nền tảng"],
    ["/settings/security", "Bảo mật tài khoản", "Bảo mật tài khoản"],
  ] as const;

  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Tổng quan công ty" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Điều hướng chính" })).toBeVisible();

  for (const [href, linkName, heading] of destinations) {
    await openMenuLink(page, linkName);
    await expect(page).toHaveURL(new RegExp(`${href.replaceAll("/", "\\/")}$`), {
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { name: heading, exact: true }).first()).toBeVisible();
  }

  await page.getByRole("link", { name: "Chấm công", exact: true }).click();
  await expect(page).toHaveURL(/\/attendance$/, { timeout: 15_000 });
  await openMenuLink(page, "Tổng quan cơ sở");
  await expect(page).toHaveURL(/\/branch-overview$/, { timeout: 15_000 });
  await page.goBack();
  await expect(page).toHaveURL(/\/attendance$/, { timeout: 15_000 });
  await page.goForward();
  await expect(page).toHaveURL(/\/branch-overview$/, { timeout: 15_000 });
});

test("GM mở nhóm KPI Quản lý và đi tới ba màn hình nghiệp vụ", async ({ page }) => {
  const destinations = [
    ["/manager-kpi/branch-settings", "Thiết lập KPI cơ sở"],
    ["/manager-kpi/assignment-forms", "Phiếu giao KPI cơ sở"],
    ["/manager-kpi/reports", "Báo cáo KPI và xếp loại quản lý"],
  ] as const;

  await page.goto("/dashboard");
  const navigation = page.getByRole("navigation", { name: "Điều hướng chính" });
  const groupButton = navigation.getByRole("button", { name: "KPI Quản lý", exact: true });

  await expect(groupButton).toHaveAttribute("aria-expanded", "false");
  await groupButton.click();
  await expect(groupButton).toHaveAttribute("aria-expanded", "true");

  for (const [href, label] of destinations) {
    if ((await groupButton.getAttribute("aria-expanded")) === "false") await groupButton.click();
    await navigation.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${href.replaceAll("/", "\\/")}$`), {
      timeout: 15_000,
    });
    await expect(page.getByRole("heading", { level: 1, name: label, exact: true })).toBeVisible();
    await expect(groupButton).toHaveAttribute("aria-expanded", "false");
    await expect(groupButton).toHaveAttribute("data-active-group", "true");
    await expect(navigation.locator('[aria-current="page"]')).toHaveCount(1);
  }
  await expect(
    page.getByRole("link", { name: "Báo cáo KPI và xếp loại quản lý", exact: true }),
  ).toBeHidden();

  // Mỗi lúc chỉ mở một menu; Escape đóng và trả focus về nút.
  await groupButton.click();
  await navigation.getByRole("button", { name: "Báo cáo", exact: true }).click();
  await expect(groupButton).toHaveAttribute("aria-expanded", "false");
  await groupButton.click();
  await page.keyboard.press("Escape");
  await expect(groupButton).toHaveAttribute("aria-expanded", "false");
  await expect(groupButton).toBeFocused();
  await groupButton.click();
  await page.locator("h1").click();
  await expect(groupButton).toHaveAttribute("aria-expanded", "false");
});

test("drawer mobile mở, giữ focus trong dialog và đóng bằng Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");

  await page.getByRole("button", { name: "Mở menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu di động" });
  await expect(drawer).toBeVisible();
  await expect(drawer.getByRole("button", { name: "Đóng" })).toBeFocused();
  const drawerHomeLink = drawer.locator('a[href="/dashboard"]').first();
  await drawerHomeLink.focus();
  await page.keyboard.press("Shift+Tab");
  await expect(drawer.getByRole("link", { name: "Bảo mật tài khoản", exact: true })).toBeFocused();
  const drawerBox = await drawer.boundingBox();
  expect(drawerBox).not.toBeNull();
  expect(drawerBox!.x).toBeGreaterThanOrEqual(0);
  expect(drawerBox!.width).toBeLessThanOrEqual(390);
  expect(await drawer.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
    true,
  );
  await page.keyboard.press("Escape");
  await expect(drawer).toBeHidden();
});

test("drawer mobile mở nhóm KPI và đóng sau khi chọn menu con", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/dashboard");

  await page.getByRole("button", { name: "Mở menu" }).click();
  const drawer = page.getByRole("dialog", { name: "Menu di động" });
  const groupButton = drawer.getByRole("button", { name: "KPI Quản lý", exact: true });
  await groupButton.click();
  await expect(groupButton).toHaveAttribute("aria-expanded", "true");
  expect(await drawer.evaluate((element) => element.scrollWidth <= element.clientWidth + 1)).toBe(
    true,
  );

  await drawer.getByRole("link", { name: "Phiếu giao KPI cơ sở", exact: true }).click();
  await expect(page).toHaveURL(/\/manager-kpi\/assignment-forms$/, { timeout: 15_000 });
  await expect(drawer).toBeHidden();
  await expect(
    page.getByRole("heading", { level: 1, name: "Phiếu giao KPI cơ sở", exact: true }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
});

test("dialog quản trị và biểu đồ không tràn khung mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/administration");
  await page.getByRole("button", { name: "Thêm cơ sở" }).click();

  const administrationDialog = page.getByRole("dialog", { name: "Thêm cơ sở" });
  await expect(administrationDialog).toBeVisible();
  const dialogBox = await administrationDialog.boundingBox();
  expect(dialogBox).not.toBeNull();
  expect(dialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(dialogBox!.width).toBeLessThanOrEqual(390);
  expect(
    await administrationDialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth + 1,
    ),
  ).toBe(true);
  await page.keyboard.press("Escape");
  await expect(administrationDialog).toBeHidden();

  await page.goto("/company-report");
  const charts = page.locator(".recharts-responsive-container");
  await expect(charts).toHaveCount(4);
  await expect
    .poll(async () =>
      charts.evaluateAll((containers) =>
        containers.every((container) => {
          const svg = container.querySelector("svg");
          return Boolean(
            svg &&
              svg.getBoundingClientRect().width > 0 &&
              svg.getBoundingClientRect().width <= container.clientWidth + 1,
          );
        }),
      ),
    )
    .toBe(true);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= document.documentElement.clientWidth + 1,
    ),
  ).toBe(true);
});

test("GM nhập và sửa ngày gia nhập, ngày chính thức trong hồ sơ nhân viên", async ({ page }) => {
  const staff: AdminStaffDto = {
    id: "11111111-1111-4111-8111-111111111111",
    staffCode: "UI-DATE-01",
    fullName: "Nhân viên kiểm thử ngày",
    streamingAlias: null,
    tiktokChannelId: null,
    email: null,
    phone: null,
    dateOfBirth: null,
    citizenIdNumber: null,
    bankAccountNumber: null,
    bankName: null,
    permanentAddress: null,
    temporaryAddress: null,
    facebookUrl: null,
    university: null,
    jobTitle: "Nhân viên Live",
    baseSalaryAmount: "7000000",
    joinedDate: "2026-07-01",
    officialDate: "2026-07-15",
    terminationDate: null,
    employmentCategory: "OFFICIAL",
    employmentStatus: "ACTIVE",
    archivedAt: null,
    currentAssignments: [],
    assignmentHistory: [],
    currentSchedule: null,
    scheduleHistory: [],
    identityDocumentStatus: { front: null, back: null },
    bankQrStatus: null,
    identityDocuments: [],
    bankQrDocument: null,
    user: null,
    level: null,
    version: 1,
    updatedAt: "2026-07-27T00:00:00.000Z",
  };
  let createdBody: Readonly<Record<string, unknown>> | null = null;
  let updatedBody: Readonly<Record<string, unknown>> | null = null;

  await page.route("**/api/administration/staff?*", async (route) => {
    await route.fulfill({
      json: {
        data: {
          items: [staff],
          page: 1,
          pageSize: 20,
          total: 1,
        },
      },
    });
  });
  await page.route("**/api/staff", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    createdBody = route.request().postDataJSON() as Readonly<Record<string, unknown>>;
    await route.fulfill({ json: { data: staff } });
  });
  await page.route("**/api/staff/11111111-1111-4111-8111-111111111111", async (route) => {
    updatedBody = route.request().postDataJSON() as Readonly<Record<string, unknown>>;
    await route.fulfill({
      json: {
        data: {
          ...staff,
          joinedDate: "2026-07-02",
          officialDate: "2026-07-20",
          version: 2,
        },
      },
    });
  });

  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/administration?tab=staff");
  await expect(page.getByText("UI-DATE-01", { exact: true })).toBeVisible();
  const staffTable = page.getByRole("table");
  await expect(staffTable.getByText("Gia nhập: 01/07/2026", { exact: true })).toBeVisible();
  await expect(staffTable.getByText("Chính thức: 15/07/2026", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Thêm nhân viên" }).click();
  const createDialog = page.getByRole("dialog", { name: "Thêm nhân viên" });
  await createDialog.getByLabel("Mã nhân viên").fill("UI-DATE-02");
  await createDialog.getByLabel("Họ và tên").fill("Nhân viên tạo mới");
  await createDialog.getByLabel("Vị trí công việc").fill("Nhân viên Live");
  await createDialog.getByLabel("Ngày gia nhập", { exact: true }).fill("2026-07-10");
  await createDialog.getByLabel("Ngày chính thức", { exact: true }).fill("2026-07-01");
  expect(
    await createDialog
      .getByLabel("Ngày chính thức", { exact: true })
      .evaluate((element) => (element as HTMLInputElement).validity.valid),
  ).toBe(false);
  await createDialog.getByLabel("Ngày chính thức", { exact: true }).fill("2026-07-15");
  await createDialog.getByRole("button", { name: "Lưu dữ liệu" }).click();
  await expect.poll(() => createdBody).not.toBeNull();
  expect(createdBody).toMatchObject({
    joinedDate: "2026-07-10",
    officialDate: "2026-07-15",
    employmentCategory: "PROBATION",
  });

  await page.getByRole("button", { name: "Sửa", exact: true }).click();
  const editDialog = page.getByRole("dialog", { name: "Sửa hồ sơ nhân viên" });
  await expect(editDialog.getByLabel("Ngày gia nhập", { exact: true })).toHaveValue("2026-07-01");
  await expect(editDialog.getByLabel("Ngày chính thức", { exact: true })).toHaveValue("2026-07-15");
  await editDialog.getByLabel("Ngày gia nhập", { exact: true }).fill("2026-07-02");
  await editDialog.getByLabel("Ngày chính thức", { exact: true }).fill("2026-07-20");
  await editDialog.getByRole("button", { name: "Xác nhận và lưu" }).click();
  await expect.poll(() => updatedBody).not.toBeNull();
  expect(updatedBody).toMatchObject({
    joinedDate: "2026-07-02",
    officialDate: "2026-07-20",
  });

  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Thêm nhân viên" }).click();
  const mobileDialog = page.getByRole("dialog", { name: "Thêm nhân viên" });
  await expect(mobileDialog.getByLabel("Ngày gia nhập", { exact: true })).toBeVisible();
  await expect(mobileDialog.getByLabel("Ngày chính thức", { exact: true })).toBeVisible();
  const mobileDialogBox = await mobileDialog.boundingBox();
  expect(mobileDialogBox).not.toBeNull();
  expect(mobileDialogBox!.x).toBeGreaterThanOrEqual(0);
  expect(mobileDialogBox!.width).toBeLessThanOrEqual(390);
  expect(
    await mobileDialog.evaluate((element) => element.scrollWidth <= element.clientWidth + 1),
  ).toBe(true);
});

test("manager chỉ thấy menu vận hành trong phạm vi và các trang quản trị bị chặn", async ({
  page,
}) => {
  await signInWithUsername(
    page,
    "manager_demo",
    process.env.SEED_MANAGER_PASSWORD ?? process.env.SEED_GM_PASSWORD ?? "ChangeMe-12345!",
  );
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "Tổng quan cơ sở" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Chấm công", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Báo cáo", exact: true }).click();
  await expect(page.getByRole("link", { name: "Tổng quan cơ sở", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Báo cáo công ty", exact: true })).toBeVisible();
  const kpiGroup = page.getByRole("button", { name: "KPI Quản lý", exact: true });
  await expect(kpiGroup).toBeVisible();
  await kpiGroup.click();
  for (const label of ["Phiếu giao KPI cơ sở", "Báo cáo KPI và xếp loại quản lý"]) {
    await expect(page.getByRole("link", { name: label, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Thiết lập KPI cơ sở" })).toHaveCount(0);

  for (const [path, label] of [
    ["/manager-kpi/assignment-forms", "Phiếu giao KPI cơ sở"],
    ["/manager-kpi/reports", "Báo cáo KPI và xếp loại quản lý"],
  ] as const) {
    if ((await kpiGroup.getAttribute("aria-expanded")) === "false") await kpiGroup.click();
    await page.getByRole("link", { name: label, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path.replaceAll("/", "\\/")}$`));
    await expect(page.getByRole("heading", { level: 1, name: label, exact: true })).toBeVisible();
  }
  await expect(page.getByRole("link", { name: "Thưởng & phạt", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Tài khoản / }).click();
  await expect(page.getByRole("link", { name: "Bảo mật tài khoản", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Bảng lương", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Nhập, xuất & nhật ký" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Quản trị nền tảng" })).toHaveCount(0);

  await page.goto("/branch-overview");
  await expect(page.getByLabel("Lý do chỉnh sửa tổng quan")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Tải Excel" })).toHaveCount(0);
  await expect(page.getByText("Chỉ xem", { exact: true })).toBeVisible();

  await page.goto("/rules");
  await expect(page.getByText("Chỉ xem", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /Lưu|Thêm|Xóa/i })).toHaveCount(0);

  for (const path of [
    "/manager-kpi/branch-settings",
    "/payroll",
    "/data-governance",
    "/administration",
    "/rules/configured",
  ]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/forbidden$/);
    await expect(
      page.getByRole("heading", { name: "Bạn không có quyền mở trang này" }),
    ).toBeVisible();
  }
});

test("employee chỉ thấy trang cá nhân và direct URL attendance bị chặn", async ({ page }) => {
  await signInWithUsername(
    page,
    "live_b01",
    process.env.SEED_EMPLOYEE_PASSWORD ?? process.env.SEED_GM_PASSWORD ?? "ChangeMe-12345!",
  );
  await page.goto("/dashboard");

  await expect(page.getByRole("heading", { name: "Tổng quan của tôi" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Phiếu lương của tôi", exact: true })).toBeVisible();
  await page.getByRole("button", { name: /^Tài khoản / }).click();
  await expect(page.getByRole("link", { name: "Bảo mật tài khoản", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Chấm công", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "KPI Quản lý" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Bảng lương", exact: true })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Quản trị nền tảng" })).toHaveCount(0);

  await page.goto("/attendance");
  await expect(page).toHaveURL(/\/forbidden$/);
  await expect(
    page.getByRole("heading", { name: "Bạn không có quyền mở trang này" }),
  ).toBeVisible();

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
});

test("đăng xuất từ shell quay về trang đăng nhập", async ({ page }) => {
  await signInWithUsername(page, "admin", process.env.SEED_GM_PASSWORD ?? "ChangeMe-12345!");
  await page.goto("/dashboard");
  await page.getByRole("button", { name: /^Tài khoản / }).click();
  await page.getByRole("button", { name: "Đăng xuất" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.getByRole("heading", { name: "Đăng nhập hệ thống" })).toBeVisible();
});
