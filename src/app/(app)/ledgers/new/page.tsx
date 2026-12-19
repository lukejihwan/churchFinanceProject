import { redirect } from "next/navigation";
import { getLedgerContext } from "@/lib/ledger";
import { NewLedgerForm } from "./new-ledger-form";

export default async function NewLedgerPage() {
  const ctx = await getLedgerContext();
  if (!ctx.canCreateLedger) redirect("/");

  return (
    <main className="grid gap-4 px-4 pt-4">
      <div className="grid gap-1">
        <h1 className="text-lg font-bold">새 장부 만들기</h1>
        <p className="text-sm text-muted">
          부서별 장부를 새로 만듭니다. 만든 뒤에는 새 장부로 바로 이동하며, 항목과 구성원은 새 장부에서 추가할 수 있습니다.
        </p>
      </div>
      <NewLedgerForm />
    </main>
  );
}
