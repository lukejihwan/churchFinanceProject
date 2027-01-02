import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { getCategoryPaths, getKinds, requireTreasurerPage } from "@/lib/ledger";
import { LedgerExportButton } from "@/components/ledger-export-button";
import { LedgerCategorySelect } from "@/components/ledger-category-select";
import {
  calculateCategoryLedger,
  filterOptionLabel,
  resolveCategoryFilter,
  UNASSIGNED_FILTER,
  withLedgerFilter,
} from "@/lib/ledger-filter";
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
  category_id: string | null;
  category_path: string | null;
  description: string;
  signed_amount: number;
  running_balance: number;
};

type DayGroup = { day: string; list: Entry[] };
type MonthGroup = { month: string; days: DayGroup[] };

const ENTRY_COLUMNS =
  "id, posted_on, kind, kind_label, direction, category_id, category_path, description, signed_amount, running_balance";

export default async function LedgerPage({
  searchParams,
}: {
  searchParams: Promise<{
    m?: string;
    view?: string;
    year?: string;
    cat?: string | string[];
    from?: string | string[];
    statsYear?: string | string[];
  }>;
}) {
  const { m, view, year: yearParam, cat, from, statsYear: statsYearParam } = await searchParams;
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

  const categories = await getCategoryPaths(ctx.ledgerId);
  const { selected, invalid: invalidCategory } = resolveCategoryFilter(cat, categories);
  const categoryFiscalStart = yearly
    ? fiscalRange.start
    : fiscalYearRange(fiscalYearOfMonth(month, startMonth), startMonth).start;
  const statsYear =
    from === "stats"
      ? typeof statsYearParam === "string" && /^\d{4}$/.test(statsYearParam) && Number(statsYearParam) >= 1
        ? Number(statsYearParam)
        : fiscalYearOfMonth(start.slice(0, 7), startMonth)
      : null;

  const entriesQuery = async (
    rangeStart: string = start,
    rangeEnd: string = end,
    endExclusive = false,
  ): Promise<Entry[]> => {
    // 오래된 거래가 위로, 최신 거래가 아래로 오도록 오름차순으로 읽는다.
    // 같은 날 거래는 입력 순서(created_at), 그래도 같으면 id 순서로 정렬해
    // DB의 누적 잔액 계산 순서(posted_on, created_at, id)와 똑같이 맞춘다.
    // 1,000건 제한으로 잘리지 않도록 페이지 단위로 모두 읽는다.
    const pageSize = 1000;
    const all: Entry[] = [];
    for (let from = 0; ; from += pageSize) {
      const base = supabase
        .from("ledger_entries")
        .select(ENTRY_COLUMNS)
        .eq("ledger_id", ctx.ledgerId)
        .gte("posted_on", rangeStart);
      const { data, error } = await (endExclusive ? base.lt("posted_on", rangeEnd) : base.lte("posted_on", rangeEnd))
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

  const previousQuery = async (): Promise<Entry[]> => {
    if (!selected || yearly || categoryFiscalStart >= start) return [];
    return entriesQuery(categoryFiscalStart, start, true);
  };
  const reportKindsQuery = async (): Promise<Set<string>> => {
    if (!selected) return new Set();
    // 숨긴 거래 유형의 과거 거래도 항목 잔액과 통계에는 포함된다.
    const { data, error } = await supabase.from("transaction_kinds").select("code").eq("counts_in_report", true);
    if (error) throw error;
    return new Set((data ?? []).map((k) => k.code as string));
  };

  const [entries, latestRes, openingRes, kinds, previousEntries, categoryKinds] = await Promise.all([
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
    previousQuery(),
    reportKindsQuery(),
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
  const categoryLedger = selected
    ? calculateCategoryLedger({
        selected,
        categories,
        entries,
        previousEntries,
        reportedKinds: categoryKinds,
      })
    : null;
  const selectedCategory = selected ? categories.find((c) => c.id === selected) : undefined;
  const selectedLabel = selectedCategory
    ? selectedCategory.name + (selectedCategory.is_active ? "" : " (숨김)")
    : "항목 미지정";
  const visibleEntries = categoryLedger ? categoryLedger.entries : entries;

  const months: MonthGroup[] = [];
  for (const e of visibleEntries) {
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

  const keep = (href: string) => (selected || statsYear !== null ? withLedgerFilter(href, selected, statsYear) : href);
  const periodHref = yearly ? `/?view=year&year=${year}` : `/?m=${month}`;
  const clearHref = withLedgerFilter(periodHref, null, statsYear);
  const categoryOptions = categories.map((c) => ({ id: c.id, label: filterOptionLabel(c) }));
  if (selected === UNASSIGNED_FILTER) categoryOptions.push({ id: UNASSIGNED_FILTER, label: "항목 미지정" });
  const categoryEndLabel = yearly ? "회계연도 말 항목 잔액" : "월말 항목 잔액";

  const carryLabel = yearly ? `${fiscalYear - 1} 회계연도에서 이월` : "지난달에서 이월";
  const endLabel = yearly ? `${year} 회계연도 말 잔액` : "월말 잔액";

  return (
    <main className="grid gap-5 px-4 pt-4">
      {statsYear !== null ? (
        <Link href={`/stats?year=${statsYear}`} className="justify-self-start text-sm font-semibold text-accent">
          ‹ 통계로 돌아가기
        </Link>
      ) : null}
      <section className="grid gap-1 rounded-2xl bg-surface p-4 shadow-sm">
        <span className="text-sm text-muted">현재 잔액</span>
        <strong className="num text-3xl font-bold">{formatWon(balance)}</strong>
      </section>

      <section className="grid gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="hidden sm:block sm:w-40" aria-hidden="true" />
          <div className="inline-flex rounded-full border border-line bg-surface p-0.5 text-sm" role="tablist" aria-label="장부 보기 방식">
            <Link
              href={keep(monthlyHref)}
              role="tab"
              aria-selected={!yearly}
              className={`rounded-full px-4 py-1.5 ${yearly ? "text-muted" : "bg-accent font-semibold text-accent-fg"}`}
            >
              월별
            </Link>
            <Link
              href={keep(yearlyHref)}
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
          <Link href={keep(prevHref)} className="rounded-lg px-3 py-2 text-muted" aria-label={yearly ? "이전 해" : "이전 달"}>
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
          <Link href={keep(nextHref)} className="rounded-lg px-3 py-2 text-muted" aria-label={yearly ? "다음 해" : "다음 달"}>
            ›
          </Link>
        </div>
        {categoryLedger ? <p className="px-1 text-xs text-muted">장부 전체</p> : null}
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

      <section className="grid gap-3" aria-label="항목 필터">
        {invalidCategory ? (
          <p role="status" className="rounded-xl bg-surface px-3 py-2 text-sm text-muted">
            선택한 항목을 현재 장부에서 찾을 수 없어 전체 항목을 보여 줍니다.
          </p>
        ) : null}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
          <LedgerCategorySelect
            value={selected ?? ""}
            options={categoryOptions}
            periodHref={periodHref}
            statsYear={statsYear}
          />
          {categoryLedger ? (
            <div className="num grid min-w-0 flex-1 gap-2 rounded-[10px] bg-accent-soft p-3" data-testid="category-summary">
              <div className="flex items-start justify-between gap-2">
                <strong className="min-w-0 break-words text-accent">
                  {selectedLabel}
                  {categoryLedger.hasChildren ? " · 하위 항목 포함" : ""}
                </strong>
                <Link href={clearHref} scroll={false} className="shrink-0 text-xs text-accent underline underline-offset-2">
                  필터 해제
                </Link>
              </div>
              <dl className="grid grid-cols-2 gap-2">
                <div>
                  <dt className="text-xs text-muted">항목 수입 합계</dt>
                  <dd className="font-semibold text-in" data-testid="category-income">{formatWon(categoryLedger.income)}</dd>
                </div>
                <div>
                  <dt className="text-xs text-muted">항목 지출 합계</dt>
                  <dd className="font-semibold text-out" data-testid="category-expense">{formatWon(categoryLedger.expense)}</dd>
                </div>
              </dl>
              <dl className="grid gap-1 border-t border-line pt-2 text-xs">
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt className="text-muted">{yearly ? "회계연도 시작 시 항목 잔액" : `${formatMonthLabel(month)} 시작 전 항목 잔액`}</dt>
                  <dd data-testid="category-opening">{formatWon(categoryLedger.opening)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                  <dt>{categoryEndLabel}</dt>
                  <dd className={categoryLedger.closing < 0 ? "text-danger" : ""} data-testid="category-closing">
                    {formatWon(categoryLedger.closing)}
                  </dd>
                </div>
              </dl>
              <p className="text-xs text-muted">거래 {categoryLedger.entries.length}건</p>
              {categoryLedger.hasRefund ? (
                <p className="text-xs text-muted">
                  환불 계산 방식이 달라 통계 화면의 수입·지출과 다를 수 있습니다. 잔액은 같습니다.
                </p>
              ) : null}
            </div>
          ) : null}
        </div>
      </section>

      {visibleEntries.length === 0 ? (
        categoryLedger ? (
          <div className="grid justify-items-center gap-3 py-10 text-center text-muted">
            <p>이 기간에는 선택한 항목의 거래가 없습니다.</p>
            <Link href={clearHref} scroll={false} className="rounded-lg border border-line bg-surface px-4 py-2 text-sm text-accent">
              전체 항목 보기
            </Link>
          </div>
        ) : (
          <p className="py-10 text-center text-muted">
            {yearly ? "이 회계연도에는 기록된 거래가 없습니다." : "이 달에는 기록된 거래가 없습니다."}
          </p>
        )
      ) : (
        <div className="grid gap-5">
          {months.map((mg) => (
            <div key={mg.month} className="grid gap-3">
              {yearly && (
                <div className="flex items-center gap-2 px-1">
                  <h2 className="shrink-0 text-sm font-bold">{Number(mg.month.slice(5, 7))}월</h2>
                  <span className="h-px flex-1 bg-line" aria-hidden="true" />
                  <Link
                    href={keep(`/?m=${mg.month}`)}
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
                            {categoryLedger ? (
                              <span
                                className={`text-xs ${(categoryLedger.balances.get(e.id) ?? 0) < 0 ? "text-danger" : "text-muted"}`}
                                data-testid="category-row-balance"
                              >
                                항목 잔액 {formatWon(categoryLedger.balances.get(e.id) ?? 0)}
                              </span>
                            ) : (
                              <span className="text-xs text-muted">{formatWon(e.running_balance)}</span>
                            )}
                          </div>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ))}
            </div>
          ))}
          {categoryLedger ? (
            <p className="num px-1 text-right text-sm text-muted" data-testid="category-footer">
              {selectedLabel} · {categoryEndLabel}{" "}
              <strong className="text-fg">{formatWon(categoryLedger.closing)}</strong>
            </p>
          ) : (
            <p className="num px-1 text-right text-sm text-muted">
              {endLabel} <strong className="text-fg">{formatWon(closing)}</strong>
            </p>
          )}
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
