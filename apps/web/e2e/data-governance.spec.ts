import { expect, test } from "@playwright/test";

test("GM thấy phần nhập, xuất, nhật ký và API mẫu nhập đúng phạm vi", async ({ page, request }) => {
  await page.goto("/data-governance");
  await expect(page.getByRole("heading", { name: "Nhập, xuất dữ liệu và nhật ký" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nhập dữ liệu từ file" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Xuất dữ liệu ra file" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Nhật ký thay đổi" })).toBeVisible();
  await expect(page.getByLabel("Người thực hiện").locator("option")).not.toHaveCount(1);

  const templatesResponse = await request.get("/api/imports/templates");
  expect(templatesResponse.ok()).toBe(true);
  const templates = (await templatesResponse.json()) as {
    data: readonly { template: string }[];
  };
  expect(templates.data).toHaveLength(8);
  expect(templates.data.map((item) => item.template)).toContain("HISTORICAL_PAYROLL");

  const auditResponse = await request.get("/api/audit?limit=5");
  expect(auditResponse.ok()).toBe(true);
  expect(auditResponse.headers()["cache-control"]).toContain("no-store");

  const oversized = await request.post("/api/imports/presign", {
    data: {
      template: "BRANCHES",
      idempotencyKey: "e2e-oversized-file",
      originalFileName: "oversized.xlsx",
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      sizeBytes: 20 * 1_024 * 1_024 + 1,
      checksumSha256: `${"A".repeat(43)}=`,
    },
  });
  expect(oversized.status()).toBe(400);
});
