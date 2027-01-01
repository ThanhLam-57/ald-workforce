import type { PayrollPeriodDto } from "@ald/contracts";
import { expect, test } from "@playwright/test";

const payrollMonth =
  process.env.SEED_PAYROLL_MONTH ??
  new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()).slice(0, 7);

test("Doanh số có dấu chấm hàng nghìn được hiểu đúng, số mơ hồ bị chặn tại ô", async ({ page }) => {
  await page.setViewportSize({ width: 1920, height: 1080 });
  await page.goto("/attendance");
  await page.getByLabel("Chọn tháng").fill(payrollMonth);
  const businessDate = `${payrollMonth}-20`;
  const revenue = page.getByLabel(`Doanh số (xu) ${businessDate}`);
  const saveButton = page.getByRole("button", { name: "Lưu thay đổi" });

  await revenue.fill("1.5");
  await expect(revenue).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByText("Chỉ nhập số nguyên, ví dụ 1.500.000")).toBeVisible();
  await saveButton.click();
  await expect(page.getByText("Có 1 ngày nhập chưa đúng", { exact: false })).toBeVisible();

  await revenue.fill("");
  await revenue.pressSequentially("1.500.000");
  await expect(revenue).not.toHaveAttribute("aria-invalid", "true");
  const saved = page.waitForResponse((response) => response.url().includes("/attendance/batch"));
  await saveButton.click();
  expect((await saved).status()).toBe(200);
  await expect(revenue).toHaveValue("1.500.000");
});

test("Ô vừa sửa được tô vàng, Tab rồi gõ thay số cũ và bỏ thay đổi trả về dữ liệu đã lưu", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/attendance");
  await page.getByLabel("Chọn tháng").fill(payrollMonth);
  const date = `${payrollMonth}-21`;
  const revenue = page.getByLabel(`Doanh số (xu) ${date}`);
  const before = await revenue.inputValue();
  await revenue.fill("2000000");
  await page.getByLabel(`Số công ${date}`).focus();
  await expect(revenue).toHaveValue("2.000.000");
  await page.keyboard.press("Tab");
  await expect(revenue).toBeFocused();
  await page.keyboard.type("350000");
  await page.keyboard.press("Tab");
  await expect(revenue).toHaveValue("350.000");
  await expect(revenue).toHaveAttribute("data-changed", "true");
  await expect(page.getByLabel(`Giờ vào ${date}`)).not.toHaveAttribute("data-changed", "true");

  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Bỏ thay đổi" }).click();
  await expect(revenue).toHaveValue(before);
  await expect(page.getByText("Đã lưu tất cả thay đổi.")).toBeVisible();

  const staff = page.getByLabel("Chọn nhân viên");
  const first = await staff.inputValue();
  await page.getByRole("button", { name: "Nhân viên sau" }).click();
  await expect(staff).not.toHaveValue(first);
  await page.getByRole("button", { name: "Nhân viên trước" }).click();
  await expect(staff).toHaveValue(first);
});

test("Import file đi qua server cùng origin", async ({ page }) => {
  await page.goto("/data-governance");
  await page.getByLabel("Loại dữ liệu", { exact: true }).selectOption("BRANCHES");
  await page.locator('input[type="file"]').setInputFiles({
    name: "branches.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(`code,name,isActive\r\nE2E${Date.now()},Cơ sở nhập file,true\r\n`),
  });
  const uploaded = page.waitForResponse(
    (response) => response.request().method() === "PUT" && response.url().endsWith("/upload"),
  );
  await page.getByRole("button", { name: "Tải lên và đọc file" }).click();
  const response = await uploaded;
  expect(new URL(response.url()).origin).toBe(new URL(page.url()).origin);
  expect(response.status()).toBe(200);
  await expect(page.getByText("Failed to fetch")).toHaveCount(0);
});

