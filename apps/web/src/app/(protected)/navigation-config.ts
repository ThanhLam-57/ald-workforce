import type { AuthRole } from "@ald/domain";

export type NavigationSection =
  | "Tổng quan"
  | "Vận hành"
  | "Quy định"
  | "Dữ liệu"
  | "Hệ thống"
  | "Cá nhân";

type NavigationBase = Readonly<{
  label: string;
  shortLabel: string;
  description: string;
  section: NavigationSection;
}>;

export type NavigationLinkDefinition = NavigationBase &
  Readonly<{
    type: "link";
    href: string;
    roles: readonly AuthRole[];
  }>;

export type NavigationGroupDefinition = NavigationBase &
  Readonly<{
    type: "group";
    id: string;
    roles: readonly AuthRole[];
    children: readonly NavigationLinkDefinition[];
  }>;

export type NavigationDefinition = NavigationLinkDefinition | NavigationGroupDefinition;

export type NavigationLink = NavigationBase &
  Readonly<{
    type: "link";
    href: string;
  }>;

export type NavigationGroup = NavigationBase &
  Readonly<{
    type: "group";
    id: string;
    children: readonly NavigationLink[];
  }>;

export type NavigationEntry = NavigationLink | NavigationGroup;

// Kept as an alias for callers that used the previous public type name.
export type NavigationItem = NavigationEntry;

const managerRoles: readonly AuthRole[] = ["GENERAL_MANAGER", "TRAINING_MANAGER"];

const navigationItems: readonly NavigationDefinition[] = [
  {
    type: "link",
    href: "/dashboard",
    label: "Tổng quan",
    shortLabel: "TQ",
    description: "Các chỉ số và tác vụ cần chú ý",
    section: "Tổng quan",
    roles: ["GENERAL_MANAGER", "TRAINING_MANAGER", "LIVE_EMPLOYEE"],
  },
  {
    type: "link",
    href: "/attendance",
    label: "Chấm công",
    shortLabel: "CC",
    description: "Hồ sơ chấm công và chỉ số Live theo tháng",
    section: "Vận hành",
    roles: managerRoles,
  },
  {
    type: "link",
    href: "/payroll",
    label: "Bảng lương",
    shortLabel: "PL",
    description: "Tính, kiểm tra, khóa và gửi bảng lương",
    section: "Vận hành",
    roles: ["GENERAL_MANAGER"],
  },
  {
    type: "link",
    href: "/staff",
    label: "Nhân viên",
    shortLabel: "NV",
    description: "Thêm nhân viên, ca làm và hồ sơ CCCD",
    section: "Vận hành",
    roles: managerRoles,
  },
  {
    type: "group",
    id: "reports",
    label: "Báo cáo",
    shortLabel: "BC",
    description: "Tổng hợp theo cơ sở và toàn công ty",
    section: "Vận hành",
    roles: managerRoles,
    children: [
      {
        type: "link",
        href: "/branch-overview",
        label: "Tổng quan cơ sở",
        shortLabel: "CS",
        description: "Bảng tháng, doanh số và tổng hợp theo nhân viên",
        section: "Vận hành",
        roles: managerRoles,
      },
      {
        type: "link",
        href: "/company-report",
        label: "Báo cáo công ty",
        shortLabel: "BC",
        description: "Báo cáo tổng hợp trong phạm vi được phân công",
        section: "Vận hành",
        roles: managerRoles,
      },
    ],
  },
  {
    type: "group",
    id: "manager-kpi",
    label: "KPI Quản lý",
    shortLabel: "KQ",
    description: "Thiết lập, giao và theo dõi KPI cơ sở",
    section: "Vận hành",
    roles: managerRoles,
    children: [
      {
        type: "link",
        href: "/manager-kpi/branch-settings",
        label: "Thiết lập KPI cơ sở",
        shortLabel: "TL",
        description: "Thiết lập KPI áp dụng cho cơ sở",
        section: "Vận hành",
        roles: ["GENERAL_MANAGER"],
      },
      {
        type: "link",
        href: "/manager-kpi/assignment-forms",
        label: "Phiếu giao KPI cơ sở",
        shortLabel: "PG",
        description: "Quản lý phiếu giao KPI cho cơ sở",
        section: "Vận hành",
        roles: managerRoles,
      },
      {
        type: "link",
        href: "/manager-kpi/reports",
        label: "Báo cáo KPI và xếp loại quản lý",
        shortLabel: "BC",
        description: "Theo dõi báo cáo KPI và xếp loại quản lý",
        section: "Vận hành",
        roles: managerRoles,
      },
    ],
  },
  {
    type: "link",
    href: "/rules",
    label: "Thưởng & phạt",
    shortLabel: "QP",
    description: "Thiết lập nhanh mốc thưởng và mức phạt",
    section: "Quy định",
    roles: managerRoles,
  },
  {
    type: "link",
    href: "/my-payslips",
    label: "Phiếu lương của tôi",
    shortLabel: "PT",
    description: "Phiếu lương cá nhân đã được công bố",
    section: "Cá nhân",
    roles: ["LIVE_EMPLOYEE"],
  },
  {
    type: "link",
    href: "/data-governance",
    label: "Nhập, xuất & nhật ký",
    shortLabel: "DL",
    description: "Luân chuyển dữ liệu và nhật ký hệ thống",
    section: "Dữ liệu",
    roles: ["GENERAL_MANAGER"],
  },
  {
    type: "link",
    href: "/administration",
    label: "Quản trị nền tảng",
    shortLabel: "QT",
    description: "Cơ sở, nhân sự, phân công và tài khoản",
    section: "Hệ thống",
    roles: ["GENERAL_MANAGER"],
  },
  {
    type: "link",
    href: "/settings/security",
    label: "Bảo mật tài khoản",
    shortLabel: "BM",
    description: "Mật khẩu, phiên đăng nhập và xác thực hai lớp",
    section: "Hệ thống",
    roles: ["GENERAL_MANAGER", "TRAINING_MANAGER", "LIVE_EMPLOYEE"],
  },
] as const;

