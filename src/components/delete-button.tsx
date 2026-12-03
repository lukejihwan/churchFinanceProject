"use client";

import { useState, useTransition } from "react";

// 브라우저 확인창 대신 화면 안에서 한 번 더 확인한다.
export function DeleteButton({ action }: { action: () => Promise<string | undefined> }) {
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const [pending, startTransition] = useTransition();

  if (!confirming) {
    return (
      <button type="button" onClick={() => setConfirming(true)} className="py-2 text-sm text-danger underline underline-offset-2">
        이 거래 삭제
      </button>
    );
  }
  return (
    <div className="grid gap-2 rounded-[10px] border border-danger/40 p-3">
      <p className="text-sm">이 거래를 삭제할까요? 장부와 잔액에서 빠지고, 변경 이력에는 남습니다.</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => setConfirming(false)} className="rounded-[10px] border border-line px-3 py-2">
          취소
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              setError(await action());
            })
          }
          className="rounded-[10px] bg-danger px-3 py-2 font-semibold text-white disabled:opacity-60"
        >
          {pending ? "삭제 중…" : "삭제"}
        </button>
      </div>
    </div>
  );
}
