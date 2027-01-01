"use client";

import { buttonClassName } from "@ald/ui";
import { useRouter } from "next/navigation";

export function BackButton() {
  const router = useRouter();

  return (
    <button
      className={buttonClassName({ variant: "secondary" })}
      onClick={() => router.back()}
      type="button"
    >
      Quay lại trang trước
    </button>
  );
}
