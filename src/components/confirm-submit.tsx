"use client";

import { useState } from "react";

// 폼 제출 버튼. confirm 문구가 있으면 화면 안에서 한 번 더 확인한다(브라우저 확인창은 쓰지 않음).
export function ConfirmSubmit({ label, confirm, danger }: { label: string; confirm?: string; danger?: boolean }) {
  const [asking, setAsking] = useState(false);
  const linkClass = `underline underline-offset-2 ${danger ? "text-danger" : ""}`;

  if (!confirm) {
    return (
      <button type="submit" className={linkClass}>
        {label}
      </button>
    );
  }
  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={linkClass}>
        {label}
      </button>
    );
  }
  return (
    <span className="grid gap-2 rounded-[10px] border border-line p-2">
      <span className="text-sm">{confirm}</span>
      <span className="flex gap-2">
        <button type="button" onClick={() => setAsking(false)} className="rounded-lg border border-line px-3 py-1">
          취소
        </button>
        <button
          type="submit"
          className={`rounded-lg px-3 py-1 font-semibold text-white ${danger ? "bg-danger" : "bg-accent"}`}
        >
          {label}
        </button>
      </span>
    </span>
  );
}
