"use client";

import { useActionState } from "react";
import { useKeepFormSubmit } from "@/lib/use-keep-form";
import { changeMyName, changeMyPassword, type AccountState } from "./actions";

function Message({ state }: { state: AccountState }) {
  if (state.error)
    return (
      <p role="alert" className="text-sm text-danger">
        {state.error}
      </p>
    );
  if (state.ok)
    return (
      <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
        {state.ok}
      </p>
    );
  return null;
}

export function NameForm({ name }: { name: string }) {
  const [state, action, pending] = useActionState<AccountState, FormData>(changeMyName, {});
  const onSubmit = useKeepFormSubmit(action);
  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-3 rounded-xl bg-surface p-3">
      <h2 className="font-semibold">이름 (로그인 아이디)</h2>
      <input id="my-name" name="name" className="field" defaultValue={name} autoComplete="off" required />
      <Message state={state} />
      <button type="submit" disabled={pending} className="rounded-[10px] border border-line bg-surface px-4 py-2.5 font-semibold disabled:opacity-60">
        {pending ? "바꾸는 중…" : "이름 바꾸기"}
      </button>
    </form>
  );
}

export function PasswordForm() {
  const [state, action, pending] = useActionState<AccountState, FormData>(changeMyPassword, {});
  const onSubmit = useKeepFormSubmit(action);
  return (
    // 성공하면 key 가 바뀌어 입력칸이 비워진다
    <form key={state.ok ?? "pw"} action={action} onSubmit={onSubmit} className="grid gap-3 rounded-xl bg-surface p-3">
      <h2 className="font-semibold">비밀번호 바꾸기</h2>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">현재 비밀번호</span>
        <input id="pw-current" name="current" type="password" className="field" autoComplete="current-password" required />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">새 비밀번호 (4자 이상)</span>
        <input id="pw-next" name="next" type="password" className="field" autoComplete="new-password" required />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">새 비밀번호 확인</span>
        <input id="pw-confirm" name="confirm" type="password" className="field" autoComplete="new-password" required />
      </label>
      <Message state={state} />
      <button type="submit" disabled={pending} className="rounded-[10px] bg-accent px-4 py-2.5 font-semibold text-accent-fg disabled:opacity-60">
        {pending ? "바꾸는 중…" : "비밀번호 바꾸기"}
      </button>
    </form>
  );
}
