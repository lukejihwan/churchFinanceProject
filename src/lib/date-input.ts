// 날짜 칸 키보드 입력용 도우미.
// 화면에는 "2026-12-30" 처럼 보여 주고, 서버로는 같은 형식(YYYY-MM-DD)을 보낸다.

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

/** 입력값에서 숫자만 뽑아 최대 8자리까지 돌려준다. (하이픈·점·슬래시·공백 등은 무시) */
export function dateDigits(raw: string): string {
  return raw.replace(/[^0-9]/g, "").slice(0, 8);
}

/** 숫자 0~8자리를 입력 중에 보여 줄 모양으로 바꾼다: "20261230" → "2026-12-30", "20261" → "2026-1" */
export function formatDateDigits(digits: string): string {
  const d = digits.slice(0, 8);
  if (d.length <= 4) return d;
  if (d.length <= 6) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
}

function daysInMonth(year: number, month: number): number {
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
}

/** 숫자 8자리가 실제로 있는 날짜면 "YYYY-MM-DD", 아니면 null */
export function isoFromDigits(digits: string): string | null {
  if (!/^\d{8}$/.test(digits)) return null;
  const y = Number(digits.slice(0, 4));
  const m = Number(digits.slice(4, 6));
  const d = Number(digits.slice(6, 8));
  if (y < 1 || m < 1 || m > 12 || d < 1 || d > daysInMonth(y, m)) return null;
  return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`;
}

/** "2026-12-30" → "20261230". 형식이 아니면 빈 문자열 */
export function digitsFromIso(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  return iso.replace(/-/g, "");
}

/** "2026-12-30" → "2026년 12월 30일 (수)" */
export function formatFullDayLabel(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${y}년 ${m}월 ${d}일 (${weekdays[day]})`;
}

export type DateCheck =
  | { status: "empty" }
  | { status: "incomplete" }
  | { status: "invalid" }
  | { status: "before-min"; iso: string }
  | { status: "after-max"; iso: string }
  | { status: "ok"; iso: string };

/** 입력 중인 숫자와 허용 범위(min/max, YYYY-MM-DD)를 보고 상태를 판단한다. */
export function checkDateDigits(digits: string, range: { min?: string; max?: string } = {}): DateCheck {
  if (digits.length === 0) return { status: "empty" };
  if (digits.length < 8) return { status: "incomplete" };
  const iso = isoFromDigits(digits);
  if (!iso) return { status: "invalid" };
  if (range.min && iso < range.min) return { status: "before-min", iso };
  if (range.max && iso > range.max) return { status: "after-max", iso };
  return { status: "ok", iso };
}
