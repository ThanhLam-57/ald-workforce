/** Tháng nghiệp vụ hiện tại (YYYY-MM) theo giờ Việt Nam, không phụ thuộc múi giờ của trình duyệt. */
export function currentBusinessMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Ho_Chi_Minh",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(now);
  const values = new Map(parts.map((part) => [part.type, part.value]));
  return `${values.get("year")}-${values.get("month")}`;
}
