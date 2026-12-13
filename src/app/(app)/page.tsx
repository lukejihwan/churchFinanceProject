import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getKinds, requireTreasurerPage } from "@/lib/ledger";
import {
  currentMonthKey,
  formatDayLabel,
  formatMonthLabel,
  formatSignedWon,
  formatWon,
  monthRange,
  shiftMonth,
} from "@/lib/format";

type Entry = {
  id: string;
  posted_on: string;
  kind: string;
  kind_label: string;
  direction: "in" | "out";
  category_path: string | null;
  description: string;
  signed_amount: number;
  running_balance: number;
};

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string }>;
}) {
  const { m } = await searchParams;
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : currentMonthKey();
  const { start, end } = monthRange(month);

  const ctx = await requireTreasurerPage();
  const supabase = await createClient();

  const [entriesRes, latestRes, kinds] = await Promise.all([
    supabase
      .from("ledger_entries")
      .select("id, posted_on, kind, kind_label, direction, category_path, description, signed_amount, running_balance")
      .eq("ledger_id", ctx.ledgerId)
      .gte("posted_on", start)
      .lte("posted_on", end)
      .order("posted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false }),
    supabase
      .from("ledger_entries")
      .select("running_balance")
      .eq("ledger_id", ctx.ledgerId)
      .order("posted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getKinds(),
  ]);
  if (entriesRes.error) throw entriesRes.error;

  const entries = (entriesRes.data ?? []) as Entry[];
  const reported = new Set(kinds.filter((k) => k.counts_in_report).map((k) => k.code));
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (!reported.has(e.kind)) continue;
    if (e.direction === "in") income += e.signed_amount;
    else expense -= e.signed_amount;
  }
  const balance = latestRes.data?.running_balance ?? 0;

  const byDay = new Map<string, Entry[]>();
  for (const e of entries) {
    const list = byDay.get(e.posted_on) ?? [];
    list.push(e);
    byDay.set(e.posted_on, list);
  }

  return (
    <main className="grid gap-5 px-4 pt-4">
      <section className="grid gap-1 rounded-2xl bg-surface p-4 shadow-sm">
        <span className="text-sm text-muted">현재 잔액</span>
        <strong className="num text-3xl font-bold">{formatWon(balance)}</strong>
      </section>

      <section className="grid gap-3">
        <div className="flex items-center justify-between">
          <Link href={`/?m=${shiftMonth(month, -1)}`} className="rounded-lg px-3 py-2 text-muted" aria-label="이전 달">
            ‹
          </Link>
          <h1 className="text-base font-semibold">{formatMonthLabel(month)}</h1>
          <Link href={`/?m=${shiftMonth(month, 1)}`} className="rounded-lg px-3 py-2 text-muted" aria-label="다음 달">
            ›
          </Link>
        </div>
        <dl className="num grid grid-cols-2 gap-2 text-sm">
          <div className="grid gap-0.5 rounded-xl bg-surface px-3 py-2">
            <dt className="text-muted">수입</dt>
            <dd className="font-semibold text-in">{formatWon(income)}</dd>
          </div>
          <div className="grid gap-0.5 rounded-xl bg-surface px-3 py-2">
            <dt className="text-muted">지출</dt>
            <dd className="font-semibold text-out">{formatWon(expense)}</dd>
          </div>
        </dl>
      </section>

      {entries.length === 0 ? (
        <p className="py-10 text-center text-muted">이 달에는 기록된 거래가 없습니다.</p>
      ) : (
        <div className="grid gap-4">
          {[...byDay.entries()].map(([day, list]) => (
            <section key={day} className="grid gap-1">
              <h2 className="px-1 text-xs font-semibold text-muted">{formatDayLabel(day)}</h2>
              <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
                {list.map((e) => (
                  <li key={e.id}>
                    <Link href={`/transactions/${e.id}`} className="flex items-start justify-between gap-3 px-3 py-3">
                      <div className="grid min-w-0 gap-0.5">
                        <span className="truncate font-medium">{e.description}</span>
                        <span className="truncate text-xs text-muted">
                          {e.category_path ? shortPath(e.category_path) : e.kind_label}
                          {e.category_path && e.kind !== "expense" && e.kind !== "budget" ? ` · ${e.kind_label}` : ""}
                        </span>
                      </div>
                      <div className="num grid shrink-0 justify-items-end gap-0.5">
                        <span className={`font-semibold ${e.direction === "in" ? "text-in" : "text-out"}`}>
                          {formatSignedWon(e.signed_amount)}
                        </span>
                        <span className="text-xs text-muted">{formatWon(e.running_balance)}</span>
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}

      <Link
        href="/transactions/new"
        className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(1.25rem+env(safe-area-inset-bottom))] rounded-full bg-accent px-5 py-3.5 font-semibold text-accent-fg shadow-lg"
      >
        + 거래 입력
      </Link>
    </main>
  );
}

// 맨 위 항목(부서 이름)은 모든 거래에 같으므로 화면에서는 생략한다.
function shortPath(path: string): string {
  const parts = path.split("/");
  return parts.length > 1 ? parts.slice(1).join(" › ") : path;
}
