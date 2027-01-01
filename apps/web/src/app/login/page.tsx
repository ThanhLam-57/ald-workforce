import { redirect } from "next/navigation";

import { BrandMark } from "@/app/brand-mark";
import { getOptionalActor } from "@/server/auth-context";
import { resolveConnectLogin } from "@/server/connect-login";

import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ connect?: string | string[] }>;
}) {
  const connect = resolveConnectLogin((await searchParams).connect);
  const actor = await getOptionalActor();
  if (actor) {
    redirect(connect?.destination ?? "/dashboard");
  }

  return (
    <main className="bg-slate-50 flex min-h-screen items-center justify-center px-6 py-12">
      <section className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-8">
          <p className="flex items-center gap-3 text-lg font-bold">
            <BrandMark size={44} />
            ALD Workforce
          </p>
          <h1 className="mt-6 text-2xl font-bold">Đăng nhập hệ thống</h1>
          <p className="mt-2 text-sm text-slate-600">
            Tài khoản do Tổng quản lý cấp. Hệ thống không hỗ trợ tự đăng ký.
          </p>
        </div>
        <LoginForm connect={connect?.scope} />
      </section>
    </main>
  );
}
