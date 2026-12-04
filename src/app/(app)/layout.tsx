import Link from "next/link";
import { getLedgerContext, isTreasurer, ROLE_LABELS } from "@/lib/ledger";
import { LedgerSwitcher } from "@/components/ledger-switcher";
import { logout } from "@/app/login/actions";
import { NavLinks } from "@/components/nav-links";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const ctx = await getLedgerContext();

  return (
    <div className="mx-auto min-h-dvh max-w-2xl pb-28">
      <header className="sticky top-0 z-10 border-b border-line bg-bg/95 backdrop-blur pt-[env(safe-area-inset-top)]">
        <div className="flex items-center justify-between gap-3 px-4 py-3">
          {ctx.ledgers.length > 1 ? (
            <LedgerSwitcher ledgers={ctx.ledgers} currentId={ctx.ledgerId} />
          ) : (
            <Link href="/" className="text-lg font-bold">
              {ctx.ledgerName} 장부
            </Link>
          )}
          <div className="flex items-center gap-3 text-sm text-muted">
            <Link href="/account" className="underline-offset-2 hover:underline" aria-label="내 계정">
              {ctx.userName}
              <span className="ml-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent">
                {ROLE_LABELS[ctx.role]}
              </span>
            </Link>
            <form action={logout}>
              <button type="submit" className="underline underline-offset-2">
                로그아웃
              </button>
            </form>
          </div>
        </div>
        {isTreasurer(ctx.role) && <NavLinks />}
      </header>

      {isTreasurer(ctx.role) ? (
        children
      ) : (
        <main className="grid gap-2 px-4 py-10">
          <h1 className="text-lg font-bold">준비 중입니다</h1>
          <p className="text-muted">
            청구 기능은 다음 업데이트에서 열립니다. 그때부터 지정받은 항목에 지출을 청구할 수 있어요.
          </p>
          <p className="text-muted">
            받은 비밀번호는{" "}
            <Link href="/account" className="text-accent underline underline-offset-2">
              내 계정
            </Link>
            에서 바꿀 수 있어요.
          </p>
        </main>
      )}
    </div>
  );
}
