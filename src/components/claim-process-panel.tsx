"use client";

import { useState } from "react";
import { useFormStatus } from "react-dom";
import { formatWon } from "@/lib/format";
import { completeClaim, rejectClaim } from "@/app/(app)/claims/actions";

function SubmitButton({
  label,
  pendingLabel,
  variant,
}: {
  label: string;
  pendingLabel: string;
  variant: "accent" | "danger";
}) {
  const { pending } = useFormStatus();
  const base =
    variant === "accent"
      ? "bg-accent text-accent-fg hover:opacity-95"
      : "bg-danger text-white hover:opacity-95";
  return (
    <button
      type="submit"
      disabled={pending}
      className={`rounded-[10px] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 ${base}`}
    >
      {pending ? pendingLabel : label}
    </button>
  );
}

export function ClaimProcessPanel({
  claimId,
  amount,
  categoryLabel,
  categoryRemaining,
  bankBalance,
  today,
  fiscalYear,
}: {
  claimId: string;
  amount: number;
  categoryLabel: string;
  categoryRemaining: number;
  bankBalance: number;
  today: string;
  fiscalYear: number;
}) {
  const [mode, setMode] = useState<"idle" | "complete" | "reject">("idle");
  const [postedOn, setPostedOn] = useState(today);
  const [reviewNote, setReviewNote] = useState("");

  const overCategoryBudget = amount > categoryRemaining;
  const categoryExcess = Math.max(0, amount - categoryRemaining);
  const insufficientBank = amount > bankBalance;
  const bankShortfall = Math.max(0, amount - bankBalance);
  const afterBankBalance = bankBalance - amount;

  return (
    <section className="grid gap-4 rounded-xl bg-surface p-4">
      <div className="grid gap-3">
        <h2 className="font-semibold">송금 전 잔액 확인</h2>

        <div className="grid gap-2 rounded-[10px] border border-line bg-bg/50 p-3 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="text-muted">해당 항목 남은 예산</span>
            {categoryRemaining < 0 ? (
              <strong className="num text-danger">선지급 {formatWon(-categoryRemaining)}</strong>
            ) : (
              <strong className="num">{formatWon(categoryRemaining)}</strong>
            )}
          </div>
          {categoryLabel && <span className="text-xs text-muted">{categoryLabel}</span>}
          <span className="num text-xs text-muted">{fiscalYear} 회계연도 기준</span>

          <div className="my-1 border-t border-line" />

          <div className="flex items-baseline justify-between gap-2">
            <span className="text-muted">현재 통장 잔액</span>
            <strong className="num">{formatWon(bankBalance)}</strong>
          </div>
          <div className="flex items-baseline justify-between gap-2 text-xs">
            <span className="text-muted">이체 후 예상 잔액</span>
            {insufficientBank ? (
              <span className="num font-semibold text-danger">
                {formatWon(bankShortfall)} 부족
              </span>
            ) : (
              <span className="num font-medium text-fg">{formatWon(afterBankBalance)}</span>
            )}
          </div>
        </div>

        {insufficientBank && (
          <div
            role="alert"
            className="grid gap-1 rounded-[10px] border border-danger/30 bg-danger/10 px-3 py-2.5 text-sm text-danger"
          >
            <strong className="font-semibold">통장 잔고 부족</strong>
            <p className="text-xs leading-relaxed">
              청구 금액({formatWon(amount)})이 현재 통장 잔액({formatWon(bankBalance)})보다{" "}
              {formatWon(bankShortfall)} 커서 이체 완료 처리할 수 없습니다.
            </p>
          </div>
        )}

        {!insufficientBank && overCategoryBudget && (
          <div className="grid gap-1 rounded-[10px] border border-amber-500/30 bg-amber-500/12 px-3 py-2.5 text-sm text-amber-900 dark:text-amber-200">
            <strong className="font-semibold">항목 예산 초과 안내</strong>
            <p className="text-xs leading-relaxed">
              이 항목의 남은 예산보다 {formatWon(categoryExcess)} 초과합니다. 다른 항목 예산을 끌어와 쓸 수
              있으므로, 통장 전체 잔액이 충분하면 그대로 이체 완료 처리할 수 있습니다.
            </p>
          </div>
        )}
      </div>

      {/* 액션 버튼 */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={insufficientBank}
          onClick={() => setMode(mode === "complete" ? "idle" : "complete")}
          className={`rounded-[10px] px-3 py-2.5 text-sm font-semibold transition-opacity disabled:cursor-not-allowed disabled:opacity-40 ${
            mode === "complete"
              ? "bg-accent text-accent-fg ring-2 ring-accent ring-offset-1 ring-offset-surface"
              : "bg-accent text-accent-fg hover:opacity-95"
          }`}
        >
          이체 완료 처리
        </button>
        <button
          type="button"
          onClick={() => setMode(mode === "reject" ? "idle" : "reject")}
          className={`rounded-[10px] border px-3 py-2.5 text-sm font-semibold transition-colors ${
            mode === "reject"
              ? "border-danger bg-danger/10 text-danger"
              : "border-danger/50 text-danger hover:bg-danger/5"
          }`}
        >
          반려하기
        </button>
      </div>

      {/* 인라인 이체 완료 확인 박스 */}
      {mode === "complete" && !insufficientBank && (
        <form action={completeClaim} className="grid gap-3 rounded-[10px] border border-accent/40 bg-accent-soft/40 p-3">
          <input type="hidden" name="id" value={claimId} />
          <label className="grid gap-1 text-sm">
            <span className="font-medium">이체일 (통장 반영일)</span>
            <input
              type="date"
              name="posted_on"
              value={postedOn}
              onChange={(e) => setPostedOn(e.target.value)}
              required
              className="field"
            />
          </label>
          {overCategoryBudget && (
            <p className="text-xs text-amber-800 dark:text-amber-300">
              항목 예산을 {formatWon(categoryExcess)} 초과하지만, 통장 잔액({formatWon(bankBalance)}) 범위 안이라
              이체 완료 처리됩니다.
            </p>
          )}
          <p className="text-xs text-muted">
            확정하면 {formatWon(amount)} 지출이 장부와 통장 잔액에 바로 반영됩니다.
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode("idle")}
              className="rounded-[10px] border border-line bg-surface px-3 py-2 text-sm"
            >
              취소
            </button>
            <SubmitButton
              label={overCategoryBudget ? "예산 초과 확인 후 이체 완료" : "이체 완료 확정"}
              pendingLabel="처리 중…"
              variant="accent"
            />
          </div>
        </form>
      )}

      {/* 인라인 반려 사유 입력 박스 */}
      {mode === "reject" && (
        <form action={rejectClaim} className="grid gap-3 rounded-[10px] border border-danger/40 bg-danger/5 p-3">
          <input type="hidden" name="id" value={claimId} />
          <label className="grid gap-1 text-sm">
            <span className="font-medium text-danger">반려 사유 (필수)</span>
            <textarea
              name="review_note"
              rows={3}
              required
              value={reviewNote}
              onChange={(e) => setReviewNote(e.target.value)}
              placeholder="예: 영수증 금액이 잘 보이지 않습니다. 전체가 나오게 다시 올려 주세요."
              className="field"
            />
          </label>
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={() => setMode("idle")}
              className="rounded-[10px] border border-line bg-surface px-3 py-2 text-sm"
            >
              취소
            </button>
            <SubmitButton label="반려 확정" pendingLabel="반려 처리 중…" variant="danger" />
          </div>
        </form>
      )}
    </section>
  );
}
