import { resolveConnectLogin } from "@/server/connect-login";

import { BrandMark } from "@/app/brand-mark";
import { TwoFactorForm } from "./two-factor-form";

export default async function TwoFactorPage({
  searchParams,
}: {
  searchParams: Promise<{ connect?: string | string[] }>;
}) {
  const connect = resolveConnectLogin((await searchParams).connect);

  return (
    <main className="bg-slate-50 flex min-h-screen items-center justify-center px-6 py-12">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <p className="flex items-center gap-3 text-lg font-bold">
          <BrandMark size={44} />
          ALD Workforce
        </p>
        <h1 className="mt-6 text-2xl font-bold">Xác thực hai lớp</h1>
        <p className="mt-2 text-sm text-slate-600">
          Nhập mã từ ứng dụng xác thực hoặc dùng một mã dự phòng.
        </p>
        <TwoFactorForm connect={connect?.scope} />
      </section>
    </main>
  );
}
