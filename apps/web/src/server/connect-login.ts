const rankingPaths = {
  facility: "/bang-xep-hang/co-so",
  company: "/bang-xep-hang/toan-ald",
} as const;

export type ConnectLoginScope = keyof typeof rankingPaths;

export function resolveConnectLogin(
  scope: string | string[] | undefined,
  publicUrl = process.env.ALD_CONNECT_PUBLIC_URL,
): { scope: ConnectLoginScope; destination: string } | null {
  if ((scope !== "facility" && scope !== "company") || !publicUrl) {
    return null;
  }

  const url = URL.parse(publicUrl);
  if (!url || url.username || url.password || url.search || url.hash) {
    return null;
  }

  const loopback = ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    return null;
  }

  url.pathname = url.pathname.replace(/\/+$/, "") + rankingPaths[scope];
  return { scope, destination: url.href };
}
