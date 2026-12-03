"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, newLoginEmail } from "@/lib/supabase/admin";
import { toAuthPassword } from "@/lib/auth";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";

export type AddMemberState = {
  error?: string;
  created?: { name: string; password: string; role: string };
};

async function requireTreasurer() {
  const ctx = await getLedgerContext();
  if (!isTreasurer(ctx.role)) redirect("/");
  return ctx;
}

function done(params: { error?: string; ok?: string }): never {
  redirect(`/members?${new URLSearchParams(params as Record<string, string>).toString()}`);
}

function parseRole(value: FormDataEntryValue | null): "treasurer" | "member" | null {
  return value === "treasurer" || value === "member" ? value : null;
}

// 계정 만들기 + 이 부서 구성원으로 등록
// - 계정(로그인) 생성은 관리 키가 필요해서 서버의 관리 클라이언트로 한다.
// - 부서 등록은 로그인한 회계담당 권한으로 해서 DB 권한 규칙(자기 부서만)이 그대로 적용된다.
export async function addMember(_prev: AddMemberState, formData: FormData): Promise<AddMemberState> {
  const ctx = await requireTreasurer();
  const name = String(formData.get("name") ?? "").trim();
  const password = String(formData.get("password") ?? "").trim() || "1111";
  const role = parseRole(formData.get("role"));
  if (!name) return { error: "이름을 입력하세요." };
  if (name.includes("@")) return { error: "이름에는 @를 쓸 수 없습니다." };
  if (!role) return { error: "역할을 고르세요." };

  const admin = createAdminClient();
  const { data: existing, error: lookupError } = await admin.rpc("resolve_login_email", { p_name: name });
  if (lookupError) return { error: `계정을 확인하지 못했습니다: ${lookupError.message}` };
  if (existing) {
    return { error: `'${name}' 이름의 계정이 이미 있습니다. 동명이인이면 '${name}2'처럼 구분해 주세요.` };
  }

  const { data: created, error: userError } = await admin.auth.admin.createUser({
    email: newLoginEmail(),
    password: toAuthPassword(password),
    email_confirm: true,
    user_metadata: { name },
  });
  if (userError || !created.user) {
    return { error: `계정을 만들지 못했습니다: ${userError?.message}` };
  }

  const supabase = await createClient();
  const { error: memberError } = await supabase
    .from("ledger_members")
    .insert({ ledger_id: ctx.ledgerId, user_id: created.user.id, role });
  if (memberError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: `부서에 등록하지 못했습니다: ${memberError.message}` };
  }

  revalidatePath("/members");
  return { created: { name, password, role: role === "treasurer" ? "회계담당" : "입력자" } };
}

export async function changeRole(formData: FormData) {
  const ctx = await requireTreasurer();
  const memberId = String(formData.get("member_id"));
  const role = parseRole(formData.get("role"));
  if (!role) done({ error: "역할을 고르세요." });

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ledger_members")
    .update({ role })
    .eq("id", memberId)
    .eq("ledger_id", ctx.ledgerId)
    .select("id");
  if (error) done({ error: error.message });
  if (!data?.length) done({ error: "구성원을 찾을 수 없습니다." });
  revalidatePath("/members");
  done({ ok: role === "treasurer" ? "회계담당으로 지정했습니다." : "입력자로 바꿨습니다." });
}

// 부서에서 제외: 계정과 기록은 남기고 소속만 뺀다(그 부서의 청구 항목 지정도 함께 해제).
export async function removeMember(formData: FormData) {
  const ctx = await requireTreasurer();
  const memberId = String(formData.get("member_id"));

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ledger_members")
    .delete()
    .eq("id", memberId)
    .eq("ledger_id", ctx.ledgerId)
    .select("id");
  if (error) done({ error: error.message });
  if (!data?.length) done({ error: "구성원을 찾을 수 없습니다." });
  revalidatePath("/members");
  done({ ok: "부서에서 제외했습니다. 계정과 기록은 남아 있습니다." });
}
