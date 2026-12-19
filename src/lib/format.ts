const won = new Intl.NumberFormat("ko-KR");

export function formatWon(amount: number): string {
  return `${won.format(amount)}원`;
}

export function formatSignedWon(amount: number): string {
  if (amount > 0) return `+${won.format(amount)}`;
  if (amount < 0) return `−${won.format(-amount)}`;
  return "0";
}

// "2026-11" 형식의 월 문자열
export function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthRange(key: string): { start: string; end: string } {
  const [y, m] = key.split("-").map(Number);
  const last = new Date(y, m, 0).getDate();
  return {
    start: `${key}-01`,
    end: `${key}-${String(last).padStart(2, "0")}`,
  };
}

export function shiftMonth(key: string, delta: number): string {
  const [y, m] = key.split("-").map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
}

export function formatMonthLabel(key: string): string {
  const [y, m] = key.split("-").map(Number);
  return `${y}년 ${m}월`;
}

const weekdays = ["일", "월", "화", "수", "목", "금", "토"];

export function formatDayLabel(isoDate: string): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const day = new Date(y, m - 1, d).getDay();
  return `${m}월 ${d}일 (${weekdays[day]})`;
}

export function todayIso(): string {
  // 한국 시간 기준 오늘 날짜
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(new Date());
}

export function currentMonthKey(): string {
  return todayIso().slice(0, 7);
}

// 항목 경로를 화면용으로: "시심나/운영비/CM모임/4CM" → "운영비 › CM모임 › 4CM".
// 맨 위 항목(부서 이름)은 모든 항목에 같으므로 생략하고, 맨 위 항목 자체는 이름 그대로 쓴다.
export function categoryLabel(path: string): string {
  const parts = path.split("/");
  return parts.length > 1 ? parts.slice(1).join(" › ") : path;
}

export function formatDateTimeKst(isoTimestamp: string): string {
  const date = new Date(isoTimestamp);
  if (Number.isNaN(date.getTime())) return isoTimestamp;
  const parts = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}.${get("month")}.${get("day")} ${get("hour")}:${get("minute")}`;
}
