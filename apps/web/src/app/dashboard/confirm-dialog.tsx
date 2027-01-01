"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/** Hộp xác nhận dùng <dialog> gốc: trình duyệt tự giữ focus bên trong và đóng bằng Esc. */
export function ConfirmDialog({
  children,
  confirmLabel,
  onCancel,
  onConfirm,
  title,
}: Readonly<{
  children: ReactNode;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
  title: string;
}>) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      aria-labelledby={titleId}
      className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-xl backdrop:bg-slate-950/40"
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      ref={dialogRef}
    >
      <h3 className="text-lg font-semibold" id={titleId}>
        {title}
      </h3>
      <div className="mt-3 space-y-3 text-sm text-slate-700">{children}</div>
      <div className="mt-5 flex flex-wrap justify-end gap-2">
        <button
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm"
          onClick={onCancel}
          type="button"
        >
          Hủy
        </button>
        <button
          className="rounded-lg bg-brand-700 px-4 py-2 text-sm font-medium text-white"
          onClick={onConfirm}
          type="button"
        >
          {confirmLabel}
        </button>
      </div>
    </dialog>
  );
}
