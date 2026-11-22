"use client";

import { useKeepFormSubmit } from "@/lib/use-keep-form";
import { useActionState } from "react";
import { login, type LoginState } from "./actions";

export function LoginForm() {
  const [state, action, pending] = useActionState<LoginState, FormData>(login, {});
  const onSubmit = useKeepFormSubmit(action);
  return (
    <form action={action} onSubmit={onSubmit} className="grid gap-4">
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">이름</span>
        <input
          id="name"
          name="name"
          className="field"
          autoComplete="username"
          defaultValue={state.name}
          required
        />
      </label>
      <label className="grid gap-1.5">
        <span className="text-sm text-muted">비밀번호</span>
        <input
          id="password"
          name="password"
          type="password"
          className="field"
          autoComplete="current-password"
          required
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <button
        type="submit"
        disabled={pending}
        className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:opacity-60"
      >
        {pending ? "로그인 중…" : "로그인"}
      </button>
    </form>
  );
}
