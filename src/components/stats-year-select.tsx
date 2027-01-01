import Link from "next/link";

// 회계연도 선택: 가장 오래된 거래의 회계연도부터 현재 회계연도까지 (미래 회계연도는 없음)
export function StatsYearSelect({
  years,
  selected,
  current,
}: {
  years: number[];
  selected: number;
  current: number;
}) {
  const idx = years.indexOf(selected);
  const older = idx > 0 ? years[idx - 1] : null;
  const newer = idx >= 0 && idx < years.length - 1 ? years[idx + 1] : null;
  const href = (y: number) => (y === current ? "/stats" : `/stats?year=${y}`);
  return (
    <nav className="flex items-center gap-1" aria-label="회계연도 선택">
      {older !== null ? (
        <Link href={href(older)} className="rounded-lg px-3 py-2 text-muted" aria-label="이전 회계연도">
          ‹
        </Link>
      ) : (
        <span className="px-3 py-2 text-line" aria-hidden="true">‹</span>
      )}
      <span className="num min-w-28 text-center text-sm font-semibold">{selected} 회계연도{selected === current ? " (현재)" : ""}</span>
      {newer !== null ? (
        <Link href={href(newer)} className="rounded-lg px-3 py-2 text-muted" aria-label="다음 회계연도">
          ›
        </Link>
      ) : (
        <span className="px-3 py-2 text-line" aria-hidden="true">›</span>
      )}
    </nav>
  );
}
