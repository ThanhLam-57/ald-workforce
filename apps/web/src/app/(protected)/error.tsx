"use client";

import { buttonClassName } from "@ald/ui";
import Link from "next/link";
import { useEffect } from "react";

export default function ProtectedError({
  error,
  reset,
}: Readonly<{ error: Error & { digest?: string }; reset: () => void }>) {
  useEffect(() => {
    console.error(
      JSON.stringify({
        event: "protected_page.error",
        digest: error.digest ?? null,
        message: error.message,
      }),
    );
  }, [error]);

  return (
    <section className="max-w-2xl py-6">
      <h1 className="text-[1.75rem] font-bold leading-10 tracking-tight">
        Trang này đang gặp sự cố
      </h1>
      <p className="mt-3 text-[0.9375rem] leading-6 text-slate-600">
        Dữ liệu chưa được thay đổi. Bạn có thể thử tải lại hoặc quay về trang tổng quan.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <button className={buttonClassName({ variant: "primary" })} onClick={reset} type="button">
          Thử tải lại
        </button>
        <Link className={buttonClassName({ variant: "secondary" })} href="/dashboard">
          Về trang tổng quan
        </Link>
      </div>
    </section>
  );
}
