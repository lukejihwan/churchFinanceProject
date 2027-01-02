import { createClient } from "@/lib/supabase/server";
import { getCategoryPaths, requireTreasurerPage } from "@/lib/ledger";
import {
  currentFiscalYear,
  formatFiscalYearPeriod,
  normalizeStartMonth,
} from "@/lib/fiscal-year";
import { buildStatsTree, type StatsAmounts, type StatsRow } from "@/lib/stats";
import { StatsTree } from "@/components/stats-tree";
import { StatsYearSelect } from "@/components/stats-year-select";

const fmt = (n: number) => (n < 0 ? "−" : "") + Math.abs(n).toLocaleString("ko-KR");

function SummaryCards({ total }: { total: StatsAmounts }) {
  const gross = total.budgetIn + total.duesIn + total.otherIn;
  const parts = [
    { label: "예산수령", value: total.budgetIn, color: "bg-accent" },
    { label: "회비", value: total.duesIn, color: "bg-accent/60" },
    { label: "기타수입", value: total.otherIn, color: "bg-accent/30" },
  ];
  const rate = total.income > 0 ? Math.round((total.spent / total.income) * 100) + "%" : "—";
  const rest = [
    { label: "총 지출", value: total.spent, note: `집행률 ${rate}`, short: rate },
    { label: "처리 대기", value: total.pending, note: "지출에 포함하지 않음", short: "지출 제외" },
    { label: "잔액", value: total.balance, note: "총 수입 − 총 지출", short: "수입 − 지출" },
  ];
  return (
    <div className="grid grid-cols-3 gap-2 sm:grid-cols-[minmax(0,1.8fr)_repeat(3,minmax(0,1fr))] sm:gap-3">
      <section className="col-span-3 rounded-[10px] border border-line bg-surface p-3 sm:col-span-1 sm:p-4" aria-label="총 수입">
        <span className="text-xs text-muted">총 수입</span>
        <strong className="num mt-0.5 block text-[22px] font-bold sm:text-[26px]">{fmt(total.income)}원</strong>
        <div className="my-2 flex h-[5px] gap-px overflow-hidden rounded-full bg-bg" aria-hidden="true">
          {gross > 0 &&
            parts.map((p) => (
              <div key={p.label} className={p.color} style={{ width: `${(p.value / gross) * 100}%` }} />
            ))}
        </div>
        <p className="num flex flex-wrap gap-x-2.5 gap-y-0.5 text-[11px] text-muted">
          {parts.map((p) => (
            <span key={p.label} className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className={`inline-block h-[7px] w-[7px] rounded-[2px] ${p.color}`} aria-hidden="true" />
              {p.label} {fmt(p.value)}
            </span>
          ))}
        </p>
        {total.refundOut > 0 && (
          <p className="num mt-0.5 text-[11px] text-muted">돌려준 환불 {fmt(total.refundOut)}원 차감 후 금액</p>
        )}
      </section>
      {rest.map((it, i) => (
        <section key={it.label} className="rounded-[10px] border border-line bg-surface px-2 py-2.5 sm:p-4" aria-label={it.label}>
          <span className="text-[11px] text-muted sm:text-xs">{it.label}</span>
          <strong
            className={`num mt-1 block whitespace-nowrap text-[15px] font-bold sm:text-[26px] ${
              it.value < 0 ? "text-danger" : i === 2 ? "text-accent" : ""
            }`}
          >
            <span className="sm:hidden">{fmt(it.value)}</span>
            <span className="hidden sm:inline">{fmt(it.value)}원</span>
          </strong>
          <span className="mt-1 block text-[10.5px] text-muted sm:text-[11px]">
            <span className="sm:hidden">{it.short}</span>
            <span className="hidden sm:inline">{it.note}</span>
          </span>
        </section>
      ))}
    </div>
  );
}

export default async function StatsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string }>;
}) {
  const { year: yearParam } = await searchParams;
  const ctx = await requireTreasurerPage();
  const supabase = await createClient();

  const { data: ledgerRow, error: ledgerError } = await supabase
    .from("ledgers")
    .select("fiscal_year_start_month")
    .eq("id", ctx.ledgerId)
    .maybeSingle();
  if (ledgerError) throw ledgerError;
  const startMonth = normalizeStartMonth(ledgerRow?.fiscal_year_start_month);
  const current = currentFiscalYear(startMonth);

  const requested = yearParam && /^\d{4}$/.test(yearParam) ? Number(yearParam) : current;
  const year = requested >= 1 && requested <= current ? requested : current;

  const [statsRes, categories] = await Promise.all([
    supabase.rpc("category_stats", { p_ledger_id: ctx.ledgerId, p_fiscal_year: year }),
    getCategoryPaths(ctx.ledgerId),
  ]);

  if (statsRes.error) {
    return (
      <main className="grid gap-4 px-4 pt-4" data-stats-page>
        <h1 className="text-xl font-bold">항목별 통계</h1>
        <p role="alert" className="rounded-[10px] border border-line bg-surface p-4 text-sm text-danger">
          통계를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.
        </p>
      </main>
    );
  }

  const rows = (statsRes.data ?? []) as StatsRow[];
  const first = rows.length > 0 ? Math.min(Number(rows[0].first_fiscal_year), current) : current;
  const years: number[] = [];
  for (let y = Math.min(first, year); y <= current; y++) years.push(y);

  const { roots, total } = buildStatsTree(categories, rows);
  const hasAny =
    total.budgetIn + total.duesIn + total.otherIn + total.refundOut + total.expenseOut + total.refundIn + total.pending !== 0;

  return (
    <main className="grid gap-4 px-4 pt-4 sm:gap-5" data-stats-page>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl font-bold sm:text-2xl">항목별 통계</h1>
          <p className="num mt-0.5 text-xs text-muted">
            {formatFiscalYearPeriod(year, startMonth)} · 단위: 원
          </p>
        </div>
        <StatsYearSelect years={years} selected={year} current={current} />
      </div>

      <SummaryCards total={total} />

      {!hasAny && (
        <p className="px-1 text-sm text-muted">이 회계연도에는 기록된 거래가 없습니다.</p>
      )}

      {roots.length > 0 ? (
        <StatsTree roots={roots} total={total} fiscalYear={year} />
      ) : (
        <p className="py-8 text-center text-sm text-muted">등록된 항목이 없습니다.</p>
      )}

      <div className="grid gap-0.5 px-1 text-xs text-muted">
        <p>처리 대기 금액은 지출, 잔액, 집행률에 넣지 않습니다. &lsquo;이체&rsquo; 유형은 통계에서 제외합니다.</p>
        <p>이 화면의 잔액은 통장 잔액과 다르며, 지난 회계연도의 항목별 잔액은 이월하지 않습니다.</p>
      </div>
    </main>
  );
}
