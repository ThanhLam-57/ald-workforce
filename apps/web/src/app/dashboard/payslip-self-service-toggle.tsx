"use client";

import type { PayslipSelfServiceSettingDto } from "@ald/contracts";
import { useState } from "react";

export function PayslipSelfServiceToggle({
  initialSetting,
}: Readonly<{ initialSetting: PayslipSelfServiceSettingDto }>) {
  const [setting, setSetting] = useState(initialSetting);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/payroll/self-service", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ enabled: !setting.enabled, version: setting.version }),
      });
      const payload = (await response.json()) as {
        data?: PayslipSelfServiceSettingDto;
        error?: { message?: string };
      };
      if (!response.ok || !payload.data) {
        throw new Error(payload.error?.message ?? "Không thể cập nhật cài đặt.");
      }
      setSetting(payload.data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Không thể cập nhật cài đặt.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-6 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <h2 className="text-lg font-semibold">Nhân viên tự xem phiếu lương</h2>
        <p className="mt-1 text-sm text-slate-600">
          Khi bật, nhân viên Live xem được mọi phiếu lương đã gửi của chính mình.
        </p>
        {error ? (
          <p className="mt-1 text-sm text-rose-700" role="alert">
            {error}
          </p>
        ) : null}
      </div>
      <button
        aria-checked={setting.enabled}
        aria-label="Nhân viên tự xem phiếu lương"
        className={`min-h-11 rounded-lg border px-4 text-sm font-semibold disabled:opacity-50 ${
          setting.enabled
            ? "border-brand-300 bg-brand-50 text-brand-800"
            : "border-slate-300 bg-white text-slate-700"
        }`}
        disabled={saving}
        onClick={() => void toggle()}
        role="switch"
        type="button"
      >
        {saving ? "Đang lưu…" : setting.enabled ? "Đang bật" : "Đang tắt"}
      </button>
    </section>
  );
}
