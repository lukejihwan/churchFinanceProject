"use client";

import { useRef } from "react";
import { RECEIPT_ACCEPT } from "@/lib/receipts-upload";

// 영수증 파일 고르기: 사진 찍기/앨범/파일. 고른 파일 목록을 보여주고 하나씩 뺄 수 있다.
export function ReceiptPicker({ files, onChange }: { files: File[]; onChange: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="grid gap-2">
      <input
        ref={inputRef}
        id="receipt-files"
        type="file"
        accept={RECEIPT_ACCEPT}
        multiple
        className="sr-only"
        onChange={(e) => {
          const picked = Array.from(e.target.files ?? []);
          onChange([...files, ...picked]);
          e.target.value = "";
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="rounded-[10px] border border-dashed border-accent bg-accent-soft px-4 py-3 font-semibold text-accent"
      >
        + 영수증 사진·파일 추가
      </button>
      {files.length > 0 && (
        <ul className="grid gap-1 text-sm">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between gap-2 rounded-lg bg-bg px-3 py-2">
              <span className="min-w-0 truncate">
                <span className="mr-1 rounded bg-surface px-1.5 py-0.5 text-xs text-muted">{f.type === "application/pdf" ? "PDF" : "사진"}</span>
                {f.name}
              </span>
              <button
                type="button"
                onClick={() => onChange(files.filter((_, j) => j !== i))}
                className="shrink-0 text-muted underline underline-offset-2"
                aria-label={`${f.name} 빼기`}
              >
                빼기
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
