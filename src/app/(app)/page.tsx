import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getKinds, requireTreasurerPage } from "@/lib/ledger";
import { LedgerExportButton } from "@/components/ledger-export-button";
import {
  currentFiscalYear,
  fiscalYearFirstMonth,
  fiscalYearOfMonth,
  fiscalYearRange,
  formatFiscalYearPeriod,
  normalizeStartMonth,
} from "@/lib/fiscal-year";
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

type DayGroup = { day: string; list: Entry[] };
type MonthGroup = { month: string; days: DayGroup[] };

const ENTRY_COLUMNS =
  "id, posted_on, kind, kind_label, direction, category_path, description, signed_amount, running_balance";

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{ m?: string; view?: string; year?: string }>;
}) {
  const { m, view, year: yearParam } = await searchParams;
  const yearly = view === "year";
  const month = m && /^\d{4}-\d{2}$/.test(m) ? m : currentMonthKey();

  const ctx = await requireTreasurerPage();
  const supabase = await createClient();

  // 회계연도 시작 월은 장부 설정(ledgers.fiscal_year_start_month)에서 읽는다.
  const { data: ledgerRow, error: ledgerError } = await supabase
    .from("ledgers")
    .select("fiscal_year_start_month")
    .eq("id", ctx.ledgerId)
    .maybeSingle();
  if (ledgerError) throw ledgerError;
  const startMonth = normalizeStartMonth(ledgerRow?.fiscal_year_start_month);

  // 연도별 보기의 "연도"는 회계연도다(예: 시작 월 12 → 2026 회계연도 = 2025-12 ~ 2026-11).
  const year =
    yearParam && /^\d{4}$/.test(yearParam)
      ? yearParam
      : yearly
        ? String(currentFiscalYear(startMonth))
        : String(fiscalYearOfMonth(month, startMonth));
  const fiscalYear = Number(year);
  const fiscalRange = fiscalYearRange(fiscalYear, startMonth);

  const start = yearly ? fiscalRange.start : monthRange(month).start;
  const end = yearly ? fiscalRange.end : monthRange(month).end;

  const entriesQuery = async (): Promise<Entry[]> => {
    // 오래된 거래가 위로, 최신 거래가 아래로 오도록 오름차순으로 읽는다.
    // 같은 날 거래는 입력 순서(created_at), 그래도 같으면 id 순서로 정렬해
    // DB의 누적 잔액 계산 순서(posted_on, created_at, id)와 똑같이 맞춘다.
    // 1,000건 제한으로 잘리지 않도록 페이지 단위로 모두 읽는다.
    const pageSize = 1000;
    const all: Entry[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error } = await supabase
        .from("ledger_entries")
        .select(ENTRY_COLUMNS)
        .eq("ledger_id", ctx.ledgerId)
        .gte("posted_on", start)
        .lte("posted_on", end)
        .order("posted_on", { ascending: true })
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, from + pageSize - 1);
      if (error) throw error;
      const rows = (data ?? []) as Entry[];
      all.push(...rows);
      if (rows.length < pageSize) break;
    }
    return all;
  };

  const [entries, latestRes, openingRes, kinds] = await Promise.all([
    entriesQuery(),
    supabase
      .from("ledger_entries")
      .select("running_balance")
      .eq("ledger_id", ctx.ledgerId)
      .order("posted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    // 기간 시작 전 마지막 거래의 누적 잔액 = 이월 잔액
    supabase
      .from("ledger_entries")
      .select("running_balance")
      .eq("ledger_id", ctx.ledgerId)
      .lt("posted_on", start)
      .order("posted_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })
      .limit(1)
      .maybeSingle(),
    getKinds(),
  ]);
  if (latestRes.error) throw latestRes.error;
  if (openingRes.error) throw openingRes.error;

  const reported = new Set(kinds.filter((k) => k.counts_in_report).map((k) => k.code));
  let income = 0;
  let expense = 0;
  for (const e of entries) {
    if (!reported.has(e.kind)) continue;
    if (e.direction === "in") income += e.signed_amount;
    else expense -= e.signed_amount;
  }
  const balance = latestRes.data?.running_balance ?? 0;
  const opening = openingRes.data?.running_balance ?? 0;
  // 기간 안의 마지막(가장 최근) 거래의 누적 잔액 = 기간 말 잔액
  const closing = entries.length > 0 ? entries[entries.length - 1].running_balance : opening;

  // 월 → 날짜 → 거래 순으로 묶는다. 거래가 오름차순이라 묶음도 오래된 순서가 된다.
  const months: MonthGroup[] = [];
  for (const e of entries) {
    const monthKeyOf = e.posted_on.slice(0, 7);
    let mg = months[months.length - 1];
    if (!mg || mg.month !== monthKeyOf) {
      mg = { month: monthKeyOf, days: [] };
      months.push(mg);
    }
    let dg = mg.days[mg.days.length - 1];
    if (!dg || dg.day !== e.posted_on) {
      dg = { day: e.posted_on, list: [] };
      mg.days.push(dg);
    }
    dg.list.push(e);
  }

  const prevHref = yearly ? `/?view=year&year=${Number(year) - 1}` : `/?m=${shiftMonth(month, -1)}`;
  const nextHref = yearly ? `/?view=year&year=${Number(year) + 1}` : `/?m=${shiftMonth(month, 1)}`;
  // 연도별 → 월별: 이번 달이 그 회계연도 안이면 이번 달, 아니면 그 회계연도의 첫 달.
  // 월별 화면에서 보던 달은 그대로 이어간다.
  const monthlyHref = yearly
    ? `/?m=${
        fiscalYearOfMonth(currentMonthKey(), startMonth) === fiscalYear
          ? currentMonthKey()
          : fiscalYearFirstMonth(fiscalYear, startMonth)
      }`
    : `/?m=${month}`;
  // 월별 → 연도별: 보고 있는 달이 속한 회계연도 (예: 2025-12 → 2026 회계연도)
  const yearlyHref = `/?view=year&year=${yearly ? year : fiscalYearOfMonth(month, startMonth)}`;
  // 엑셀은 보고 있는 기간이 속한 회계연도 전체를 내보낸다.
  const exportYear = yearly ? fiscalYear : fiscalYearOfMonth(month, startMonth);

  const carryLabel = yearly ? `${fiscalYear - 1} 회계연도에서 이월` : "지난달에서 이월";
  const endLabel = yearly ? `${year} 회계연도 말 잔액` : "월말 잔액";

  return (
    <main className="grid gap-5 px-4 pt-4">
      <section className="grid gap-1 rounded-2xl bg-surface p-4 shadow-sm">
        <span className="text-sm text-muted">현재 잔액</span>
        <strong className="num text-3xl font-bold">{formatWon(balance)}</strong>
      </section>

      <section className="grid gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="hidden sm:block sm:w-40" aria-hidden="true" />
          <div className="inline-flex rounded-full border border-line bg-surface p-0.5 text-sm" role="tablist" aria-label="장부 보기 방식">
            <Link
              href={monthlyHref}
              role="tab"
              aria-selected={!yearly}
              className={`rounded-full px-4 py-1.5 ${yearly ? "text-muted" : "bg-accent font-semibold text-accent-fg"}`}
            >
              월별
            </Link>
            <Link
              href={yearlyHref}
              role="tab"
              aria-selected={yearly}
              className={`rounded-full px-4 py-1.5 ${yearly ? "bg-accent font-semibold text-accent-fg" : "text-muted"}`}
            >
              연도별
            </Link>
          </div>
          <div className="flex justify-end sm:w-40">
            <LedgerExportButton year={exportYear} />
          </div>
        </div>

        <div className="flex items-center justify-between">
          <Link href={prevHref} className="rounded-lg px-3 py-2 text-muted" aria-label={yearly ? "이전 해" : "이전 달"}>
            ‹
          </Link>
          {yearly ? (
            <div className="grid justify-items-center">
              <h1 className="text-base font-semibold">{year} 회계연도</h1>
              {startMonth !== 1 && (
                <span className="num text-xs text-muted">{formatFiscalYearPeriod(fiscalYear, startMonth)}</span>
              )}
            </div>
          ) : (
            <h1 className="text-base font-semibold">{formatMonthLabel(month)}</h1>
          )}
          <Link href={nextHref} className="rounded-lg px-3 py-2 text-muted" aria-label={yearly ? "다음 해" : "다음 달"}>
            ›
          </Link>
        </div>
        <dl className="num grid grid-cols-2 gap-2 text-sm">
          <div className="grid gap-0.5 rounded-xl bg-surface px-3 py-2">
            <dt className="text-muted">{yearly ? "연간 수입" : "수입"}</dt>
            <dd className="font-semibold text-in">{formatWon(income)}</dd>
          </div>
          <div className="grid gap-0.5 rounded-xl bg-surface px-3 py-2">
            <dt className="text-muted">{yearly ? "연간 지출" : "지출"}</dt>
            <dd className="font-semibold text-out">{formatWon(expense)}</dd>
          </div>
          <div className="grid gap-0.5 rounded-xl bg-surface px-3 py-2">
            <dt className="text-muted">{carryLabel}</dt>
            <dd className="font-semibold">{formatWon(opening)}</dd>
          </div>
          <div className="grid gap-0.5 rounded-xl bg-surface px-3 py-2">
            <dt className="text-muted">{endLabel}</dt>
            <dd className="font-semibold">{formatWon(closing)}</dd>
          </div>
        </dl>
      </section>

      {entries.length === 0 ? (
        <p className="py-10 text-center text-muted">
          {yearly ? "이 회계연도에는 기록된 거래가 없습니다." : "이 달에는 기록된 거래가 없습니다."}
        </p>
      ) : (
        <div className="grid gap-5">
          {months.map((mg) => (
            <div key={mg.month} className="grid gap-3">
              {yearly && (
                <div className="flex items-center gap-2 px-1">
                  <h2 className="shrink-0 text-sm font-bold">{Number(mg.month.slice(5, 7))}월</h2>
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                  <Link
                    href={`/?m=${mg.month}`}
                    className="shrink-0 text-xs text-muted underline underline-offset-2"
                  >
                    이 달만 보기
                  </Link>
                </div>
              )}
              {mg.days.map(({ day, list }) => (
                <section key={day} className="grid gap-1">
                  <h3 className="px-1 text-xs font-semibold text-muted">{formatDayLabel(day)}</h3>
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
          ))}
          <p className="num px-1 text-right text-sm text-muted">
            {endLabel} <strong className="text-fg">{formatWon(closing)}</strong>
          </p>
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
