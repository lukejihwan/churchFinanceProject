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
  // 새 장부를 만들 수 있는가 (전체 관리자 또는 어느 부서에서든 회계담당)
  canCreateLedger: boolean;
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
  // 로그인 확인은 토큰 서명 검증(getClaims)으로 한다. 요청마다 로그인 서버에 묻지 않는다.
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) redirect("/login");

  // 필요한 정보를 한 번에 동시에 가져온다(DB 왕복 1회).
  // ledgers 는 DB 권한 규칙 덕분에 전체 관리자에게는 모든 부서, 그 외에는 소속 부서만 돌아온다.
  const [{ data: profile }, { data: superRow }, { data: memberships }, { data: visible, error }] =
    await Promise.all([
      supabase.from("profiles").select("name").eq("id", userId).single(),
      supabase.from("super_admins").select("user_id").eq("user_id", userId).maybeSingle(),
      supabase.from("ledger_members").select("role, ledger_id").eq("user_id", userId),
      supabase.from("ledgers").select("id, name").order("created_at"),
    ]);
  if (error) throw error;
  const isSuperAdmin = Boolean(superRow);
  const ledgers: LedgerSummary[] = visible ?? [];
  const memberRoles = new Map<string, Role>();
  for (const m of memberships ?? []) memberRoles.set(m.ledger_id, m.role as Role);
  // DB 함수 create_ledger 의 권한 검사와 같은 기준
  const canCreateLedger = isSuperAdmin || (memberships ?? []).some((m) => m.role === "treasurer");

  // 볼 수 있는 부서가 없으면(부서에서 제외된 경우 등) 안내 화면으로 보낸다.
  if (ledgers.length === 0) redirect("/no-ledger");

  const cookieStore = await cookies();
  const wanted = cookieStore.get(LEDGER_COOKIE)?.value;
  const current = ledgers.find((l) => l.id === wanted) ?? ledgers[0];

  return {
    userId,
    userName: profile?.name ?? "",
    ledgerId: current.id,
    ledgerName: current.name,
    role: isSuperAdmin ? "super_admin" : (memberRoles.get(current.id) ?? "member"),
    isSuperAdmin,
    ledgers,
    canCreateLedger,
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

// 회계담당(또는 전체 관리자)만 들어올 수 있는 화면. 입력자는 청구 화면으로 보낸다.
export async function requireTreasurerPage(): Promise<LedgerContext> {
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) redirect("/claims");
  return ctx;
}

// 이 사람이 청구할 수 있는 항목: 회계담당은 모든 사용 중인 항목,
// 입력자는 지정받은 항목과 그 하위 항목.
export async function getClaimableCategories(ctx: LedgerContext): Promise<CategoryPath[]> {
  const categories = (await getCategoryPaths(ctx.ledgerId)).filter((c) => c.is_active);
  if (isTreasurer(ctx.role)) return categories;

  const supabase = await createClient();
  const { data } = await supabase
    .from("category_claimants")
    .select("category_id")
    .eq("ledger_id", ctx.ledgerId)
    .eq("user_id", ctx.userId);
  const allowed = new Set((data ?? []).map((r) => r.category_id));
  // 부모가 허용되면 자식도 허용 (목록이 트리 순서라 한 번 훑으면 된다)
  for (const c of categories) {
    if (c.parent_id && allowed.has(c.parent_id)) allowed.add(c.id);
  }
  return categories.filter((c) => allowed.has(c.id));
}
