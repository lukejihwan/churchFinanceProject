"use client";

import Link from "next/link";
import { useState } from "react";
import { UNASSIGNED_FILTER, withLedgerFilter } from "@/lib/ledger-filter";
import type { StatsAmounts, StatsNode } from "@/lib/stats";
import { executionRate, hasNoIncome, isOverBudget } from "@/lib/stats";

const fmt = (n: number) => (n < 0 ? "−" : "") + Math.abs(n).toLocaleString("ko-KR");

function rateText(a: StatsAmounts): string {
  const r = executionRate(a);
  return r === null ? "—" : Math.round(r * 100) + "%";
}

function RateBar({ a, thin }: { a: StatsAmounts; thin?: boolean }) {
  const r = executionRate(a);
  const width = r === null ? (a.spent > 0 ? 100 : 0) : Math.min(100, Math.max(0, r * 100));
  const bad = isOverBudget(a);
  return (
    <div className={`${thin ? "h-1" : "h-1.5"} min-w-6 flex-1 overflow-hidden rounded-full bg-bg`} aria-hidden="true">
      <div className={`h-full rounded-full ${bad ? "bg-danger" : "bg-accent"}`} style={{ width: `${width}%` }} />
    </div>
  );
}

function Badges({ n }: { n: StatsAmounts & { hidden: boolean } }) {
  return (
    <>
      {hasNoIncome(n) ? (
        <span className="ml-1.5 whitespace-nowrap rounded bg-danger/10 px-1.5 py-0.5 text-[11px] font-semibold text-danger">
          수입 없음
        </span>
      ) : isOverBudget(n) ? (
        <span className="ml-1.5 whitespace-nowrap rounded bg-danger/10 px-1.5 py-0.5 text-[11px] font-semibold text-danger">
          초과
        </span>
      ) : null}
      {n.hidden && (
        <span className="ml-1.5 whitespace-nowrap rounded bg-bg px-1.5 py-0.5 text-[11px] text-muted">숨김</span>
      )}
    </>
  );
}

function Breakdown({ n }: { n: StatsNode }) {
  const parts = [`예산수령 ${fmt(n.budgetIn)}`, `회비 ${fmt(n.duesIn)}`, `기타수입 ${fmt(n.otherIn)}`];
  if (n.refundOut > 0) parts.push(`돌려준 환불 ${fmt(-n.refundOut)}`);
  if (n.refundIn > 0) parts.push(`돌려받은 환불 ${fmt(-n.refundIn)} (지출에서 차감)`);
  return (
    <div
      data-testid="breakdown"
      className="border-b border-line bg-accent-soft/40 py-2.5 pr-3 text-xs leading-relaxed sm:text-sm"
      style={{ paddingLeft: `${n.depth * 16 + 40}px` }}
    >
      <p className="num flex flex-wrap gap-x-1.5">
        {parts.map((p, i) => (
          <span key={p}>
            {p}
            {i < parts.length - 1 ? " ·" : ""}
          </span>
        ))}
      </p>
      {n.children.length > 0 && <p className="text-[11px] text-muted">하위 항목을 포함한 합계입니다.</p>}
    </div>
  );
}

function Balance({ a }: { a: StatsAmounts }) {
  return <span className={`num ${a.balance < 0 ? "font-semibold text-danger" : ""}`}>{fmt(a.balance)}</span>;
}

type Props = { roots: StatsNode[]; total: StatsAmounts; fiscalYear: number };

