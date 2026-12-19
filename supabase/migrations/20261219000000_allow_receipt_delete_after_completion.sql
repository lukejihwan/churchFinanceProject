-- =====================================================================
-- 승인·완료 후에도 영수증 삭제 허용
--
-- 결정 사항
--   - 청구 승인(1단계 이체 완료 포함) 후에도 청구자 본인과 회계담당이
--     영수증을 자유롭게 삭제할 수 있도록 기존 RLS 정책을 완화한다.
--   - 삭제된 거래(deleted_at is not null)의 영수증이나 남의 청구 영수증은
--     여전히 삭제할 수 없다.
-- =====================================================================

drop policy if exists "영수증 삭제 (승인 전)" on public.receipts;
create policy "영수증 삭제" on public.receipts
  for delete using (
    exists (
      select 1 from public.transactions t
      where t.id = transaction_id
        and t.deleted_at is null
        and (t.created_by = auth.uid() or public.is_treasurer(t.ledger_id))
    )
  );

do $do$
begin
  if to_regclass('storage.buckets') is null then
    raise notice 'storage 스키마가 없어 영수증 저장소 정책 변경을 건너뜁니다';
    return;
  end if;

  execute 'drop policy if exists "영수증 파일 지우기 (승인 전)" on storage.objects';
  execute $p$
    create policy "영수증 파일 지우기" on storage.objects
      for delete to authenticated
      using (
        bucket_id = 'receipts'
        and exists (
          select 1 from public.transactions t
          where t.id::text = (storage.foldername(name))[2]
            and t.deleted_at is null
            and (t.created_by = auth.uid() or public.is_treasurer(t.ledger_id))
        )
      )
  $p$;
end
$do$;