const hiddenRouteItems: readonly NavigationLinkDefinition[] = [
  {
    type: "link",
    href: "/manager-kpi",
    label: "KPI quản lý đào tạo",
    shortLabel: "KPI",
    description: "Đánh giá KPI quản lý đào tạo hiện hữu",
    section: "Vận hành",
    roles: managerRoles,
  },
] as const;

function visibleLink(item: NavigationLinkDefinition): NavigationLink {
  return {
    type: "link",
    href: item.href,
    label: item.label,
    shortLabel: item.shortLabel,
    description: item.description,
    section: item.section,
  };
}

export function filterNavigationForRole(
  definitions: readonly NavigationDefinition[],
  role: AuthRole,
): readonly NavigationEntry[] {
  const entries: NavigationEntry[] = [];

  for (const definition of definitions) {
    if (!definition.roles.includes(role)) continue;

    if (definition.type === "link") {
      entries.push(visibleLink(definition));
      continue;
    }

    const children = definition.children
      .filter((child) => child.roles.includes(role))
      .map(visibleLink);
    if (children.length === 0) continue;

    entries.push({
      type: "group",
      id: definition.id,
      label: definition.label,
      shortLabel: definition.shortLabel,
      description: definition.description,
      section: definition.section,
      children,
    });
  }

  return entries;
}

export function navigationForRole(
  role: AuthRole,
  _canManagePayroll = role === "GENERAL_MANAGER",
): readonly NavigationEntry[] {
  void _canManagePayroll;
  return filterNavigationForRole(navigationItems, role);
}

/** Mục ít dùng nằm trong menu tài khoản để thanh chính chỉ còn việc hằng ngày. */
export function splitNavigation(entries: readonly NavigationEntry[]): Readonly<{
  primary: readonly NavigationEntry[];
  account: readonly NavigationLink[];
}> {
  const isAccount = (entry: NavigationEntry) =>
    entry.section === "Dữ liệu" || entry.section === "Hệ thống";
  return {
    primary: entries.filter((entry) => !isAccount(entry)),
    account: flattenNavigation(entries.filter(isAccount)),
  };
}

export function flattenNavigation(entries: readonly NavigationEntry[]): readonly NavigationLink[] {
  return entries.flatMap((entry) => (entry.type === "link" ? [entry] : entry.children));
}

function pathMatchesLeaf(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function findActiveNavigationItem(
  entries: readonly NavigationEntry[],
  pathname: string,
): NavigationLink | undefined {
  let activeItem: NavigationLink | undefined;

  for (const item of flattenNavigation(entries)) {
    if (
      pathMatchesLeaf(pathname, item.href) &&
      (!activeItem || item.href.length > activeItem.href.length)
    ) {
      activeItem = item;
    }
  }

  return activeItem;
}

export function findHiddenNavigationItem(pathname: string): NavigationLink | undefined {
  const item = hiddenRouteItems.find((definition) => definition.href === pathname);
  return item ? visibleLink(item) : undefined;
}

function findMatchingDefinition(pathname: string): NavigationLinkDefinition | undefined {
  let matchingDefinition: NavigationLinkDefinition | undefined;

  for (const definition of navigationItems) {
    const links = definition.type === "link" ? [definition] : definition.children;
    for (const link of links) {
      if (
        pathMatchesLeaf(pathname, link.href) &&
        (!matchingDefinition || link.href.length > matchingDefinition.href.length)
      ) {
        matchingDefinition = link;
      }
    }
  }

  const hidden = hiddenRouteItems.find((definition) => definition.href === pathname);
  if (hidden && (!matchingDefinition || hidden.href.length > matchingDefinition.href.length)) {
    matchingDefinition = hidden;
  }

  return matchingDefinition;
}

export function roleCanOpenPath(
  role: AuthRole,
  pathname: string,
  _canManagePayroll = role === "GENERAL_MANAGER",
): boolean {
  void _canManagePayroll;

  const matchingDefinition = findMatchingDefinition(pathname);
  if (matchingDefinition) {
    if (
      role === "TRAINING_MANAGER" &&
      ["/rules/configured", "/rules/penalties"].some(
        (path) => pathname === path || pathname.startsWith(`${path}/`),
      )
    ) {
      return false;
    }

    return matchingDefinition.roles.includes(role);
  }

  return false;
}
