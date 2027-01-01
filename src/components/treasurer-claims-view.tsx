"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { CLAIM_STATUS, isPendingClaimStatus, receiptState, type ClaimStatus } from "@/lib/claims";
import { formatDayLabel, formatWon } from "@/lib/format";

export type TreasurerClaimItem = {
  id: string;
  occurredOn: string;
  postedOn: string | null;
  description: string;
  amount: number;
  status: ClaimStatus;
  categoryLabel: string;
  payeeName: string;
  creatorName: string;
  createdBy: string;
  payeeId: string | null;
  noReceiptReason: string | null;
  receiptCount: number;
  overCategoryBudget: boolean;
  insufficientBankBalance: boolean;
};

type FilterTab = "pending" | "rejected" | "completed";

export function TreasurerClaimsView({
  claims,
  bankBalance,
  currentUserId,
  fiscalYear,
}: {
  claims: TreasurerClaimItem[];
  bankBalance: number;
  currentUserId: string;
  // '항목 예산 초과' 표시를 판단한 회계연도
  fiscalYear: number;
}) {
  const [tab, setTab] = useState<FilterTab>("pending");
  const [onlyMine, setOnlyMine] = useState(false);

  const scoped = useMemo(() => {
    if (!onlyMine) return claims;
    return claims.filter((c) => c.createdBy === currentUserId || c.payeeId === currentUserId);
  }, [claims, onlyMine, currentUserId]);

  const counts = useMemo(() => {
    let pending = 0;
    let rejected = 0;
    let completed = 0;
    for (const c of scoped) {
      if (isPendingClaimStatus(c.status)) {
        pending += 1;
      } else if (c.status === "rejected") {
        rejected += 1;
      } else if (c.status === "completed") {
        completed += 1;
      }
    }
    return { pending, rejected, completed };
  }, [scoped]);

  const allPendingStats = useMemo(() => {
    let count = 0;
    let total = 0;
    let rejected = 0;
    let completed = 0;
    for (const c of claims) {
      if (isPendingClaimStatus(c.status)) {
        count += 1;
        total += c.amount;
      } else if (c.status === "rejected") {
        rejected += 1;
      } else if (c.status === "completed") {
        completed += 1;
      }
    }
    return { count, total, rejected, completed };
  }, [claims]);

  const filtered = useMemo(() => {
    return scoped.filter((c) => {
      if (tab === "pending") return isPendingClaimStatus(c.status);
      return c.status === tab;
    });
  }, [scoped, tab]);

  const tabs: { key: FilterTab; label: string; count: number }[] = [
    { key: "pending", label: "처리 대기", count: counts.pending },
    { key: "rejected", label: "반려", count: counts.rejected },
    { key: "completed", label: "완료", count: counts.completed },
  ];

  return (
    <div className="grid gap-5">
      {/* 상단 요약 카드 */}
      <section className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1 rounded-xl bg-surface p-4">
          <span className="text-xs font-medium text-muted">현재 통장 잔액</span>
          <strong className="num text-2xl font-bold">{formatWon(bankBalance)}</strong>
          <span className="text-xs text-muted">완료된 거래 기준 · 이체 가능 한도</span>
        </div>

        <div className="grid gap-1 rounded-xl bg-surface p-4">
          <span className="text-xs font-medium text-muted">처리 대기 청구</span>
          <div className="flex items-baseline gap-2">
            <strong className="num text-2xl font-bold text-accent">{allPendingStats.count}건</strong>
            <span className="num text-base font-semibold text-fg">
              {formatWon(allPendingStats.total)}
            </span>
          </div>
          <span className="num text-xs text-muted">
            반려 {allPendingStats.rejected}건 · 완료 {allPendingStats.completed}건
          </span>
        </div>
        <p className="num text-xs text-muted sm:col-span-2">
          &lsquo;항목 예산 초과&rsquo; 표시는 {fiscalYear} 회계연도 기준 남은 예산으로 판단합니다.
        </p>
      </section>

      {/* 필터 탭 + 내 청구만 보기 */}
      <section className="grid gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="청구 상태 필터">
            {tabs.map((t) => {
              const active = tab === t.key;
              return (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(t.key)}
                  className={`rounded-full px-3 py-1.5 text-sm transition-colors ${
                    active
                      ? "bg-accent font-semibold text-accent-fg"
                      : "border border-line bg-surface text-muted hover:text-fg"
                  }`}
                >
                  {t.label} <span className="num">({t.count})</span>
                </button>
              );
            })}
          </div>

          <label className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-muted hover:text-fg">
            <input
              type="checkbox"
              checked={onlyMine}
              onChange={(e) => setOnlyMine(e.target.checked)}
              className="size-3.5 accent-accent"
            />
            내 청구만 보기
          </label>
        </div>

        {filtered.length === 0 ? (
          <div className="rounded-xl bg-surface px-4 py-8 text-center text-sm text-muted">
            {onlyMine ? (
              <p>
                해당 상태의 내 청구가 없습니다. &apos;내 청구만 보기&apos;를 해제하면 부서 전체 청구를 볼 수 있습니다.
              </p>
            ) : tab === "pending" ? (
              <p>처리 대기 중인 청구가 없습니다.</p>
            ) : tab === "rejected" ? (
              <p>반려된 청구가 없습니다.</p>
            ) : (
              <p>완료된 청구가 없습니다.</p>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
            {filtered.map((c) => {
              const isPending = isPendingClaimStatus(c.status);
              return (
                <li key={c.id}>
                  <Link
                    href={`/claims/${c.id}`}
                    className="grid gap-1.5 px-4 py-3.5 transition-colors hover:bg-bg/50"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 grid gap-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate font-semibold">{c.description}</span>
                          {isPending && c.insufficientBankBalance && (
                            <span className="shrink-0 rounded-full bg-danger/10 px-2 py-0.5 text-xs font-medium text-danger">
                              통장 잔고 부족
                            </span>
                          )}
                          {isPending && c.overCategoryBudget && (
                            <span className="shrink-0 rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-medium text-amber-800 dark:text-amber-300">
                              항목 예산 초과
                            </span>
                          )}
                        </div>
                        <span className="truncate text-xs text-muted">
                          {c.categoryLabel} · {c.payeeName}
                          {c.creatorName && c.creatorName !== c.payeeName ? ` (입력: ${c.creatorName})` : ""}
                        </span>
                      </div>
                      <strong className="num shrink-0 text-base font-semibold">
                        {formatWon(c.amount)}
                      </strong>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                      <span>
                        사용일 {formatDayLabel(c.occurredOn)}
                        {c.status === "completed" && c.postedOn ? ` · 이체일 ${formatDayLabel(c.postedOn)}` : ""}
                        {" · "}
                        {(() => {
                          const rs = receiptState(c.receiptCount, c.noReceiptReason);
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
    </div>
  );
}
