/**
 * Chuẩn hóa số nguyên người dùng gõ hoặc dán: chấp nhận dấu phân cách hàng nghìn đúng vị trí
 * ("1.500.000", "1,500,000", "1 500 000"). Chuỗi mơ hồ như "1.5" được giữ nguyên để báo lỗi,
 * không tự đoán giá trị tiền.
 */
export function normalizeIntegerInput(rawValue: string): string {
  const value = rawValue.trim();
  return /^-?\d{1,3}([.,\s])\d{3}(?:\1\d{3})*$/.test(value) ? value.replace(/[.,\s]/g, "") : value;
}

export function isIntegerInputValue(value: string, signed = false): boolean {
  return (signed ? /^-?\d+$/ : /^\d+$/).test(value);
}

/** Thêm dấu chấm hàng nghìn để dễ đọc; giá trị không phải số nguyên được giữ nguyên. */
export function groupThousands(value: string): string {
  return /^-?\d+$/.test(value) ? value.replace(/\B(?=(\d{3})+$)/g, ".") : value;
}
