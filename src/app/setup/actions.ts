"use server";

import { redirect } from "next/navigation";
import { createAdminClient, newLoginEmail } from "@/lib/supabase/admin";
import { toAuthPassword } from "@/lib/auth";

export type SetupState = { error?: string };

export async function isSetupDone(): Promise<boolean> {
  const admin = createAdminClient();
  const { count, error } = await admin.from("ledgers").select("id", { count: "exact", head: true });
  if (error) throw new Error(`DB에 연결하지 못했습니다: ${error.message}`);
  return (count ?? 0) > 0;
}

// 최초 1회: 장부와 관리자 계정을 만든다. 장부가 하나라도 있으면 동작하지 않는다.
export async function runSetup(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const expected = process.env.SETUP_CODE;
  if (!expected) return { error: "SETUP_CODE 환경변수가 설정되지 않았습니다." };
  if (String(formData.get("setup_code") ?? "") !== expected) {
    return { error: "설정 코드가 맞지 않습니다." };
  }
  if (await isSetupDone()) return { error: "이미 설정이 끝났습니다. 로그인하세요." };

  const ledgerName = String(formData.get("ledger_name") ?? "").trim();
  const name = String(formData.get("name") ?? "").trim();
  const password = String(formData.get("password") ?? "");
  if (!ledgerName || !name || !password) return { error: "모든 칸을 입력하세요." };

  const admin = createAdminClient();
  const { data: created, error: userError } = await admin.auth.admin.createUser({
    email: newLoginEmail(),
    password: toAuthPassword(password),
    email_confirm: true,
    user_metadata: { name },
  });
  if (userError || !created.user) {
    return { error: `관리자 계정을 만들지 못했습니다: ${userError?.message}` };
  }

  const { data: ledger, error: ledgerError } = await admin
    .from("ledgers")
    .insert({ name: ledgerName })
    .select("id")
    .single();
  if (ledgerError) {
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: `장부를 만들지 못했습니다: ${ledgerError.message}` };
  }

  // 처음 만든 사람은 전체 관리자이면서 이 부서의 회계담당이 된다.
  const { error: superError } = await admin.from("super_admins").insert({ user_id: created.user.id });
  const { error: memberError } = superError
    ? { error: superError }
    : await admin
        .from("ledger_members")
        .insert({ ledger_id: ledger.id, user_id: created.user.id, role: "treasurer" });
  if (memberError) {
    await admin.from("super_admins").delete().eq("user_id", created.user.id);
    await admin.from("ledgers").delete().eq("id", ledger.id);
    await admin.auth.admin.deleteUser(created.user.id);
    return { error: `관리자를 장부에 등록하지 못했습니다: ${memberError.message}` };
  }

  redirect("/login?setup=1");
}
