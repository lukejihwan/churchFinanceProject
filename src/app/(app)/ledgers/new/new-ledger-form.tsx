"use client";

import Link from "next/link";
import { useActionState } from "react";
import { useKeepFormSubmit } from "@/lib/use-keep-form";
import { createLedger, type NewLedgerState } from "./actions";

const LEDGER_NAME_MAX = 50;

export function NewLedgerForm() {
  const [state, action, pending] = useActionState<NewLedgerState, FormData>(createLedger, {});
  const onSubmit = useKeepFormSubmit(action);
  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-4 rounded-xl bg-surface p-4">
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">장부 이름</span>
        <input
          id="name"
          name="name"
          className="field"
          placeholder="예: 청년부, 아동부"
          maxLength={LEDGER_NAME_MAX}
          autoComplete="off"
          required
          autoFocus
        />
      </label>
      {state.error && (
        <p role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="submit"
          disabled={pending}
          className="flex-1 rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:opacity-60"
        >
          {pending ? "만드는 중..." : "만들기"}
        </button>
        <Link
          href="/"
          className="flex items-center justify-center rounded-[10px] border border-line bg-surface px-4 py-3 text-muted"
        >
          취소
        </Link>
      </div>
    </form>
  );
}
