import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";
import { formatDayLabel, formatWon, categoryLabel } from "@/lib/format";
import { CLAIM_STATUS, isPendingClaimStatus, receiptState, type ClaimStatus } from "@/lib/claims";
import { getCurrentFiscalYearInfo, getLedgerBalanceSnapshot } from "@/lib/balances";
import { TreasurerClaimsView, type TreasurerClaimItem } from "@/components/treasurer-claims-view";

type Budget = {
  category_id: string;
  path: string;
  received: number;
  spent: number;
  in_review: number;
  remaining: number;
};

type MemberClaimRow = {
  id: string;
  occurred_on: string;
  description: string;
  amount: number;
  status: ClaimStatus;
  category_id: string | null;
  no_receipt_reason: string | null;
  receipts: { count: number }[];
};

type TreasurerClaimRow = {
  id: string;
  occurred_on: string;
  posted_on: string | null;
  description: string;
  amount: number;
  status: ClaimStatus;
  category_id: string | null;
  created_by: string;
  payee_id: string | null;
  no_receipt_reason: string | null;
  receipts: { count: number }[];
  creator: { name: string } | null;
  payee: { name: string } | null;
};

export default async function ClaimsPage({
  searchParams,
}: {
  searchParams: Promise<{ ok?: string; notice?: string }>;
}) {
  const { ok, notice } = await searchParams;
  const ctx = await getLedgerContext();
  const supabase = await createClient();
  const treasurer = isTreasurer(ctx.role);

  if (treasurer) {
    const [snapshot, { data: claimData, error: claimError }, { data: paths }] = await Promise.all([
      getLedgerBalanceSnapshot(ctx.ledgerId),
      supabase
        .from("transactions")
        .select(
          "id, occurred_on, posted_on, description, amount, status, category_id, created_by, payee_id, no_receipt_reason, receipts(count), creator:profiles!transactions_created_by_fkey(name), payee:profiles!transactions_payee_id_fkey(name)",
        )
        .eq("ledger_id", ctx.ledgerId)
        .eq("is_claim", true)
        .is("deleted_at", null)
        .order("created_at", { ascending: false })
        .limit(200),
      supabase.from("category_paths").select("id, path").eq("ledger_id", ctx.ledgerId),
    ]);
    if (claimError) throw claimError;

    const pathOf = new Map((paths ?? []).map((p) => [p.id as string, categoryLabel(p.path as string)]));
    const rows = (claimData ?? []) as unknown as TreasurerClaimRow[];
    const items: TreasurerClaimItem[] = rows.map((c) => {
      const catBal = c.category_id ? snapshot.categoryBalances.get(c.category_id) : undefined;
      const catRemaining = catBal?.remaining ?? 0;
      const isPending = isPendingClaimStatus(c.status);
      return {
        id: c.id,
        occurredOn: c.occurred_on,
        postedOn: c.posted_on,
        description: c.description,
        amount: Number(c.amount),
        status: c.status,
        categoryLabel: (c.category_id && pathOf.get(c.category_id)) || "",
        payeeName: c.payee?.name ?? c.creator?.name ?? "",
        creatorName: c.creator?.name ?? "",
        createdBy: c.created_by,
        payeeId: c.payee_id,
        noReceiptReason: c.no_receipt_reason,
        receiptCount: c.receipts?.[0]?.count ?? 0,
        overCategoryBudget: isPending && Number(c.amount) > catRemaining,
        insufficientBankBalance: isPending && Number(c.amount) > snapshot.bankBalance,
      };
    });

    return (
      <main className="grid gap-5 px-4 pt-4">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-lg font-bold">청구</h1>
        </div>

        {ok && (
          <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
            {ok}
          </p>
        )}
        {notice && (
          <p role="status" className="rounded-[10px] border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
            {notice}
          </p>
        )}

        <TreasurerClaimsView
          claims={items}
          bankBalance={snapshot.bankBalance}
          currentUserId={ctx.userId}
          fiscalYear={snapshot.fiscalYear}
        />

        <Link
          href="/claims/new"
          className="fixed right-4 bottom-5 rounded-full bg-accent px-5 py-3 font-semibold text-accent-fg shadow-lg"
        >
          + 청구하기
        </Link>
      </main>
    );
  }

  // 입력자(청구자) 화면
  const [{ data: budgetData }, { data: claimData }, { data: paths }, fiscal] = await Promise.all([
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
    getCurrentFiscalYearInfo(ctx.ledgerId),
  ]);
  const budgets = (budgetData ?? []) as Budget[];
  const claims = (claimData ?? []) as MemberClaimRow[];
  const pathOf = new Map((paths ?? []).map((p) => [p.id as string, categoryLabel(p.path as string)]));

  return (
    <main className="grid gap-5 px-4 pt-4">
      {ok && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          {ok}
        </p>
      )}
      {notice && (
        <p role="status" className="rounded-[10px] border border-amber-500/30 bg-amber-500/12 px-3 py-2 text-sm text-amber-900 dark:text-amber-200">
          {notice}
        </p>
      )}

      {budgets.length > 0 && (
        <section className="grid gap-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-sm font-semibold text-muted">내 청구 항목 남은 예산</h2>
            <span className="num text-xs text-muted">{fiscal.fiscalYear} 회계연도 기준</span>
          </div>
          <ul className="grid gap-2 sm:grid-cols-2">
            {budgets.map((b) => (
              <li key={b.category_id} className="grid gap-1 rounded-xl bg-surface px-3 py-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium">{categoryLabel(b.path)}</span>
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
                  <Link href={`/claims/${c.id}`} className="grid gap-1 px-3 py-3 transition-colors hover:bg-bg/50">
                    <div className="flex items-start justify-between gap-3">
                      <span className="min-w-0 truncate font-medium">{c.description}</span>
                      <span className="num shrink-0 font-semibold">{formatWon(c.amount)}</span>
                    </div>
                    <div className="flex items-center justify-between gap-3 text-xs text-muted">
                      <span className="min-w-0 truncate">
                        {formatDayLabel(c.occurred_on)} · {(c.category_id && pathOf.get(c.category_id)) || ""} ·{" "}
                        {(() => {
                          const rs = receiptState(receiptCount, c.no_receipt_reason);
                          return rs.kind === "missing_reason" ? (
                            <span className="font-medium text-amber-800 dark:text-amber-300">{rs.label}</span>
                          ) : (
                            rs.label
                          );
                        })()}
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
        className="fixed right-4 bottom-5 rounded-full bg-accent px-5 py-3 font-semibold text-accent-fg shadow-lg"
      >
        + 청구하기
      </Link>
    </main>
  );
}
