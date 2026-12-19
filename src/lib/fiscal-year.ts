// 회계연도 계산. DB 함수 public.fiscal_year_of / public.fiscal_year_range 와 같은 규칙을 쓴다.
//   - 회계연도는 "끝나는 해"의 연도로 부른다.
//   - startMonth = 1 이면 1월 1일 ~ 12월 31일 (달력 연도와 같음)
//   - startMonth = 12 이면 전년 12월 1일 ~ 그 해 11월 30일 (예: 2026 회계연도 = 2025-12-01 ~ 2026-11-30)
//   - 시작 월은 ledgers.fiscal_year_start_month(기본 12, 1~12)에서 읽는다. 화면에는 설정을 노출하지 않는다.

export const DEFAULT_FISCAL_YEAR_START_MONTH = 12;

export type FiscalYearRange = { start: string; end: string };

export function normalizeStartMonth(value: unknown): number {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 12 ? n : DEFAULT_FISCAL_YEAR_START_MONTH;
}

const pad2 = (n: number) => String(n).padStart(2, "0");

function daysInMonth(year: number, month: number): number {
  // month 는 1~12. Date.UTC(year, month, 0) 은 그 달의 마지막 날.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function iso(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, "0")}-${pad2(month)}-${pad2(day)}`;
}

// 회계연도의 시작일·종료일 (둘 다 포함)
export function fiscalYearRange(fiscalYear: number, startMonth: number): FiscalYearRange {
  const sm = normalizeStartMonth(startMonth);
  if (sm === 1) {
    return { start: iso(fiscalYear, 1, 1), end: iso(fiscalYear, 12, 31) };
  }
  const endYear = fiscalYear;
  const endMonth = sm - 1;
  return {
    start: iso(fiscalYear - 1, sm, 1),
    end: iso(endYear, endMonth, daysInMonth(endYear, endMonth)),
  };
}

// 날짜(YYYY-MM-DD)가 속한 회계연도
export function fiscalYearOfDate(isoDate: string, startMonth: number): number {
  const sm = normalizeStartMonth(startMonth);
  const [y, m] = isoDate.split("-").map(Number);
  if (sm === 1) return y;
  return m >= sm ? y + 1 : y;
}

// 월(YYYY-MM)이 속한 회계연도
export function fiscalYearOfMonth(monthKey: string, startMonth: number): number {
  return fiscalYearOfDate(`${monthKey}-01`, startMonth);
}

// 오늘(또는 주어진 날짜)이 속한 회계연도
export function currentFiscalYear(startMonth: number, isoDate?: string): number {
  const today =
    isoDate ?? new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
  return fiscalYearOfDate(today, startMonth);
}

// 회계연도의 첫 달 (YYYY-MM). 예: startMonth 12, 2026 → "2025-12"
export function fiscalYearFirstMonth(fiscalYear: number, startMonth: number): string {
  return fiscalYearRange(fiscalYear, startMonth).start.slice(0, 7);
}

// 화면 표시용 기간: "2025.12 ~ 2026.11"
export function formatFiscalYearPeriod(fiscalYear: number, startMonth: number): string {
  const { start, end } = fiscalYearRange(fiscalYear, startMonth);
  const dot = (d: string) => `${d.slice(0, 4)}.${d.slice(5, 7)}`;
  return `${dot(start)} ~ ${dot(end)}`;
}