export function StatsTree({ roots, total, fiscalYear }: Props) {
  // 처음에는 하위 항목을 모두 펼쳐서 보여 준다.
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [opened, setOpened] = useState<Set<string>>(new Set());

  const toggle = (set: Set<string>, id: string) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    return next;
  };

  const parentIds: string[] = [];
  const collect = (list: StatsNode[]) => {
    for (const n of list) {
      if (n.children.length) parentIds.push(n.id);
      collect(n.children);
    }
  };
  collect(roots);

  const rows: StatsNode[] = [];
  const walk = (list: StatsNode[]) => {
    for (const n of list) {
      rows.push(n);
      if (n.children.length && !collapsed.has(n.id)) walk(n.children);
    }
  };
  walk(roots);

  // 접힌 상위 항목 아래에 잔액이 마이너스인 항목이 있으면 알려 준다.
  const hiddenIssue = (n: StatsNode): boolean => {
    if (!n.children.length || !collapsed.has(n.id)) return false;
    const check = (list: StatsNode[]): boolean => list.some((c) => isOverBudget(c) || check(c.children));
    return check(n.children);
  };

  const nameCell = (n: StatsNode) => {
    const isParent = n.children.length > 0;
    const isOpen = !collapsed.has(n.id);
    return (
      <div className="flex min-w-0 items-center" style={{ paddingLeft: `${n.depth * 16}px` }}>
        {isParent ? (
          <button
            type="button"
            aria-expanded={isOpen}
            aria-label={`${n.name} 하위 항목 ${isOpen ? "접기" : "펼치기"}`}
            onClick={(e) => {
              e.stopPropagation();
              setCollapsed((s) => toggle(s, n.id));
            }}
            className="flex h-7 w-6 shrink-0 items-center justify-center text-[11px] text-muted"
          >
            {isOpen ? "▼" : "▶"}
          </button>
        ) : (
          <span className="inline-block w-6 shrink-0" aria-hidden="true" />
        )}
        <button
          type="button"
          aria-expanded={opened.has(n.id)}
          onClick={(e) => {
            e.stopPropagation();
            setOpened((s) => toggle(s, n.id));
          }}
          className={`flex min-w-0 flex-wrap items-center py-1 text-left ${
            n.children.length ? "font-bold" : ""
          } ${n.unassigned ? "text-muted" : ""}`}
        >
          <span className="break-all">{n.name}</span>
          <Badges n={n} />
          {hiddenIssue(n) && <span className="ml-1.5 text-[11px] font-normal text-danger">하위 확인 필요</span>}
        </button>
      </div>
    );
  };

  const pcCols =
    "grid grid-cols-[minmax(100px,1.6fr)_repeat(4,minmax(0,1fr))_minmax(70px,1fr)_88px] items-center gap-2 px-4 lg:grid-cols-[minmax(180px,1.6fr)_repeat(4,minmax(0,1fr))_minmax(120px,1.25fr)_96px] lg:gap-3";

  const ledgerLink = (n: StatsNode) => (
    <Link
      href={withLedgerFilter(
        `/?view=year&year=${fiscalYear}`,
        n.unassigned ? UNASSIGNED_FILTER : n.id,
        fiscalYear,
      )}
      prefetch={false}
      aria-label={`${n.name} 장부 보기`}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
      className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg px-1 text-xs font-semibold whitespace-nowrap text-accent focus-visible:outline-2 focus-visible:outline-accent"
    >
      <span className="rounded-[7px] border border-accent bg-surface px-1.5 py-1">장부 보기 ›</span>
    </Link>
  );

  return (
    <section className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted">
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-accent" aria-hidden="true" />
            수입 이내
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-full bg-danger" aria-hidden="true" />
            초과 · 수입 없음
          </span>
        </div>
        <div className="flex items-center gap-3">
          <span className="hidden sm:inline">항목을 누르면 수입 내역이 보입니다.</span>
          {parentIds.length > 0 && (
            <>
              <button type="button" className="text-accent" onClick={() => setCollapsed(new Set())}>
                모두 펼치기
              </button>
              <button type="button" className="text-accent" onClick={() => setCollapsed(new Set(parentIds))}>
                모두 접기
              </button>
            </>
          )}
        </div>
      </div>

      {/* PC: 표 */}
      <div className="hidden overflow-hidden rounded-[10px] border border-line bg-surface sm:block" role="table" aria-label="항목별 통계">
        <div role="row" className={`${pcCols} border-b border-line bg-bg/60 py-2.5 text-sm font-semibold text-muted`}>
          <span role="columnheader">항목</span>
          <span role="columnheader" className="text-right">수입</span>
          <span role="columnheader" className="text-right">지출</span>
          <span role="columnheader" className="text-right">처리 대기</span>
          <span role="columnheader" className="text-right">잔액</span>
          <span role="columnheader">집행률</span>
          <span role="columnheader" className="text-center">장부</span>
        </div>
        {rows.map((n) => (
          <div key={n.id} role="rowgroup" data-row={n.name}>
            <div
              role="row"
              onClick={() => setOpened((s) => toggle(s, n.id))}
              className={`${pcCols} cursor-pointer border-b border-line py-2.5 text-sm ${
                isOverBudget(n) ? "bg-danger/5" : n.depth === 0 ? "bg-accent-soft/30" : ""
              }`}
            >
              <div role="cell">{nameCell(n)}</div>
              <div role="cell" className="num text-right">{fmt(n.income)}</div>
              <div role="cell" className="num text-right">{fmt(n.spent)}</div>
              <div role="cell" className={`num text-right ${n.pending ? "" : "text-muted"}`}>{fmt(n.pending)}</div>
              <div role="cell" className="text-right"><Balance a={n} /></div>
              <div role="cell" className="flex items-center gap-2.5">
                <RateBar a={n} />
                <span className={`num w-12 text-right text-[13px] font-semibold ${isOverBudget(n) ? "text-danger" : "text-accent"}`}>
                  {rateText(n)}
                </span>
              </div>
              <div role="cell" className="flex justify-end border-l border-line">{ledgerLink(n)}</div>
            </div>
            {opened.has(n.id) && (
              <div role="row">
                <div role="cell"><Breakdown n={n} /></div>
              </div>
            )}
          </div>
        ))}
        <div role="row" className={`${pcCols} py-3 text-sm font-bold`}>
          <span>합계</span>
          <span className="num text-right">{fmt(total.income)}</span>
          <span className="num text-right">{fmt(total.spent)}</span>
          <span className="num text-right">{fmt(total.pending)}</span>
          <span className="text-right"><Balance a={total} /></span>
          <div className="flex items-center gap-2.5">
            <RateBar a={total} />
            <span className={`num w-12 text-right text-[13px] ${isOverBudget(total) ? "text-danger" : "text-accent"}`}>{rateText(total)}</span>
          </div>
          <span />
        </div>
      </div>

      {/* 모바일: 항목마다 두 줄 */}
      <div className="overflow-hidden rounded-[10px] border border-line bg-surface sm:hidden">
        <div className="flex justify-between border-b border-line bg-bg/60 px-2.5 py-2 text-xs text-muted">
          <span>항목</span>
          <span>잔액 (원)</span>
        </div>
        {rows.map((n) => (
          <div key={n.id} data-row={n.name}>
            <div
              onClick={() => setOpened((s) => toggle(s, n.id))}
              className={`cursor-pointer border-b border-line px-2.5 py-2.5 ${
                isOverBudget(n) ? "bg-danger/5" : n.depth === 0 ? "bg-accent-soft/30" : ""
              }`}
            >
              <div className="flex items-center justify-between gap-2 text-[13px]">
                {nameCell(n)}
                <span className="shrink-0 text-[13px]"><Balance a={n} /></span>
              </div>
              <div style={{ paddingLeft: `${n.depth * 16 + 24}px` }}>
                <div className="num mt-0.5 flex flex-wrap items-center justify-between gap-1 text-[11px] text-muted">
                  <span>수입 {fmt(n.income)} · 지출 {fmt(n.spent)}</span>
                  <span>
                    대기 {fmt(n.pending)} ·{" "}
                    <span className={`font-semibold ${isOverBudget(n) ? "text-danger" : "text-accent"}`}>{rateText(n)}</span>
                  </span>
                </div>
                <div className="-mb-2 flex items-center gap-2.5">
                  <RateBar a={n} thin />
                  <div className="-mr-1">{ledgerLink(n)}</div>
                </div>
              </div>
            </div>
            {opened.has(n.id) && <Breakdown n={n} />}
          </div>
        ))}
        <div className="flex justify-between px-2.5 py-2.5 text-[13px] font-bold">
          <span>합계</span>
          <Balance a={total} />
        </div>
      </div>
    </section>
  );
}
