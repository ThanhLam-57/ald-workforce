"use client";

import { useRouter } from "next/navigation";

import { authClient } from "@/lib/auth-client";

export function SignOutButton() {
  const router = useRouter();

  return (
    <button
      className="min-h-11 whitespace-nowrap rounded-lg px-3 text-left text-sm font-semibold text-brand-700 hover:bg-brand-50"
      onClick={async () => {
        await authClient.signOut();
        router.replace("/login");
        router.refresh();
      }}
      type="button"
    >
      Đăng xuất
    </button>
  );
}
