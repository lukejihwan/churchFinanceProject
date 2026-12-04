"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, newLoginEmail } from "@/lib/supabase/admin";
import { toAuthPassword } from "@/lib/auth";
import { getLedgerContext, isTreasurer } from "@/lib/ledger";
import { nameErrorMessage, RESET_PASSWORD, validateName } from "@/lib/names";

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
  const invalid = validateName(name);
  if (invalid) return { error: invalid };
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

// 이 부서의 구성원 행에서 사용자 ID 를 찾는다(로그인한 회계담당 권한으로 조회 → 다른 부서는 안 보임).
async function findMemberUser(memberId: string, ledgerId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("ledger_members")
    .select("user_id")
    .eq("id", memberId)
    .eq("ledger_id", ledgerId)
    .maybeSingle();
  return data?.user_id ?? null;
}

// 비밀번호를 1111로 초기화한다.
// 회계담당이 권한 밖의 계정을 넘겨받지 못하도록:
// - 전체 관리자의 비밀번호는 전체 관리자만 초기화할 수 있다.
// - 회계담당은 "자기가 회계담당인 부서에만" 속한 사람만 초기화할 수 있다.
export async function resetMemberPassword(formData: FormData) {
  const ctx = await requireTreasurer();
  const targetId = await findMemberUser(String(formData.get("member_id")), ctx.ledgerId);
  if (!targetId) done({ error: "구성원을 찾을 수 없습니다." });
  if (targetId === ctx.userId) done({ error: "내 비밀번호는 이름을 눌러 '내 계정'에서 바꾸세요." });

  const admin = createAdminClient();
  if (!ctx.isSuperAdmin) {
    const [{ data: targetSuper }, { data: targetLedgers }, { data: myLedgers }] = await Promise.all([
      admin.from("super_admins").select("user_id").eq("user_id", targetId).maybeSingle(),
      admin.from("ledger_members").select("ledger_id").eq("user_id", targetId),
      admin.from("ledger_members").select("ledger_id").eq("user_id", ctx.userId).eq("role", "treasurer"),
    ]);
    if (targetSuper) done({ error: "전체 관리자의 비밀번호는 전체 관리자만 초기화할 수 있습니다." });
    const mine = new Set((myLedgers ?? []).map((m) => m.ledger_id));
    if ((targetLedgers ?? []).some((m) => !mine.has(m.ledger_id))) {
      done({ error: "다른 부서에도 소속된 사람이라 초기화할 수 없습니다. 전체 관리자에게 요청하세요." });
    }
  }

  const { error } = await admin.auth.admin.updateUserById(targetId, {
    password: toAuthPassword(RESET_PASSWORD),
  });
  if (error) done({ error: `초기화하지 못했습니다: ${error.message}` });
  done({ ok: `비밀번호를 ${RESET_PASSWORD}(으)로 초기화했습니다. 본인에게 알려 주세요.` });
}

// 같은 부서 사람의 이름(로그인 아이디) 변경. 권한은 DB 규칙(본인·회계담당·전체 관리자)이 다시 확인한다.
export async function renameMember(formData: FormData) {
  const ctx = await requireTreasurer();
  const targetId = await findMemberUser(String(formData.get("member_id")), ctx.ledgerId);
  if (!targetId) done({ error: "구성원을 찾을 수 없습니다." });
  const name = String(formData.get("name") ?? "").trim();
  const invalid = validateName(name);
  if (invalid) done({ error: invalid });

  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").update({ name }).eq("id", targetId).select("id");
  if (error) done({ error: nameErrorMessage(error.message) });
  if (!data?.length) done({ error: "이름을 바꿀 권한이 없습니다." });
  revalidatePath("/", "layout");
  done({ ok: `이름을 '${name}'(으)로 바꿨습니다. 다음 로그인부터 이 이름을 입력해야 합니다.` });
}
