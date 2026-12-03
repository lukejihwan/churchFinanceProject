import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "super_admin" | "treasurer" | "member";

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "전체 관리자",
  treasurer: "회계담당",
  member: "입력자",
};

export type LedgerSummary = { id: string; name: string };

export type LedgerContext = {
  userId: string;
  userName: string;
  ledgerId: string;
  ledgerName: string;
  role: Role;
  isSuperAdmin: boolean;
  // 이 사용자가 볼 수 있는 부서(장부) 목록. 전체 관리자는 모든 부서.
  ledgers: LedgerSummary[];
};

export type TransactionKind = {
  code: string;
  label: string;
  direction_rule: "in" | "out" | "both";
  requires_category: boolean;
  counts_in_report: boolean;
};

export type CategoryPath = {
  id: string;
  parent_id: string | null;
  name: string;
  path: string;
  depth: number;
  is_active: boolean;
  sort_path: string[];
};

export const LEDGER_COOKIE = "ledger_id";

// 로그인한 사용자, 볼 수 있는 부서 목록, 지금 선택한 부서.
// 선택한 부서는 쿠키에 저장하고, 없거나 볼 수 없는 부서면 첫 번째 부서를 쓴다.
export const getLedgerContext = cache(async (): Promise<LedgerContext> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: superRow }, { data: memberships }] = await Promise.all([
    supabase.from("profiles").select("name").eq("id", user.id).single(),
    supabase.from("super_admins").select("user_id").eq("user_id", user.id).maybeSingle(),
    supabase
      .from("ledger_members")
      .select("role, ledger_id, joined_at, ledgers(name)")
      .eq("user_id", user.id)
      .order("joined_at"),
  ]);
  const isSuperAdmin = Boolean(superRow);

  const memberRoles = new Map<string, Role>();
  let ledgers: LedgerSummary[];
  if (isSuperAdmin) {
    const { data: all, error } = await supabase.from("ledgers").select("id, name").order("created_at");
    if (error) throw error;
    ledgers = all ?? [];
  } else {
    ledgers = (memberships ?? []).map((m) => ({
      id: m.ledger_id,
      name: (m.ledgers as unknown as { name: string } | null)?.name ?? "",
    }));
  }
  for (const m of memberships ?? []) memberRoles.set(m.ledger_id, m.role as Role);

  if (ledgers.length === 0) {
    throw new Error(
      isSuperAdmin
        ? "아직 부서(장부)가 없습니다."
        : "소속된 부서가 없습니다. 회계담당이나 관리자에게 등록을 요청하세요.",
    );
  }

  const cookieStore = await cookies();
  const wanted = cookieStore.get(LEDGER_COOKIE)?.value;
  const current = ledgers.find((l) => l.id === wanted) ?? ledgers[0];

  return {
    userId: user.id,
    userName: profile?.name ?? "",
    ledgerId: current.id,
    ledgerName: current.name,
    role: isSuperAdmin ? "super_admin" : (memberRoles.get(current.id) ?? "member"),
    isSuperAdmin,
    ledgers,
  };
});

// 장부 전체를 보고 거래·항목을 관리할 수 있는가 (전체 관리자 또는 그 부서 회계담당)
export function isTreasurer(role: Role): boolean {
  return role === "super_admin" || role === "treasurer";
}

export async function getKinds(): Promise<TransactionKind[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("transaction_kinds")
    .select("code, label, direction_rule, requires_category, counts_in_report")
    .eq("is_active", true)
    .order("sort_order");
  if (error) throw error;
  return data as TransactionKind[];
}

export async function getCategoryPaths(ledgerId: string): Promise<CategoryPath[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("category_paths")
    .select("id, parent_id, name, path, depth, is_active, sort_path")
    .eq("ledger_id", ledgerId);
  if (error) throw error;
  return (data as CategoryPath[]).sort((a, b) => compareSortPath(a.sort_path, b.sort_path));
}

// 상위 항목부터 차례로 비교해서 트리 순서(부모 바로 아래 자식)로 정렬한다.
function compareSortPath(a: string[], b: string[]): number {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const c = a[i].localeCompare(b[i], "ko");
    if (c !== 0) return c;
  }
  return a.length - b.length;
}
