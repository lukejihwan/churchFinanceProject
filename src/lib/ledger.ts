import { cache } from "react";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

export type Role = "admin" | "treasurer" | "member";

export type LedgerContext = {
  userId: string;
  userName: string;
  ledgerId: string;
  ledgerName: string;
  role: Role;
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

// 로그인한 사용자와 소속 장부. 1차는 장부 하나만 쓴다(가장 먼저 가입한 장부).
export const getLedgerContext = cache(async (): Promise<LedgerContext> => {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) redirect("/login");

  const [{ data: profile }, { data: membership }] = await Promise.all([
    supabase.from("profiles").select("name").eq("id", user.id).single(),
    supabase
      .from("ledger_members")
      .select("role, ledger_id, ledgers(name)")
      .eq("user_id", user.id)
      .order("joined_at")
      .limit(1)
      .maybeSingle(),
  ]);

  if (!membership) {
    throw new Error("소속된 장부가 없습니다. 관리자에게 장부 등록을 요청하세요.");
  }

  const ledger = membership.ledgers as unknown as { name: string } | null;
  return {
    userId: user.id,
    userName: profile?.name ?? "",
    ledgerId: membership.ledger_id,
    ledgerName: ledger?.name ?? "",
    role: membership.role as Role,
  };
});

export function isTreasurer(role: Role): boolean {
  return role === "admin" || role === "treasurer";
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
