"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";

import {
  findActiveNavigationItem,
  splitNavigation,
  type NavigationEntry,
  type NavigationLink,
} from "@/app/(protected)/navigation-config";
import { BrandMark } from "@/app/brand-mark";
import { SignOutButton } from "@/app/dashboard/sign-out-button";

type ProtectedShellProps = Readonly<{
  children: ReactNode;
  identity: Readonly<{
    name: string;
    roleLabel: string;
    scopeLabel: string;
  }>;
  navigation: readonly NavigationEntry[];
}>;

const ACCOUNT_MENU = "account";

function Chevron({ open }: Readonly<{ open: boolean }>) {
  return (
    <svg
      aria-hidden
      className={`size-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
      fill="none"
      viewBox="0 0 20 20"
    >
      <path
        d="m5 7.5 5 5 5-5"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="1.75"
      />
    </svg>
  );
}

function MenuLink({
  active,
  item,
  onNavigate,
}: Readonly<{ active: boolean; item: NavigationLink; onNavigate: () => void }>) {
  return (
    <Link
      aria-current={active ? "page" : undefined}
      className={`flex min-h-11 items-center rounded-lg px-3 py-2 text-sm leading-5 ${
        active ? "bg-brand-50 font-semibold text-brand-700" : "text-slate-900 hover:bg-slate-100"
      }`}
      href={item.href}
      onClick={onNavigate}
      prefetch={false}
      title={item.description}
    >
      {item.label}
    </Link>
  );
}

/** Thanh ngang trên máy tính: mỗi lúc chỉ mở một menu con. */
function DesktopNavigation({
  activeHref,
  identity,
  navigation,
}: Readonly<{
  activeHref: string | undefined;
  identity: ProtectedShellProps["identity"];
  navigation: readonly NavigationEntry[];
}>) {
  const { primary, account } = splitNavigation(navigation);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const close = () => setOpenMenu(null);
  const toggle = (id: string) => setOpenMenu((current) => (current === id ? null : id));

  useEffect(() => {
    if (!openMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      const menu = containerRef.current?.querySelector(`[data-menu="${openMenu}"]`);
      if (event.target instanceof Node && !menu?.contains(event.target)) setOpenMenu(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      containerRef.current
        ?.querySelector<HTMLButtonElement>(`[data-menu="${openMenu}"] > button`)
        ?.focus();
      setOpenMenu(null);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [openMenu]);

  const tabClassName = (active: boolean) =>
    `flex h-15 items-center gap-1.5 whitespace-nowrap px-3.5 text-[0.9375rem] ${
      active
        ? "font-semibold text-brand-700 shadow-[inset_0_-3px_0_var(--color-brand-400)]"
        : "text-slate-900 hover:text-brand-700"
    }`;

  return (
    <div className="hidden min-w-0 flex-1 items-center justify-between xl:flex" ref={containerRef}>
      <nav aria-label="Điều hướng chính">
        <ul className="flex">
          {primary.map((item) => {
            if (item.type === "link") {
              const active = item.href === activeHref;
              return (
                <li key={item.href}>
                  <Link
                    aria-current={active ? "page" : undefined}
                    className={tabClassName(active)}
                    href={item.href}
                    onClick={close}
                    prefetch={false}
                    title={item.description}
                  >
                    {item.label}
                  </Link>
                </li>
              );
            }
            const active = item.children.some((child) => child.href === activeHref);
            const open = openMenu === item.id;
            const listId = `desktop-navigation-${item.id}`;
            return (
              <li className="relative" data-menu={item.id} key={item.id}>
                <button
                  aria-controls={listId}
                  aria-expanded={open}
                  className={tabClassName(active)}
                  data-active-group={active ? "true" : undefined}
                  onClick={() => toggle(item.id)}
                  type="button"
                >
                  {item.label}
                  <Chevron open={open} />
                </button>
                <ul
                  className="absolute left-0 top-full z-50 w-72 rounded-b-lg border border-t-0 border-slate-200 bg-white p-2 shadow-lg"
                  hidden={!open}
                  id={listId}
                >
                  {item.children.map((child) => (
                    <li key={child.href}>
                      <MenuLink
                        active={child.href === activeHref}
                        item={child}
                        onNavigate={close}
                      />
                    </li>
                  ))}
                </ul>
              </li>
            );
          })}
        </ul>
      </nav>

      <div className="relative" data-menu={ACCOUNT_MENU}>
        <button
          aria-controls="account-menu"
          aria-expanded={openMenu === ACCOUNT_MENU}
          aria-label={`Tài khoản ${identity.name}`}
          className={tabClassName(account.some((item) => item.href === activeHref))}
          onClick={() => toggle(ACCOUNT_MENU)}
          type="button"
        >
          <span className="max-w-40 truncate">{identity.name}</span>
          <Chevron open={openMenu === ACCOUNT_MENU} />
        </button>
        <div
          className="absolute right-0 top-full z-50 w-72 rounded-b-lg border border-t-0 border-slate-200 bg-white p-2 shadow-lg"
          hidden={openMenu !== ACCOUNT_MENU}
          id="account-menu"
        >
          <p className="break-words px-3 py-2 text-sm text-slate-500">
            <span className="block font-semibold text-slate-900">{identity.roleLabel}</span>
            {identity.scopeLabel}
          </p>
          <nav aria-label="Tài khoản và hệ thống">
            <ul>
              {account.map((item) => (
                <li key={item.href}>
                  <MenuLink active={item.href === activeHref} item={item} onNavigate={close} />
                </li>
              ))}
            </ul>
          </nav>
          <div className="mt-2 grid border-t border-slate-200 pt-2">
            <SignOutButton />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Danh sách dọc trong ngăn kéo của điện thoại và máy tính bảng. */
function DrawerNavigation({
  activeHref,
  navigation,
  onNavigate,
}: Readonly<{
  activeHref: string | undefined;
  navigation: readonly NavigationEntry[];
  onNavigate: () => void;
}>) {
  const [expandedById, setExpandedById] = useState<Readonly<Record<string, boolean>>>({});

  return (
    <nav aria-label="Điều hướng chính" className="flex-1 overflow-y-auto p-3">
      <ul className="grid gap-1">
        {navigation.map((item) => {
          if (item.type === "link") {
            return (
              <li key={item.href}>
                <MenuLink active={item.href === activeHref} item={item} onNavigate={onNavigate} />
              </li>
            );
          }
          const active = item.children.some((child) => child.href === activeHref);
          const expanded = expandedById[item.id] ?? active;
          const listId = `mobile-navigation-${item.id}`;
          return (
            <li key={item.id}>
              <button
                aria-controls={listId}
                aria-expanded={expanded}
                className={`flex min-h-11 w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm hover:bg-slate-100 ${
                  active ? "font-semibold text-brand-700" : "text-slate-900"
                }`}
                data-active-group={active ? "true" : undefined}
                onClick={() => setExpandedById((current) => ({ ...current, [item.id]: !expanded }))}
                type="button"
              >
                {item.label}
                <Chevron open={expanded} />
              </button>
              <ul className="ml-3 border-l border-slate-200 pl-2" hidden={!expanded} id={listId}>
                {item.children.map((child) => (
                  <li key={child.href}>
                    <MenuLink
                      active={child.href === activeHref}
                      item={child}
                      onNavigate={onNavigate}
                    />
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

export function ProtectedShell({ children, identity, navigation }: ProtectedShellProps) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const drawerRef = useRef<HTMLElement>(null);
  const activeHref = findActiveNavigationItem(navigation, pathname)?.href;

  useEffect(() => {
    if (!mobileOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeButtonRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMobileOpen(false);
        return;
      }
      if (event.key !== "Tab" || !drawerRef.current) return;
      const focusable = Array.from(
        drawerRef.current.querySelectorAll<HTMLElement>(
          'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ),
      );
      const first = focusable[0];
      const last = focusable.at(-1);
      if (!first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [mobileOpen]);

  return (
    <div className="min-h-screen">
      <a
        className="fixed left-4 top-3 z-[70] -translate-y-20 rounded-lg bg-brand-800 px-4 py-2 text-sm font-semibold text-white transition focus:translate-y-0"
        href="#main-content"
      >
        Chuyển đến nội dung chính
      </a>

      <header className="sticky top-0 z-[45] border-b border-slate-200 bg-white">
        <div className="flex h-15 items-center gap-2 px-4 sm:gap-5 sm:px-7">
          <Link
            aria-label="ALD Workforce, về trang đầu"
            className="flex min-w-0 items-center gap-2 whitespace-nowrap font-bold text-slate-900 sm:text-[1.0625rem]"
            href="/dashboard"
            prefetch={false}
          >
            <BrandMark />
            <span className="truncate">ALD Workforce</span>
          </Link>
          <DesktopNavigation activeHref={activeHref} identity={identity} navigation={navigation} />
          <div className="ml-auto flex shrink-0 items-center xl:hidden">
            <SignOutButton />
            <button
              aria-expanded={mobileOpen}
              aria-label="Mở menu"
              className="min-h-11 rounded-lg border border-slate-300 px-3.5 text-sm font-semibold"
              onClick={() => setMobileOpen(true)}
              type="button"
            >
              Menu
            </button>
          </div>
        </div>
      </header>

      {mobileOpen ? (
        <div className="fixed inset-0 z-[65] xl:hidden">
          <button
            aria-label="Đóng menu"
            className="absolute inset-0 bg-slate-950/40"
            onClick={() => setMobileOpen(false)}
            type="button"
          />
          <aside
            aria-label="Menu di động"
            aria-modal="true"
            className="relative flex h-full w-[min(88vw,21rem)] min-w-0 flex-col overflow-hidden bg-white shadow-2xl"
            ref={drawerRef}
            role="dialog"
          >
            <div className="flex min-h-15 shrink-0 items-center justify-between gap-3 border-b border-slate-200 px-4">
              <Link
                className="flex min-w-0 items-center gap-2.5 font-bold"
                href="/dashboard"
                onClick={() => setMobileOpen(false)}
                prefetch={false}
              >
                <BrandMark size={30} />
                ALD Workforce
              </Link>
              <button
                className="min-h-11 rounded-lg border border-slate-300 px-4 text-sm font-semibold"
                onClick={() => setMobileOpen(false)}
                ref={closeButtonRef}
                type="button"
              >
                Đóng
              </button>
            </div>
            <p className="break-words border-b border-slate-200 px-6 py-3 text-sm text-slate-500">
              <span className="block font-semibold text-slate-900">{identity.name}</span>
              {identity.roleLabel}, {identity.scopeLabel}
            </p>
            <DrawerNavigation
              activeHref={activeHref}
              navigation={navigation}
              onNavigate={() => setMobileOpen(false)}
            />
          </aside>
        </div>
      ) : null}

      <main
        className="min-w-0 max-w-full overflow-x-clip px-4 py-5 sm:px-7"
        id="main-content"
        tabIndex={-1}
      >
        {children}
      </main>
    </div>
  );
}
