import Link from "next/link";
import { createClient } from "@/lib/supabase/server";
import { ROLE_LABELS, type Role, requireTreasurerPage } from "@/lib/ledger";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { AddMemberForm } from "./add-member-form";
import { RESET_PASSWORD } from "@/lib/names";
import { changeRole, removeMember, renameMember, resetMemberPassword } from "./actions";

type MemberRow = {
  id: string;
  user_id: string;
  role: "treasurer" | "member";
  profiles: { name: string } | null;
};

export default async function MembersPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { error, ok } = await searchParams;
  const ctx = await requireTreasurerPage();
  const supabase = await createClient();
  const { data, error: loadError } = await supabase
    .from("ledger_members")
    .select("id, user_id, role, profiles(name)")
    .eq("ledger_id", ctx.ledgerId)
    .order("joined_at");
  if (loadError) throw loadError;
  const { data: claimantRows } = await supabase
    .from("category_claimants")
    .select("user_id")
    .eq("ledger_id", ctx.ledgerId);
  const claimCount = new Map<string, number>();
  for (const c of claimantRows ?? []) claimCount.set(c.user_id, (claimCount.get(c.user_id) ?? 0) + 1);

  const members = ((data ?? []) as unknown as MemberRow[]).sort((a, b) =>
    a.role === b.role ? (a.profiles?.name ?? "").localeCompare(b.profiles?.name ?? "", "ko") : a.role === "treasurer" ? -1 : 1,
  );
  const treasurerCount = members.filter((m) => m.role === "treasurer").length;

  return (
    <main className="grid gap-5 px-4 pt-4">
      <div className="grid gap-1">
        <h1 className="text-lg font-bold">구성원</h1>
        <p className="text-sm text-muted">
          {ctx.ledgerName} 부서의 회계담당과 입력자입니다. 회계담당은 부서마다 한 명 이상 있어야 합니다.
        </p>
        {!ctx.isSuperAdmin && (
          <p className="text-sm text-muted">
            비밀번호를 잊어버린 구성원은 전체 관리자에게 초기화를 요청하세요.
          </p>
        )}
      </div>

      {error && (
        <p role="alert" className="rounded-[10px] border border-danger/40 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      {ok && !error && (
        <p role="status" className="rounded-[10px] bg-accent-soft px-3 py-2 text-sm text-accent">
          {ok}
        </p>
      )}

      <ul className="divide-y divide-line overflow-hidden rounded-xl bg-surface">
        {members.map((m) => {
          const isMe = m.user_id === ctx.userId;
          const lastTreasurer = m.role === "treasurer" && treasurerCount <= 1;
          const nextRole = m.role === "treasurer" ? "member" : "treasurer";
          return (
            <li key={m.id} className="grid gap-2 px-3 py-3">
              <div className="flex items-center justify-between gap-3">
                <span className="min-w-0 truncate font-medium">
                  {m.profiles?.name ?? "(이름 없음)"}
                  {isMe && <span className="ml-1 text-xs text-muted">(나)</span>}
                </span>
                <span
                  className={`shrink-0 rounded-full px-2 py-0.5 text-xs ${
                    m.role === "treasurer" ? "bg-accent-soft text-accent" : "border border-line text-muted"
                  }`}
                >
                  {ROLE_LABELS[m.role as Role]}
                </span>
              </div>
              {m.role === "member" && (
                <Link href={`/members/${m.id}`} className="flex items-center justify-between rounded-[10px] bg-bg px-3 py-2 text-sm">
                  <span>
                    청구 항목{" "}
                    <b className={claimCount.get(m.user_id) ? "text-accent" : "text-danger"}>
                      {claimCount.get(m.user_id) ?? 0}개
                    </b>
                    {!claimCount.get(m.user_id) && <span className="text-muted"> · 지정해야 청구할 수 있어요</span>}
                  </span>
                  <span aria-hidden="true" className="text-muted">
                    ›
                  </span>
                </Link>
              )}
              <div className="flex flex-wrap gap-4 text-sm">
                {!(lastTreasurer && !ctx.isSuperAdmin) && (
                  <form action={changeRole}>
                    <input type="hidden" name="member_id" value={m.id} />
                    <input type="hidden" name="role" value={nextRole} />
                    <ConfirmSubmit
                      label={nextRole === "treasurer" ? "회계담당으로 지정" : "입력자로 바꾸기"}
                      confirm={
                        isMe && nextRole === "member"
                          ? "내 역할을 입력자로 바꾸면 장부와 구성원 관리를 더 이상 할 수 없습니다. 바꿀까요?"
                          : undefined
                      }
                    />
                  </form>
                )}
                {!isMe && !(lastTreasurer && !ctx.isSuperAdmin) && (
                  <form action={removeMember}>
                    <input type="hidden" name="member_id" value={m.id} />
                    <ConfirmSubmit
                      label="부서에서 제외"
                      danger
                      confirm={`${m.profiles?.name ?? "이 사람"}을(를) 부서에서 제외할까요? 계정과 지금까지의 기록은 남고, 청구 항목 지정은 해제됩니다.`}
                    />
                  </form>
                )}
                {!isMe && ctx.isSuperAdmin && (
                  <form action={resetMemberPassword}>
                    <input type="hidden" name="member_id" value={m.id} />
                    <ConfirmSubmit
                      label="비밀번호 초기화"
                      confirm={`${m.profiles?.name ?? "이 사람"}의 비밀번호를 ${RESET_PASSWORD}(으)로 초기화할까요?`}
                    />
                  </form>
                )}
                {lastTreasurer && !ctx.isSuperAdmin && (
                  <span className="text-xs text-muted">마지막 회계담당이라 바꾸거나 제외할 수 없습니다</span>
                )}
              </div>
              {!isMe && (
                <details className="text-sm">
                  <summary className="cursor-pointer text-muted">이름 변경</summary>
                  <form action={renameMember} className="mt-2 flex gap-2">
                    <input type="hidden" name="member_id" value={m.id} />
                    <input
                      id={`rename-member-${m.id}`}
                      name="name"
                      aria-label="새 이름"
                      className="field"
                      defaultValue={m.profiles?.name ?? ""}
                      autoComplete="off"
                      required
                    />
                    <button type="submit" className="shrink-0 rounded-[10px] border border-line bg-surface px-3">
                      변경
                    </button>
                  </form>
                </details>
              )}
            </li>
          );
        })}
      </ul>

      <AddMemberForm />
    </main>
  );
}
