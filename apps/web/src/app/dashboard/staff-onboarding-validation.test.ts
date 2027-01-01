import { describe, expect, it } from "vitest";

import { staffOnboardingFieldErrors } from "./staff-onboarding-validation";

const valid = {
  attendanceMachineCode: "00033",
  baseSalaryAmount: "0",
  employmentCategory: "PROBATION",
  fullName: "Nguyễn Văn A",
  jobTitle: "Nhân viên Live",
  joinedDate: "2027-01-01",
  officialDate: "",
  requiredLive: "06:00",
  scheduledEnd: "15:00",
  scheduledStart: "09:00",
  scheduleName: "Ca Live",
};

describe("staffOnboardingFieldErrors", () => {
  it.each([
    ["hợp lệ", {}, []],
    ["họ tên chỉ có khoảng trắng", { fullName: "  " }, ["fullName"]],
    ["thiếu mã máy", { attendanceMachineCode: "" }, ["attendanceMachineCode"]],
    ["thiếu lương", { baseSalaryAmount: "" }, ["baseSalaryAmount"]],
    ["Live bằng 0", { requiredLive: "00:00" }, ["requiredLive"]],
    ["chính thức thiếu ngày", { employmentCategory: "OFFICIAL" }, ["officialDate"]],
    ["ngày chính thức trước gia nhập", { officialDate: "2026-12-31" }, ["officialDate"]],
    ["ngày chính thức trùng gia nhập", { officialDate: "2027-01-01" }, []],
  ])("%s", (_name, change, fields) => {
    expect(Object.keys(staffOnboardingFieldErrors({ ...valid, ...change }, true))).toEqual(fields);
  });

  it("không đòi lương khi người dùng không có quyền sửa lương", () => {
    expect(staffOnboardingFieldErrors({ ...valid, baseSalaryAmount: "" }, false)).toEqual({});
  });
});
