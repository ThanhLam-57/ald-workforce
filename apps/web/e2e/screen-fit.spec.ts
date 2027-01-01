import { expect, test } from "@playwright/test";

test("Bảng chấm công trên laptop 1366×768 thấy nhiều ngày và nút lưu cùng lúc", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto("/attendance");
  const scroller = page.getByTestId("attendance-grid-scroll");
  await expect(page.getByTestId("sticky-business-date").first()).toBeVisible();
  const visibleDays = await scroller.evaluate((element) => {
    const head = element.querySelector("thead")!.getBoundingClientRect().bottom;
    const bottom = Math.min(element.getBoundingClientRect().bottom, window.innerHeight);
    return [...element.querySelectorAll("tbody tr")].filter((row) => {
      const box = row.getBoundingClientRect();
      return box.top >= head - 1 && box.bottom <= bottom;
    }).length;
  });
  expect(visibleDays).toBeGreaterThanOrEqual(9);
  await expect(page.getByRole("button", { name: "Lưu thay đổi" })).toBeInViewport();
  await expect(page.getByRole("button", { name: "In phiếu" })).toBeInViewport();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBe(0);
});

test("Form thêm nhân viên đánh dấu ô bắt buộc và nhảy tới ô sai đầu tiên", async ({ page }) => {
  await page.goto("/staff");
  await page.getByRole("button", { name: "Thêm nhân viên" }).click();
  const fullName = page.locator('input[name="fullName"]');
  const machineCode = page.locator('input[name="attendanceMachineCode"]');
  await expect(fullName).toHaveAttribute("required", "");
  await expect(machineCode).toHaveAttribute("required", "");
  let requests = 0;
  page.on("request", (request) => {
    if (request.method() === "POST" && request.url().includes("/api/staff/onboard")) requests += 1;
  });
  const save = page.getByRole("button", { name: "Lưu nhân viên" });
  await expect(save).toBeEnabled();
  await save.click();
  await expect(page.getByText("Chưa lưu: còn 2 ô cần nhập hoặc sửa.")).toBeVisible();
  await expect(fullName).toBeFocused();
  await expect(fullName).toBeInViewport();
  expect(requests).toBe(0);

  await fullName.fill("Nhân viên kiểm tra form");
  await machineCode.fill(`F${Date.now().toString(36)}`);
  await page.locator('input[name="citizenIdNumber"]').fill("123");
  await save.click();
  await expect(page.getByText("Số CCCD/CMND phải gồm 9 hoặc 12 chữ số.")).toBeVisible();
  await expect(page.locator('input[name="citizenIdNumber"]')).toBeFocused();

  await page.locator('input[name="citizenIdNumber"]').fill("");
  await page.locator('input[name="baseSalaryAmount"]').fill("5.000.000");
  const created = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && response.url().endsWith("/api/staff/onboard"),
  );
  await save.click();
  const response = await created;
  expect(response.status()).toBe(201);
  expect(response.request().postDataJSON()).toMatchObject({ baseSalaryAmount: "5000000" });
  await expect(page.getByText(/Đã thêm nhân viên/)).toBeVisible();
});
