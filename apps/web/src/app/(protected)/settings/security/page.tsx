import { ChangePasswordForm } from "@/app/change-password/password-form";
import { TwoFactorSettings } from "@/app/dashboard/two-factor-settings";

import { PageHeader } from "../../page-header";
import { requirePageActor } from "../../page-access";

export default async function SecuritySettingsPage() {
  const actor = await requirePageActor(["GENERAL_MANAGER", "TRAINING_MANAGER", "LIVE_EMPLOYEE"]);

  return (
    <>
      <PageHeader title="Bảo mật tài khoản" />
      <div className="mt-5 grid items-start gap-x-12 gap-y-10 lg:grid-cols-2">
        <section className="max-w-xl">
          <h2 className="border-b-2 border-brand-700 pb-2 text-lg font-semibold">Đổi mật khẩu</h2>
          <p className="mt-3 text-sm text-slate-600">
            Mật khẩu mới dài ít nhất 12 ký tự và khác mật khẩu đang dùng.
          </p>
          <ChangePasswordForm />
        </section>
        {actor.role === "GENERAL_MANAGER" ? (
          <TwoFactorSettings enabled={Boolean(actor.twoFactorEnabled)} />
        ) : (
          <section className="max-w-xl">
            <h2 className="border-b-2 border-brand-700 pb-2 text-lg font-semibold">
              Xác thực hai lớp
            </h2>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Hiện chỉ tài khoản Tổng quản lý dùng được tính năng này. Hãy đặt mật khẩu mạnh và
              không dùng chung tài khoản.
            </p>
          </section>
        )}
      </div>
    </>
  );
}
