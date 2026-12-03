"use client";

import { useActionState } from "react";
import { useKeepFormSubmit } from "@/lib/use-keep-form";
import { addMember, type AddMemberState } from "./actions";

export function AddMemberForm() {
  const [state, action, pending] = useActionState<AddMemberState, FormData>(addMember, {});
  const onSubmit = useKeepFormSubmit(action);

  return (
    <div className="grid gap-3 rounded-xl bg-surface p-3">
      <h2 className="font-semibold">구성원 추가</h2>
      {state.created && (
        <div role="status" className="grid gap-1 rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          <p className="font-semibold">계정을 만들었습니다. 아래 내용을 본인에게 전달하세요.</p>
          <p className="num">
            이름: <b>{state.created.name}</b> · 비밀번호: <b>{state.created.password}</b> · 역할: {state.created.role}
          </p>
          <p className="text-xs">처음 로그인한 뒤 비밀번호를 바꾸도록 안내해 주세요.</p>
        </div>
      )}
      {/* 계정을 만든 뒤에는 key 를 바꿔 입력칸을 비운다 */}
      <form key={state.created?.name ?? "new"} action={action} onSubmit={onSubmit} className="grid gap-3">
        <label className="grid gap-1.5">
          <span className="text-sm text-muted">이름 (로그인 아이디)</span>
          <input id="member-name" name="name" className="field" placeholder="예: 김수연" autoComplete="off" required />
        </label>
        <label className="grid gap-1.5">
          <span className="text-sm text-muted">초기 비밀번호</span>
          <input id="member-password" name="password" className="field num" defaultValue="1111" autoComplete="off" required />
        </label>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 text-sm text-muted">역할</legend>
          <div className="grid grid-cols-2 gap-2">
            {[
              { value: "member", label: "입력자", hint: "지정받은 항목에 청구" },
              { value: "treasurer", label: "회계담당", hint: "장부 전체 관리" },
            ].map((r) => (
              <label key={r.value} className="cursor-pointer">
                <input type="radio" name="role" value={r.value} defaultChecked={r.value === "member"} className="peer sr-only" />
                <span className="grid rounded-[10px] border border-line bg-surface px-3 py-2 peer-checked:border-accent peer-checked:bg-accent-soft peer-focus-visible:outline-2 peer-focus-visible:outline-accent">
                  <span className="font-semibold">{r.label}</span>
                  <span className="text-xs text-muted">{r.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
        {state.error && (
          <p role="alert" className="text-sm text-danger">
            {state.error}
          </p>
        )}
        <button type="submit" disabled={pending} className="rounded-[10px] bg-accent px-4 py-3 font-semibold text-accent-fg disabled:opacity-60">
          {pending ? "만드는 중…" : "계정 만들기"}
        </button>
      </form>
    </div>
  );
}
