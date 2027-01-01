"use client";

import { useState, useTransition, type FormEvent } from "react";
import { categoryLabel } from "@/lib/format";
import { useRouter } from "next/navigation";
import type { CategoryPath } from "@/lib/ledger";
import { uploadReceipts } from "@/lib/receipts-upload";
import { ReceiptPicker } from "@/components/receipt-picker";
import { DateField } from "@/components/date-field";
import type { ClaimFormState } from "@/app/(app)/claims/actions";

export type ClaimDefaults = {
  category_id: string | null;
  occurred_on: string;
  description: string;
  amount: number | null;
  memo: string | null;
  no_receipt_reason: string | null;
};

type Props = {
  categories: CategoryPath[];
  defaults: ClaimDefaults;
  today: string;
  // 새 청구: 영수증 파일을 함께 고른다. 수정: 영수증은 상세 화면에서 관리하고 개수만 받는다.
  mode: { kind: "new" } | { kind: "edit"; receiptCount: number };
  action: (prev: ClaimFormState, formData: FormData) => Promise<ClaimFormState>;
};

export function ClaimForm({ categories, defaults, today, mode, action }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string>();
  const [progress, setProgress] = useState<string>();
  const [files, setFiles] = useState<File[]>([]);
  // 사유는 처음 기록으로 남아 있으므로, 수정 화면에서도 실제 영수증 수를 먼저 본다.
  const hasExistingReceipts = mode.kind === "edit" && mode.receiptCount > 0;
  const [noReceipt, setNoReceipt] = useState(!hasExistingReceipts && Boolean(defaults.no_receipt_reason));
  const [amountText, setAmountText] = useState(defaults.amount ? defaults.amount.toLocaleString("ko-KR") : "");

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    formData.set("receipt_count", String(mode.kind === "new" ? files.length : mode.receiptCount));
    setError(undefined);
    startTransition(async () => {
      const result = await action({}, formData);
      if (result.error) {
        setError(result.error);
        return;
      }
      if (!result.created) return; // 수정은 서버에서 이동한다
      const { id, ledgerId } = result.created;
      let failed: string[] = [];
      if (files.length > 0) {
        failed = await uploadReceipts(ledgerId, id, files, (done, total) =>
          setProgress(`영수증 올리는 중… (${Math.min(done + 1, total)}/${total})`),
        );
      }
      const q = failed.length
        ? `error=${encodeURIComponent(`청구는 저장했지만 영수증 ${failed.length}장을 올리지 못했습니다: ${failed.join(", ")}. 아래에서 다시 추가하세요.`)}`
        : `ok=${encodeURIComponent("청구했습니다. 회계담당이 확인하면 상태가 바뀝니다.")}`;
      router.push(`/claims/${id}?${q}`);
      router.refresh();
    });
  };

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">항목</span>
        <select id="claim-category" name="category_id" className="field" defaultValue={defaults.category_id ?? ""} required>
          <option value="" disabled>
            항목 선택
          </option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {categoryLabel(c.path)}
            </option>
          ))}
        </select>
      </label>

      <div className="grid gap-1.5">
        <label htmlFor="claim-date" className="text-sm text-muted">
          사용일
        </label>
        <DateField
          id="claim-date"
          name="occurred_on"
          defaultValue={defaults.occurred_on}
          max={today}
          afterMaxMessage="미래 날짜는 입력할 수 없어요"
          required
        />
      </div>

      <label className="grid gap-1.5">
        <span className="text-sm text-muted">내용</span>
        <input id="claim-description" name="description" className="field" defaultValue={defaults.description} placeholder="예: 4CM 모임 식사" required />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm text-muted">금액 (원)</span>
        <input
          id="claim-amount"
          name="amount"
          inputMode="numeric"
          className="field num text-right text-lg font-semibold"
          value={amountText}
          onChange={(e) => {
            const digits = e.target.value.replace(/[^\d]/g, "");
            setAmountText(digits ? Number(digits).toLocaleString("ko-KR") : "");
          }}
          placeholder="0"
          required
        />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm text-muted">메모 (선택)</span>
        <input id="claim-memo" name="memo" className="field" defaultValue={defaults.memo ?? ""} placeholder="예: 5명분" />
      </label>

      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm text-muted">영수증</legend>
        {mode.kind === "new" && !noReceipt && <ReceiptPicker files={files} onChange={setFiles} />}
        {mode.kind === "edit" && !noReceipt && (
          <p className="text-sm text-muted">첨부된 영수증 {mode.receiptCount}장 · 추가·삭제는 청구 상세 화면에서 합니다.</p>
        )}
        {!hasExistingReceipts && (
          <label className="flex items-center gap-2 text-sm">
            <input
              id="claim-no-receipt"
              type="checkbox"
              name="no_receipt"
              value="1"
              checked={noReceipt}
              onChange={(e) => setNoReceipt(e.target.checked)}
              className="size-4 accent-[var(--accent)]"
            />
            영수증이 없어요
          </label>
        )}
        {noReceipt && (
          <input
            id="claim-no-receipt-reason"
            name="no_receipt_reason"
            className="field"
            defaultValue={defaults.no_receipt_reason ?? ""}
            placeholder="이유 (예: 영수증 분실, 계좌이체로 지불)"
            required
          />
        )}
      </fieldset>

      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <button type="submit" disabled={pending} className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:opacity-60">
        {pending ? (progress ?? "저장 중…") : mode.kind === "new" ? "청구하기" : "수정 저장"}
      </button>
    </form>
  );
}
