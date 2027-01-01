import type { StaffProfileFieldErrors } from "./staff-profile-fields";

/** Kiểm tra ô bắt buộc ngay trên form; server vẫn kiểm tra lại toàn bộ khi lưu. */
export function staffOnboardingFieldErrors(
  form: Readonly<{
    attendanceMachineCode: string;
    baseSalaryAmount: string;
    employmentCategory: string;
    fullName: string;
    jobTitle: string;
    joinedDate: string;
    officialDate: string;
    requiredLive: string;
    scheduledEnd: string;
    scheduledStart: string;
    scheduleName: string;
  }>,
  canEditSalary: boolean,
): StaffProfileFieldErrors {
  const errors: Record<string, readonly string[]> = {};
  const requireValue = (field: keyof typeof form, message: string) => {
    if (!form[field].trim()) errors[field] = [message];
  };
  requireValue("fullName", "Hãy nhập họ và tên.");
  requireValue("attendanceMachineCode", "Hãy nhập mã máy chấm công.");
  requireValue("jobTitle", "Hãy nhập vị trí công việc.");
  requireValue("joinedDate", "Hãy chọn ngày gia nhập.");
  requireValue("scheduleName", "Hãy nhập tên ca.");
  requireValue("scheduledStart", "Hãy chọn giờ vào.");
  requireValue("scheduledEnd", "Hãy chọn giờ ra.");
  requireValue("requiredLive", "Hãy nhập thời lượng Live.");
  if (canEditSalary) {
    requireValue("baseSalaryAmount", "Hãy nhập lương cơ bản; nhập 0 nếu chưa chốt.");
  }
  if (form.requiredLive === "00:00") errors.requiredLive = ["Thời lượng Live phải lớn hơn 0."];
  if (form.employmentCategory === "OFFICIAL" && !form.officialDate) {
    errors.officialDate = ["Nhân viên chính thức cần có ngày chính thức."];
  } else if (form.officialDate && form.joinedDate && form.officialDate < form.joinedDate) {
    errors.officialDate = ["Ngày chính thức phải bằng hoặc sau ngày gia nhập."];
  }
  return errors;
}

/** Cuộn tới và focus ô lỗi đầu tiên theo thứ tự trên màn hình. */
export function focusFirstInvalidField(container: HTMLElement | null): void {
  const field = container?.querySelector<HTMLElement>('[aria-invalid="true"]');
  if (!field) return;
  field.scrollIntoView({ block: "center" });
  field.focus({ preventScroll: true });
}
