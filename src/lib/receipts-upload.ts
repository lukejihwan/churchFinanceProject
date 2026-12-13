"use client";

import { createClient } from "@/lib/supabase/client";

export const RECEIPT_ACCEPT = "image/*,application/pdf";
const MAX_SIDE = 1600;
const MAX_BYTES = 10 * 1024 * 1024;

// 사진은 긴 변 1600px JPEG 로 줄인다. 줄일 수 없는 파일(PDF, 해석 못 하는 형식)은 그대로 올린다.
async function shrink(file: File): Promise<{ blob: Blob; type: string; ext: string }> {
  const ext = (file.name.split(".").pop() || "bin").toLowerCase();
  if (!file.type.startsWith("image/") || file.type === "image/gif") {
    return { blob: file, type: file.type || "application/octet-stream", ext };
  }
  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.82));
    if (blob) return { blob, type: "image/jpeg", ext: "jpg" };
  } catch {
    // 브라우저가 해석하지 못하는 형식(예: 일부 기기의 HEIC)은 원본을 올린다
  }
  return { blob: file, type: file.type, ext };
}

// 영수증 여러 장을 저장소에 올리고 영수증 기록을 만든다. 실패한 파일 이름 목록을 돌려준다.
export async function uploadReceipts(
  ledgerId: string,
  transactionId: string,
  files: File[],
  onProgress?: (done: number, total: number) => void,
): Promise<string[]> {
  const supabase = createClient();
  const failed: string[] = [];
  for (let i = 0; i < files.length; i++) {
    const file = files[i];
    onProgress?.(i, files.length);
    try {
      const { blob, type, ext } = await shrink(file);
      if (blob.size > MAX_BYTES) throw new Error("10MB를 넘습니다");
      const path = `${ledgerId}/${transactionId}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("receipts")
        .upload(path, blob, { contentType: type, upsert: false });
      if (uploadError) throw uploadError;
      const { error: rowError } = await supabase.from("receipts").insert({
        transaction_id: transactionId,
        storage_path: path,
        file_name: file.name,
        content_type: type,
        size_bytes: blob.size,
      });
      if (rowError) {
        await supabase.storage.from("receipts").remove([path]);
        throw rowError;
      }
    } catch (e) {
      failed.push(`${file.name} (${e instanceof Error ? e.message : String(e)})`);
    }
  }
  onProgress?.(files.length, files.length);
  return failed;
}
