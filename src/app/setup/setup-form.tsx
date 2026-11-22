"use client";

import { useKeepFormSubmit } from "@/lib/use-keep-form";
import { useActionState } from "react";
import { runSetup, type SetupState } from "./actions";

export function SetupForm() {
  const [state, action, pending] = useActionState<SetupState, FormData>(runSetup, {});
  const onSubmit = useKeepFormSubmit(action);
  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-4">
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">장부 이름</span>
        <input id="ledger_name" name="ledger_name" className="field" placeholder="예: 시심나" required />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">관리자 이름 (로그인 아이디)</span>
        <input id="name" name="name" className="field" autoComplete="username" required />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">관리자 비밀번호</span>
        <input id="password" name="password" type="password" className="field" autoComplete="new-password" required />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">설정 코드 (Vercel에 넣은 SETUP_CODE)</span>
        <input id="setup_code" name="setup_code" type="password" className="field" required />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:opacity-60">
        {pending ? "만드는 중…" : "장부와 관리자 만들기"}
      </button>
    </form>
  );
}
