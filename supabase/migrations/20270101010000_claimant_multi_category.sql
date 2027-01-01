-- =====================================================================
-- 청구자에게 청구 가능 항목을 여러 개 한 번에 지정하기 (안 A)
--
--   - public.set_claimant_categories(장부, 구성원, 항목 목록): 한 구성원의 청구 항목 지정을
--     넘겨받은 목록과 똑같이 맞춘다. 새로 체크한 항목은 추가, 체크를 푼 항목은 삭제,
--     조회 범위가 달라진 항목은 변경을 한 번에(하나의 트랜잭션) 처리한다.
--     중간에 실패하면 전부 취소된다.
--   - 항목 목록의 각 원소는 {"category_id": "...", "view_scope": "own" | "category"} 이고,
--     view_scope 가 없으면 'own'(본인 청구만)으로 본다. 지금 화면(안 A)은 항상 'own' 으로
--     보내지만, 나중에 항목마다 조회 범위를 고르는 화면(안 B)에서도 같은 함수를 쓸 수 있다.
--   - 상위 항목이 목록에 있으면 그 하위 항목은 상위 항목에 포함되므로 따로 저장하지 않는다.
--   - 함수는 만든 사람의 권한으로 실행되므로(security definer) 권한 검사는 함수 안에서 한다.
--     해당 장부의 회계담당 또는 전체 관리자만 호출할 수 있다.
--   - 기존 지정 중 조회 범위가 '항목 전체 거래'(category)인 것은 '본인 청구만'(own)으로 바꾼다.
--     화면에서 조회 범위 선택을 숨기므로, 실제로 적용되는 권한을 화면에 보이는 것과 맞추기 위해서다.
--     view_scope 칸과 claim_view_scope 열거형은 나중 확장을 위해 그대로 둔다.
-- =====================================================================

