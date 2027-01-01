import { buttonClassName } from "@ald/ui";
import Link from "next/link";

import { BackButton } from "./back-button";

export default function ForbiddenPage() {
  return (
    <section className="max-w-2xl py-6">
      <h1 className="text-[1.75rem] font-bold leading-10 tracking-tight">
        Bạn không có quyền mở trang này
      </h1>
      <p className="mt-3 text-[0.9375rem] leading-6 text-slate-600">
        Tài khoản của bạn chưa được giao phần này. Nếu cần dùng, hãy nhờ Tổng quản lý kiểm tra phân
        công.
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link className={buttonClassName({ variant: "primary" })} href="/dashboard">
          Về trang tổng quan
        </Link>
        <BackButton />
      </div>
    </section>
  );
}
