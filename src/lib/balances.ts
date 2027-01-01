import { createClient } from "@/lib/supabase/server";
import { currentFiscalYear, fiscalYearRange, normalizeStartMonth } from "@/lib/fiscal-year";

export type CategoryBalance = {
  received: number;
  spent: number;
  remaining: number;
};

// 장부의 현재 회계연도 (한국 시간 오늘 기준). 항목 예산은 이 기간만 센다.
export async function getCurrentFiscalYearInfo(
  ledgerId: string,
): Promise<{ fiscalYear: number; start: string; end: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ledgers")
    .select("fiscal_year_start_month")
    .eq("id", ledgerId)
    .maybeSingle();
  if (error) throw error;
  const startMonth = normalizeStartMonth(data?.fiscal_year_start_month);
  const fiscalYear = currentFiscalYear(startMonth);
  return { fiscalYear, ...fiscalYearRange(fiscalYear, startMonth) };
}

// 회계담당용: 현재 통장 잔액과 항목별(하위 항목 포함) 남은 예산을 함께 계산한다.
// 항목 예산은 현재 회계연도에 이체(완료)된 거래만 센다(이체일 posted_on 기준, 지난 회계연도 이월 없음).
// 통장 잔액은 기간과 상관없이 전체 누적이다.
export async function getLedgerBalanceSnapshot(ledgerId: string): Promise<{
  bankBalance: number;
  categoryBalances: Map<string, CategoryBalance>;
  fiscalYear: number;
}> {
  const supabase = await createClient();

  const [latestRes, categoriesRes, kindsRes, fiscal] = await Promise.all([
    supabase
      .from("ledger_entries")
      .select("running_balance")
      .eq("ledger_id", ledgerId)
      .order("posted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("categories").select("id, parent_id").eq("ledger_id", ledgerId),
    supabase.from("transaction_kinds").select("code").eq("counts_in_report", true),
    getCurrentFiscalYearInfo(ledgerId),
  ]);

  if (latestRes.error) throw latestRes.error;
  if (categoriesRes.error) throw categoriesRes.error;
  if (kindsRes.error) throw kindsRes.error;

  const bankBalance = Number(latestRes.data?.running_balance ?? 0);
  const parentOf = new Map<string, string | null>();
  for (const c of categoriesRes.data ?? []) {
    parentOf.set(c.id as string, (c.parent_id as string | null) ?? null);
  }
  const reportKinds = new Set((kindsRes.data ?? []).map((k) => k.code as string));

  const categoryBalances = new Map<string, CategoryBalance>();
  for (const id of parentOf.keys()) {
    categoryBalances.set(id, { received: 0, spent: 0, remaining: 0 });
  }

  // 완료되고 삭제되지 않은 거래 중 현재 회계연도(이체일 기준)만 페이지 단위로 모두 읽어
  // 1,000건 제한으로 잘리지 않게 한다.
  const pageSize = 1000;
  let from = 0;
  while (true) {
    const { data: rows, error } = await supabase
      .from("transactions")
      .select("category_id, direction, amount, kind")
      .eq("ledger_id", ledgerId)
      .eq("status", "completed")
      .is("deleted_at", null)
      .not("category_id", "is", null)
      .gte("posted_on", fiscal.start)
      .lte("posted_on", fiscal.end)
      .range(from, from + pageSize - 1);
    if (error) throw error;
    if (!rows || rows.length === 0) break;

    for (const row of rows) {
      if (!reportKinds.has(row.kind as string)) continue;
      const amount = Number(row.amount ?? 0);
      const isIn = row.direction === "in";
      let cur = row.category_id as string | null;
      const visited = new Set<string>();
      while (cur && !visited.has(cur)) {
        visited.add(cur);
        const entry = categoryBalances.get(cur) ?? { received: 0, spent: 0, remaining: 0 };
        if (isIn) {
          entry.received += amount;
          entry.remaining += amount;
        } else {
          entry.spent += amount;
          entry.remaining -= amount;
        }
        categoryBalances.set(cur, entry);
        cur = parentOf.get(cur) ?? null;
      }
    }

    if (rows.length < pageSize) break;
    from += pageSize;
  }

  return { bankBalance, categoryBalances, fiscalYear: fiscal.fiscalYear };
}
