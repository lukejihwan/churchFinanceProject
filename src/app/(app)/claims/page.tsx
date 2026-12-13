import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext } from "@/lib/ledger";
import { formatDayLabel, formatWon } from "@/lib/format";
import { CLAIM_STATUS, type ClaimStatus } from "@/lib/claims";

type Budget = {
  category_id: string;
  path: string;
  received: number;
  spent: number;
  in_review: number;
  remaining: number;
};

type ClaimRow = {
  id: string;
  occurred_on: string;
  description: string;
  amount: number;
  status: ClaimStatus;
  category_id: string | null;
  no_receipt_reason: string | null;
  receipts: { count: number }[];
};

export default async function ClaimsPage({ searchParams }: { searchParams: Promise<{ ok?: string }> }) {
  const { ok } = await searchParams;
  const ctx = await getLedgerContext();
  const supabase = await createClient();

  const [{ data: budgetData }, { data: claimData }, { data: paths }] = await Promise.all([
    supabase.rpc("my_claim_categories", { p_ledger_id: ctx.ledgerId }),
    supabase
      .from("transactions")
      .select("id, occurred_on, description, amount, status, category_id, no_receipt_reason, receipts(count)")
      .eq("ledger_id", ctx.ledgerId)
      .eq("is_claim", true)
      .is("deleted_at", null)
      .or(`created_by.eq.${ctx.userId},payee_id.eq.${ctx.userId}`)
      .order("created_at", { ascending: false })
      .limit(100),
    supabase.from("category_paths").select("id, path").eq("ledger_id", ctx.ledgerId),
  ]);
  const budgets = (budgetData ?? []) as Budget[];
  const claims = (claimData ?? []) as ClaimRow[];
  const pathOf = new Map((paths ?? []).map((p) => [p.id as string, (p.path as string).split("/").slice(1).join(" › ")]));

  return (
    <main className="grid gap-5 px-4 pt-4">
      {ok && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          {ok}
        </p>
      )}

      {budgets.length > 0 && (
        <section className="grid gap-2">
          <h2 className="text-sm font-semibold text-muted">내 청구 항목 남은 예산</h2>
          <ul className="grid gap-2">
            {budgets.map((b) => (
              <li key={b.category_id} className="grid gap-1 rounded-xl bg-surface px-3 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium">{b.path.split("/").slice(1).join(" › ")}</span>
                  {b.remaining < 0 ? (
                    <span className="num shrink-0 font-semibold text-danger">선지급 {formatWon(-b.remaining)}</span>
                  ) : (
                    <span className="num shrink-0 font-semibold">{formatWon(b.remaining)}</span>
                  )}
                </div>
                <div className="num text-xs text-muted">
                  받은 예산 {formatWon(b.received)} · 쓴 돈 {formatWon(b.spent)}
                  {b.in_review > 0 && ` · 처리 중인 청구 ${formatWon(b.in_review)}`}
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="grid gap-2">
        <div className="flex items-center justify-between">
          <h1 className="text-lg font-bold">내 청구</h1>
        </div>
        {claims.length === 0 ? (
          <p className="rounded-xl bg-surface px-3 py-6 text-center text-muted">
            아직 청구한 내역이 없습니다. 아래 버튼으로 첫 청구를 올려 보세요.
          </p>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
            {claims.map((c) => {
              const receiptCount = c.receipts?.[0]?.count ?? 0;
              return (
                <li key={c.id}>
                  <Link href={`/claims/${c.id}`} className="grid gap-1 px-3 py-3">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">{c.description}</span>
                      <span className="num shrink-0 font-semibold">{formatWon(c.amount)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-xs text-muted">
                      <span className="min-w-0 truncate">
                        {formatDayLabel(c.occurred_on)} · {c.category_id ? pathOf.get(c.category_id) : ""} ·{" "}
                        {c.no_receipt_reason ? "영수증 없음" : `영수증 ${receiptCount}장`}
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 ${CLAIM_STATUS[c.status].className}`}>
                        {CLAIM_STATUS[c.status].label}
                      </span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <Link
        href="/claims/new"
        className="fixed right-[max(1rem,env(safe-area-inset-right))] bottom-[calc(1.25rem+env(safe-area-inset-bottom))] rounded-full bg-accent px-5 py-3.5 font-semibold text-accent-fg shadow-lg"
      >
        + 청구하기
      </Link>
    </main>
  );
}
