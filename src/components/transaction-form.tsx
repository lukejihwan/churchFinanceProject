"use client";

import { useEffect, useState, useTransition, type FormEvent } from "react";
import { categoryLabel } from "@/lib/format";
import { useRouter } from "next/navigation";
import { uploadReceipts } from "@/lib/receipts-upload";
import { ReceiptPicker } from "@/components/receipt-picker";
import { DateField } from "@/components/date-field";
import type { CategoryPath, TransactionKind } from "@/lib/ledger";
import type { TxFormState } from "@/app/(app)/transactions/actions";

export type TxDefaults = {
  kind: string;
  direction: "in" | "out";
  category_id: string | null;
  amount: number | null;
  description: string;
  memo: string | null;
  occurred_on: string;
};

type Props = {
  kinds: TransactionKind[];
  categories: CategoryPath[];
  defaults: TxDefaults;
  action: (prev: TxFormState, formData: FormData) => Promise<TxFormState>;
  submitLabel: string;
  showSaveAndContinue?: boolean;
  // 새 거래 입력에서 영수증을 함께 첨부 (선택)
  withReceipts?: boolean;
};

export function TransactionForm(props: Props) {
  const [resetCount, setResetCount] = useState(0);

  useEffect(() => {
    if (resetCount > 0) window.scrollTo({ top: 0, left: 0, behavior: "instant" });
  }, [resetCount]);

  return (
    <TransactionFormFields
      key={resetCount}
      {...props}
      onSavedAndContinue={() => setResetCount((count) => count + 1)}
    />
  );
}

function TransactionFormFields({
  kinds,
  categories,
  defaults,
  action,
  submitLabel,
  showSaveAndContinue,
  withReceipts,
  onSavedAndContinue,
}: Props & { onSavedAndContinue: () => void }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [state, setState] = useState<TxFormState>({});
  const [progress, setProgress] = useState<string>();
  const [files, setFiles] = useState<File[]>([]);

  // 오류가 나도 입력값이 지워지지 않도록 직접 제출한다
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const submitter = (event.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    const formData = new FormData(event.currentTarget, submitter);
    startTransition(async () => {
      const result = await action({}, formData);
      setState(result);
      if (!result.created) return;
      const { id, ledgerId, next } = result.created;
      let failed: string[] = [];
      if (files.length > 0) {
        failed = await uploadReceipts(ledgerId, id, files, (done, total) =>
          setProgress(`영수증 올리는 중… (${Math.min(done + 1, total)}/${total})`),
        );
      }
      if (failed.length) {
        router.push(
          `/transactions/${id}?error=${encodeURIComponent(`거래는 저장했지만 영수증을 올리지 못했습니다: ${failed.join(", ")}. 아래에서 다시 추가하세요.`)}`,
        );
        return;
      }
      router.push(next);
      router.refresh();
      if (next === "/transactions/new?saved=1") onSavedAndContinue();
    });
  };
  const [kindCode, setKindCode] = useState(defaults.kind);
  const [amountText, setAmountText] = useState(
    defaults.amount ? defaults.amount.toLocaleString("ko-KR") : "",
  );
  const kind = kinds.find((k) => k.code === kindCode) ?? kinds[0];

  // 숨긴 항목은 목록에서 빼되, 수정 중인 거래가 이미 쓰고 있으면 남긴다.
  const options = categories.filter((c) => c.is_active || c.id === defaults.category_id);

  return (
    <form onSubmit={onSubmit} className="grid gap-4">
      <fieldset className="grid gap-1.5">
        <legend className="mb-1.5 text-sm text-muted">유형</legend>
        <div className="flex flex-wrap gap-2">
          {kinds.map((k) => (
            <label key={k.code} className="cursor-pointer">
              <input
                type="radio"
                name="kind"
                value={k.code}
                checked={kindCode === k.code}
                onChange={() => setKindCode(k.code)}
                className="peer sr-only"
              />
              <span className="block rounded-full border border-line bg-surface px-3.5 py-1.5 text-sm peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:font-semibold peer-checked:text-accent peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                {k.label}
              </span>
            </label>
          ))}
        </div>
        {kind.code === "transfer" && (
          <p className="text-xs text-muted">오송금, 오송금 반환, 본교회 송금처럼 거쳐 가는 돈. 수입·지출 합계에서 빠지고 잔액에만 반영됩니다.</p>
        )}
      </fieldset>

      {kind.direction_rule === "both" && (
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-sm text-muted">돈의 방향</legend>
          <div className="grid grid-cols-2 gap-2">
            {(["in", "out"] as const).map((d) => (
              <label key={d} className="cursor-pointer">
                <input
                  type="radio"
                  name="direction"
                  value={d}
                  defaultChecked={defaults.direction === d}
                  className="peer sr-only"
                  required
                />
                <span className="block rounded-[10px] border border-line bg-surface px-3 py-2.5 text-center peer-checked:border-accent peer-checked:bg-accent-soft peer-checked:font-semibold peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                  {d === "in" ? "들어온 돈" : "나간 돈"}
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <div className="grid gap-1.5">
        <label htmlFor="occurred_on" className="text-sm text-muted">
          날짜
        </label>
        <DateField id="occurred_on" name="occurred_on" defaultValue={defaults.occurred_on} required />
      </div>

      {kind.requires_category && (
        <label className="grid gap-1.5">
          <span className="text-sm text-muted">항목</span>
          <select id="category_id" name="category_id" className="field" defaultValue={defaults.category_id ?? ""} required>
            <option value="" disabled>
              항목 선택
            </option>
            {options.map((c) => (
              <option key={c.id} value={c.id}>
                {categoryLabel(c.path)}
                {c.is_active ? "" : " (숨김)"}
              </option>
            ))}
          </select>
        </label>
      )}

      <label className="grid gap-1.5">
        <span className="text-sm text-muted">내용</span>
        <input id="description" name="description" className="field" defaultValue={defaults.description} placeholder="예: 4CM 모임 식사" required />
      </label>

      <label className="grid gap-1.5">
        <span className="text-sm text-muted">금액 (원)</span>
        <input
          id="amount"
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
        <input id="memo" name="memo" className="field" defaultValue={defaults.memo ?? ""} placeholder="예: 영수증 1장 누락" />
      </label>

      {withReceipts && (
        <div className="grid gap-1.5">
          <span className="text-sm text-muted">영수증 (선택)</span>
          <ReceiptPicker files={files} onChange={setFiles} />
        </div>
      )}

      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}

      <div className="grid gap-2">
        <button
          type="submit"
          disabled={pending}
          className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:opacity-60"
        >
          {pending ? (progress ?? "저장 중…") : submitLabel}
        </button>
        {showSaveAndContinue && (
          <button
            type="submit"
            name="again"
            value="1"
            disabled={pending}
            className="rounded-[10px] border border-line bg-surface px-4 py-3 font-semibold disabled:opacity-60"
          >
            저장하고 계속 입력
          </button>
        )}
      </div>
    </form>
  );
}
