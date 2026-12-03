import { logout } from "@/app/login/actions";

export default function NoLedgerPage() {
  return (
    <main className="mx-auto grid min-h-dvh max-w-sm content-center gap-4 px-4 py-10">
      <h1 className="text-xl font-bold">소속된 부서가 없습니다</h1>
      <p className="text-muted">
        부서에서 제외되었거나 아직 등록되지 않았습니다. 부서 회계담당이나 관리자에게 등록을 요청하세요.
      </p>
      <form action={logout}>
        <button type="submit" className="rounded-[10px] border border-line bg-surface px-4 py-3 font-semibold">
          로그아웃
        </button>
      </form>
    </main>
  );
}
