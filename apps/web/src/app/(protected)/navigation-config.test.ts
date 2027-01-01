import { describe, expect, it } from "vitest";

import {
  filterNavigationForRole,
  findActiveNavigationItem,
  findHiddenNavigationItem,
  flattenNavigation,
  navigationForRole,
  roleCanOpenPath,
  type NavigationDefinition,
  type NavigationEntry,
} from "./navigation-config";

function hrefsForRole(role: "GENERAL_MANAGER" | "TRAINING_MANAGER" | "LIVE_EMPLOYEE") {
  return flattenNavigation(navigationForRole(role)).map((item) => item.href);
}

describe("navigation theo vai trò", () => {
  it("GM thấy nhóm KPI quản lý với ba mục đúng thứ tự", () => {
    const group = navigationForRole("GENERAL_MANAGER").find(
      (entry) => entry.type === "group" && entry.id === "manager-kpi",
    );

    expect(group).toMatchObject({
      type: "group",
      id: "manager-kpi",
      label: "KPI Quản lý",
      section: "Vận hành",
    });
    expect(group?.type === "group" ? group.children.map((item) => item.href) : []).toEqual([
      "/manager-kpi/branch-settings",
      "/manager-kpi/assignment-forms",
      "/manager-kpi/reports",
    ]);
    expect(group?.type === "group" ? group.children.map((item) => item.label) : []).toEqual([
      "Thiết lập KPI cơ sở",
      "Phiếu giao KPI cơ sở",
      "Báo cáo KPI và xếp loại quản lý",
    ]);
  });

  it("TM chỉ thấy phiếu giao và báo cáo KPI", () => {
    const group = navigationForRole("TRAINING_MANAGER").find(
      (entry) => entry.type === "group" && entry.id === "manager-kpi",
    );

    expect(group?.type === "group" ? group.children.map((item) => item.href) : []).toEqual([
      "/manager-kpi/assignment-forms",
      "/manager-kpi/reports",
    ]);
  });

  it("manager chỉ thấy các trang vận hành read-only được cấp", () => {
    const hrefs = hrefsForRole("TRAINING_MANAGER");

    expect(hrefs).toContain("/attendance");
    expect(hrefs).toContain("/staff");
    expect(hrefs).toContain("/branch-overview");
    expect(hrefs).toContain("/company-report");
    expect(hrefs).not.toContain("/manager-kpi/branch-settings");
    expect(hrefs).toContain("/manager-kpi/assignment-forms");
    expect(hrefs).toContain("/manager-kpi/reports");
    expect(hrefs).toContain("/rules");
    expect(hrefs).not.toContain("/manager-kpi");
    expect(hrefs).not.toContain("/payroll");
    expect(hrefs).not.toContain("/administration");
    expect(hrefs).not.toContain("/data-governance");
  });

  it("employee không thấy nhóm KPI và chỉ có tổng quan, payslip, bảo mật", () => {
    const entries = navigationForRole("LIVE_EMPLOYEE");

    expect(entries.some((entry) => entry.type === "group" && entry.id === "manager-kpi")).toBe(
      false,
    );
    expect(flattenNavigation(entries).map((item) => item.href)).toEqual([
      "/dashboard",
      "/my-payslips",
      "/settings/security",
    ]);
  });

  it("loại group nếu role hợp lệ với group nhưng không còn child hợp lệ", () => {
    const definitions = [
      {
        type: "group",
        id: "empty-for-employee",
        label: "Nhóm trống",
        shortLabel: "NT",
        description: "Không còn mục con sau khi lọc",
        section: "Vận hành",
        roles: ["LIVE_EMPLOYEE"],
        children: [
          {
            type: "link",
            href: "/manager-only",
            label: "Chỉ quản lý",
            shortLabel: "QL",
            description: "Chỉ dành cho quản lý",
            section: "Vận hành",
            roles: ["GENERAL_MANAGER"],
          },
        ],
      },
    ] as const satisfies readonly NavigationDefinition[];

    expect(filterNavigationForRole(definitions, "LIVE_EMPLOYEE")).toEqual([]);
  });

  it("chỉ GM mở được direct path thiết lập KPI", () => {
    expect(roleCanOpenPath("GENERAL_MANAGER", "/manager-kpi/branch-settings")).toBe(true);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/manager-kpi/branch-settings")).toBe(false);
    expect(roleCanOpenPath("LIVE_EMPLOYEE", "/manager-kpi/branch-settings")).toBe(false);
  });

  it.each(["/manager-kpi/assignment-forms", "/manager-kpi/reports"])(
    "kiểm tra role cho direct path %s",
    (pathname) => {
      expect(roleCanOpenPath("GENERAL_MANAGER", pathname)).toBe(true);
      expect(roleCanOpenPath("TRAINING_MANAGER", pathname)).toBe(true);
      expect(roleCanOpenPath("LIVE_EMPLOYEE", pathname)).toBe(false);
    },
  );

  it("giữ quyền exact route cũ mà không biến group thành wildcard", () => {
    expect(roleCanOpenPath("GENERAL_MANAGER", "/manager-kpi")).toBe(true);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/manager-kpi")).toBe(true);
    expect(roleCanOpenPath("LIVE_EMPLOYEE", "/manager-kpi")).toBe(false);
    expect(roleCanOpenPath("GENERAL_MANAGER", "/manager-kpi/not-declared")).toBe(false);
    expect(findHiddenNavigationItem("/manager-kpi")).toMatchObject({
      label: "KPI quản lý đào tạo",
      description: "Đánh giá KPI quản lý đào tạo hiện hữu",
    });
    expect(findHiddenNavigationItem("/manager-kpi/not-declared")).toBeUndefined();
  });

  it("chọn leaf route khớp cụ thể nhất làm active item", () => {
    const entries = [
      {
        type: "link",
        href: "/reports",
        label: "Báo cáo",
        shortLabel: "BC",
        description: "Báo cáo chung",
        section: "Vận hành",
      },
      {
        type: "group",
        id: "detailed-reports",
        label: "Báo cáo chi tiết",
        shortLabel: "CT",
        description: "Nhóm báo cáo chi tiết",
        section: "Vận hành",
        children: [
          {
            type: "link",
            href: "/reports/detail",
            label: "Chi tiết",
            shortLabel: "CT",
            description: "Báo cáo chi tiết",
            section: "Vận hành",
          },
        ],
      },
    ] as const satisfies readonly NavigationEntry[];

    expect(findActiveNavigationItem(entries, "/reports/detail/history")?.href).toBe(
      "/reports/detail",
    );
  });

  it("giữ giới hạn direct child path hiện hữu", () => {
    expect(roleCanOpenPath("GENERAL_MANAGER", "/rules/configured/history")).toBe(true);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/payroll")).toBe(false);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/payroll", true)).toBe(false);
    expect(hrefsForRole("TRAINING_MANAGER")).not.toContain("/payroll");
    expect(roleCanOpenPath("TRAINING_MANAGER", "/company-report")).toBe(true);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/staff")).toBe(true);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/rules")).toBe(true);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/rules/configured")).toBe(false);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/rules/penalties")).toBe(false);
    expect(roleCanOpenPath("TRAINING_MANAGER", "/data-governance")).toBe(false);
    expect(roleCanOpenPath("LIVE_EMPLOYEE", "/attendance")).toBe(false);
  });
});
