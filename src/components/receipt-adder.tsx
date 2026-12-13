"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { uploadReceipts } from "@/lib/receipts-upload";
import { ReceiptPicker } from "@/components/receipt-picker";

// 이미 저장된 청구에 영수증을 더 올린다
export function ReceiptAdder({ ledgerId, transactionId }: { ledgerId: string; transactionId: string }) {
  const router = useRouter();
  const [files, setFiles] = useState<File[]>([]);
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<{ error?: string; progress?: string }>({});

  return (
    <div className="grid gap-2">
      <ReceiptPicker files={files} onChange={setFiles} />
      {files.length > 0 && (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            startTransition(async () => {
              const failed = await uploadReceipts(ledgerId, transactionId, files, (done, total) =>
                setMessage({ progress: `올리는 중… (${Math.min(done + 1, total)}/${total})` }),
              );
              setFiles([]);
              setMessage(failed.length ? { error: `올리지 못한 파일: ${failed.join(", ")}` } : {});
              router.refresh();
            })
          }
          className="rounded-[10px] bg-accent px-4 py-2.5 font-semibold text-accent-fg disabled:opacity-60"
        >
          {pending ? (message.progress ?? "올리는 중…") : `영수증 ${files.length}장 올리기`}
        </button>
      )}
      {message.error && (
        <p role="alert" className="text-sm text-danger">
          {message.error}
        </p>
      )}
    </div>
  );
}