test("Gửi và sửa phiếu lương đều phải xác nhận; nhân viên không thấy doanh số bị ẩn", async ({
  browser,
  page,
  baseURL,
}) => {
  const password = process.env.SEED_EMPLOYEE_PASSWORD;
  if (!password) throw new Error("Cần SEED_EMPLOYEE_PASSWORD để chạy E2E.");
  const mutations: string[] = [];
  page.on("request", (request) => {
    const match = /\/periods\/[^/]+\/(send|revisions|worksheet)$/.exec(request.url());
    if (match?.[1]) mutations.push(match[1]);
  });

  await page.goto("/payroll");
  await page.getByLabel("Chọn tháng lương").fill(payrollMonth);
  const branch = page.getByLabel("Chọn cơ sở tính lương");
  const branchValue = await branch.locator("option", { hasText: "BRANCH-B" }).getAttribute("value");
  await branch.selectOption(branchValue);
  await expect(page.getByText("LIVEB01", { exact: true })).toBeVisible();

  const sendButton = page.getByRole("button", { name: "Gửi phiếu lương" }).first();
  await sendButton.click();
  const sendDialog = page.getByRole("dialog", { name: "Gửi phiếu lương?" });
  await expect(sendDialog).toContainText("toàn bộ 2 nhân viên");
  await expect(sendDialog).toContainText("Lương cơ bản đang là 0 ₫");
  await sendDialog.getByRole("button", { name: "Hủy" }).click();
  await expect(sendDialog).toBeHidden();
  expect(mutations).toEqual([]);

  await sendButton.click();
  await sendDialog.getByRole("button", { name: "Gửi phiếu lương" }).click();
  await expect(page.getByText("Đã gửi", { exact: true })).toBeVisible();

  const revisionDialog = page.getByRole("dialog", { name: "Sửa kỳ lương đã gửi?" });
  // Lưu phiếu của kỳ đã gửi cũng phải hỏi trước, không tự tạo bản sửa.
  await page.getByRole("button", { name: "Nhân viên Live B01" }).click();
  await page.getByLabel("Tạm ứng", { exact: true }).fill("10000");
  await page.getByRole("button", { name: "Lưu thay đổi" }).click();
  await expect(revisionDialog).toBeVisible();
  await revisionDialog.getByRole("button", { name: "Hủy" }).click();
  expect(mutations).toEqual(["send"]);
  page.once("dialog", (dialog) => void dialog.accept());
  await page.getByRole("button", { name: "Về danh sách" }).click();

  await page.getByRole("button", { name: "Đồng bộ từ chấm công" }).click();
  await page.keyboard.press("Escape");
  await expect(revisionDialog).toBeHidden();
  expect(mutations).toEqual(["send"]);
  await page.getByRole("button", { name: "Đồng bộ từ chấm công" }).click();
  await revisionDialog.getByRole("button", { name: "Tạo bản sửa" }).click();
  await expect(page.getByText("Bản sửa lần 1, chưa gửi")).toBeVisible();
  expect(mutations).toEqual(["send", "revisions"]);

  const setting = (await (await page.request.get("/api/payroll/self-service")).json()) as {
    data: { enabled: boolean; version: number };
  };
  const origin = new URL(baseURL!).origin;
  if (!setting.data.enabled) {
    const enabled = await page.request.patch("/api/payroll/self-service", {
      headers: { Origin: origin },
      data: { enabled: true, version: setting.data.version },
    });
    expect(enabled.ok()).toBe(true);
  }

  const employee = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const login = await employee.request.post("/api/auth/sign-in/username", {
    headers: { Origin: origin },
    data: { username: process.env.SEED_EMPLOYEE_USERNAME ?? "live_b01", password },
  });
  expect(login.ok()).toBe(true);
  const employeePage = await employee.newPage();
  await employeePage.goto("/my-payslips");
  await employeePage.getByLabel("Chọn tháng").fill(payrollMonth);
  await expect(employeePage.getByText("Cả tháng", { exact: true })).toBeVisible();
  await expect(employeePage.getByText("Doanh số (xu)")).toHaveCount(0);
  await expect(employeePage.getByText("Tổng xu tháng này")).toHaveCount(0);
  await expect(employeePage.getByText("0 xu", { exact: true })).toHaveCount(0);
  await employeePage.setViewportSize({ width: 390, height: 844 });
  const mobilePayslip = employeePage.getByTestId("payslip-mobile");
  await expect(mobilePayslip.getByText("Thực nhận", { exact: true })).toBeInViewport();
  await expect(mobilePayslip.getByText("Xem từng ngày")).toBeVisible();
  await expect(mobilePayslip.getByText("Doanh số")).toHaveCount(0);
  await expect(employeePage.getByText("Cả tháng", { exact: true })).toBeHidden();
  expect(
    await employeePage.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
  const periods = (await (
    await employee.request.get(`/api/payroll/periods?month=${payrollMonth}`)
  ).json()) as { data: readonly PayrollPeriodDto[] };
  expect(periods.data.map((period) => [period.status, period.revision])).toEqual([
    ["PUBLISHED", 1],
  ]);
  await employee.close();
});

test("Đăng nhập sai chỉ chặn đúng tài khoản, không chặn cả cơ sở dùng chung Wi-Fi", async ({
  playwright,
  baseURL,
}) => {
  const password = process.env.SEED_MANAGER_PASSWORD;
  if (!password) throw new Error("Cần SEED_MANAGER_PASSWORD để chạy E2E.");
  const context = await playwright.request.newContext({
    baseURL: baseURL!,
    extraHTTPHeaders: {
      Origin: new URL(baseURL!).origin,
      "X-Forwarded-For": `198.51.100.${1 + Math.floor(Math.random() * 250)}`,
    },
    storageState: { cookies: [], origins: [] },
  });
  const signIn = (username: string, value: string) =>
    context.post("/api/auth/sign-in/username", { data: { username, password: value } });
  const victim = `khong_co_${Date.now()}`;
  for (let attempt = 0; attempt < 10; attempt += 1) {
    expect((await signIn(victim, "sai-mat-khau-e2e")).status()).toBe(401);
  }
  expect((await signIn(victim, "sai-mat-khau-e2e")).status()).toBe(429);
  // Nhiều hơn giới hạn 10 lần: đăng nhập đúng không bị cộng dồn.
  for (let attempt = 0; attempt < 12; attempt += 1) {
    expect((await signIn("manager_demo", password)).status()).toBe(200);
  }
  await context.dispose();
});