create or replace function public.set_claimant_categories(
  p_ledger_id uuid,
  p_user_id uuid,
  p_items jsonb
)
returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare
  v_item jsonb;
  v_category uuid;
  v_scope_text text;
  v_scope public.claim_view_scope;
  v_added int := 0;
  v_removed int := 0;
  v_changed int := 0;
  v_merged int := 0;
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다';
  end if;

  if not public.is_treasurer(p_ledger_id) then
    raise exception '청구 항목은 해당 장부의 회계담당 또는 전체 관리자만 지정할 수 있습니다';
  end if;

  if not exists (
    select 1 from public.ledger_members
    where ledger_id = p_ledger_id and user_id = p_user_id
  ) then
    raise exception '이 장부의 구성원에게만 청구 항목을 지정할 수 있습니다';
  end if;

  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception '청구 항목 목록의 형식이 올바르지 않습니다';
  end if;

  -- 같은 구성원을 동시에 저장해도 차례로 처리되도록 구성원 줄을 잠근다.
  perform 1 from public.ledger_members
  where ledger_id = p_ledger_id and user_id = p_user_id
  for update;

  drop table if exists pg_temp.tmp_claimant_items;
  create temp table tmp_claimant_items (
    category_id uuid primary key,
    view_scope public.claim_view_scope not null
  ) on commit drop;

  for v_item in select value from jsonb_array_elements(p_items) loop
    if jsonb_typeof(v_item) <> 'object' or coalesce(v_item ->> 'category_id', '') = '' then
      raise exception '청구 항목 목록의 형식이 올바르지 않습니다';
    end if;
    begin
      v_category := (v_item ->> 'category_id')::uuid;
    exception when invalid_text_representation then
      raise exception '청구 항목 목록의 형식이 올바르지 않습니다';
    end;

    v_scope_text := coalesce(v_item ->> 'view_scope', 'own');
    if v_scope_text not in ('own', 'category') then
      raise exception '조회 범위는 본인 청구만 또는 항목 전체 거래만 고를 수 있습니다';
    end if;
    v_scope := v_scope_text::public.claim_view_scope;

    if not exists (
      select 1 from public.categories
      where id = v_category and ledger_id = p_ledger_id
    ) then
      raise exception '이 장부에 없는 항목은 지정할 수 없습니다';
    end if;

    if exists (select 1 from pg_temp.tmp_claimant_items where category_id = v_category) then
      raise exception '같은 항목이 두 번 들어 있습니다';
    end if;

    -- 숨긴 항목은 이미 지정돼 있을 때만 그대로 둘 수 있고, 새로 지정할 수는 없다.
    if not exists (select 1 from public.categories where id = v_category and is_active)
       and not exists (
         select 1 from public.category_claimants
         where ledger_id = p_ledger_id and user_id = p_user_id and category_id = v_category
       ) then
      raise exception '숨긴 항목은 새로 지정할 수 없습니다';
    end if;

    insert into pg_temp.tmp_claimant_items (category_id, view_scope) values (v_category, v_scope);
  end loop;

  -- 상위 항목(또는 그보다 위 항목)이 함께 선택된 항목은 상위에 포함되므로 뺀다.
  delete from pg_temp.tmp_claimant_items t
  where exists (
    with recursive ancestors as (
      select c.parent_id as id from public.categories c where c.id = t.category_id
      union all
      select c.parent_id from public.categories c join ancestors a on c.id = a.id
    )
    select 1
    from ancestors a
    join pg_temp.tmp_claimant_items p on p.category_id = a.id
  );

  -- 목록에서 빠지는 기존 지정 중, 선택된 상위 항목에 포함되어 빠지는 것은 '합쳐짐'으로 따로 센다.
  -- (청구 권한은 상위 항목을 통해 그대로 유지되므로 화면에서 '해제'로 세지 않기 위해서다.)
  select count(*) into v_merged
  from public.category_claimants cc
  where cc.ledger_id = p_ledger_id
    and cc.user_id = p_user_id
    and not exists (select 1 from pg_temp.tmp_claimant_items t where t.category_id = cc.category_id)
    and exists (
      with recursive ancestors as (
        select c.parent_id as id from public.categories c where c.id = cc.category_id
        union all
        select c.parent_id from public.categories c join ancestors a on c.id = a.id
      )
      select 1
      from ancestors a
      join pg_temp.tmp_claimant_items p on p.category_id = a.id
    );

  -- 목록에 없는 기존 지정 삭제
  delete from public.category_claimants cc
  where cc.ledger_id = p_ledger_id
    and cc.user_id = p_user_id
    and not exists (select 1 from pg_temp.tmp_claimant_items t where t.category_id = cc.category_id);
  get diagnostics v_removed = row_count;
  v_removed := v_removed - v_merged;

  -- 조회 범위가 달라진 기존 지정 변경
  update public.category_claimants cc
  set view_scope = t.view_scope
  from pg_temp.tmp_claimant_items t
  where cc.ledger_id = p_ledger_id
    and cc.user_id = p_user_id
    and cc.category_id = t.category_id
    and cc.view_scope <> t.view_scope;
  get diagnostics v_changed = row_count;

  -- 새로 체크한 항목 추가
  insert into public.category_claimants (ledger_id, category_id, user_id, view_scope)
  select p_ledger_id, t.category_id, p_user_id, t.view_scope
  from pg_temp.tmp_claimant_items t
  where not exists (
    select 1 from public.category_claimants cc
    where cc.ledger_id = p_ledger_id and cc.user_id = p_user_id and cc.category_id = t.category_id
  );
  get diagnostics v_added = row_count;

  drop table pg_temp.tmp_claimant_items;

  return jsonb_build_object('added', v_added, 'removed', v_removed, 'changed', v_changed, 'merged', v_merged);
end;
$$;

revoke execute on function public.set_claimant_categories(uuid, uuid, jsonb) from public, anon;
grant execute on function public.set_claimant_categories(uuid, uuid, jsonb) to authenticated;

-- 화면에서 조회 범위 선택을 숨기므로, 실제로 적용되는 권한을 화면에 보이는 것(본인 청구만)과 맞춘다.
update public.category_claimants set view_scope = 'own' where view_scope = 'category';
