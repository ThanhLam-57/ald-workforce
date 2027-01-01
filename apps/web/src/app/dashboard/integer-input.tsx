"use client";

import { useState, type ComponentPropsWithoutRef } from "react";
import { flushSync } from "react-dom";

import { groupThousands, isIntegerInputValue, normalizeIntegerInput } from "./integer-input-value";

type IntegerInputProps = Omit<
  ComponentPropsWithoutRef<"input">,
  "max" | "min" | "onChange" | "step" | "type" | "value"
> &
  Readonly<{
    onValueChange: (value: string) => void;
    signed?: boolean;
    value: string;
  }>;

/** Ô tiền/xu/số nguyên: hiểu dấu phân cách hàng nghìn và báo lỗi ngay dưới ô. */
export function IntegerInput({
  onBlur,
  onFocus,
  onValueChange,
  signed = false,
  value,
  ...inputProps
}: IntegerInputProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? groupThousands(value);
  const normalized = normalizeIntegerInput(shown);
  const invalid = normalized !== "" && !isIntegerInputValue(normalized, signed);

  return (
    <>
      <input
        {...inputProps}
        aria-invalid={invalid ? "true" : inputProps["aria-invalid"]}
        inputMode={signed ? "text" : "numeric"}
        onBlur={(event) => {
          if (!invalid) setDraft(null);
          onBlur?.(event);
        }}
        onChange={(event) => {
          setDraft(event.target.value);
          onValueChange(normalizeIntegerInput(event.target.value));
        }}
        onFocus={(event) => {
          // Khi sửa thì bỏ dấu chấm để xóa hoặc chèn một chữ số không thành số mơ hồ.
          // Đổi chữ làm mất vùng đang chọn nên chọn lại cả ô: bấm Tab rồi gõ là thay số cũ.
          const input = event.currentTarget;
          flushSync(() => setDraft((current) => current ?? value));
          input.select();
          onFocus?.(event);
        }}
        type="text"
        value={shown}
      />
      {invalid ? (
        <span className="mt-1 block text-xs font-normal text-rose-700" role="alert">
          Chỉ nhập số nguyên, ví dụ 1.500.000
        </span>
      ) : null}
    </>
  );
}
