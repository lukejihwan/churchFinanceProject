-- =====================================================================
-- 역할 정리: 전체 관리자 / 회계담당 / 입력자
--
-- 요구사항
--   1. 전체 관리자는 모든 부서(장부)를 보고 수정할 수 있다. 여러 명 가능.
--   2. 회계담당은 부서별로 여러 명일 수 있다.
--   3. 회계담당은 자기 부서 장부만 본다. 다른 부서는 볼 수 없다.
--   4. 회계담당은 자기 부서의 회계담당·입력자를 지정·해제할 수 있다.
--      단, 부서의 마지막 회계담당은 해제할 수 없다.
--
-- 변경
--   - super_admins 테이블 추가 (전체 관리자)
--   - 부서별 'admin' 역할 폐지: 기존 admin 은 전체 관리자 + 그 부서 회계담당으로 전환
--   - 권한 헬퍼가 전체 관리자를 통과시키도록 변경 (기존 RLS 정책이 그대로 적용됨)
--   - 구성원 관리 권한을 admin → 회계담당으로 이동
-- =====================================================================

-- ---------------------------------------------------------------------
-- 전체 관리자
-- ---------------------------------------------------------------------
create table public.super_admins (
  user_id     uuid primary key references public.profiles (id) on delete cascade,
  created_at  timestamptz not null default now()
);

alter table public.super_admins enable row level security;

create function public.is_super_admin()
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.super_admins where user_id = auth.uid());
$$;

create policy "본인 여부 또는 전체 관리자 조회" on public.super_admins
  for select using (user_id = auth.uid() or public.is_super_admin());
create policy "전체 관리자만 전체 관리자 추가" on public.super_admins
  for insert with check (public.is_super_admin());
create policy "전체 관리자만 전체 관리자 해제" on public.super_admins
  for delete using (public.is_super_admin());

-- 전체 관리자가 0명이 되지 않게 막는다
create function public.super_admins_keep_one()
returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  -- 서버 관리 작업(service role, auth.uid() 없음)은 예외: 처음 설정 실패 시 되돌리기 등
  if auth.uid() is not null
     and not exists (select 1 from public.super_admins where user_id <> old.user_id) then
    raise exception '전체 관리자는 최소 한 명 있어야 합니다';
  end if;
  return old;
end;
$$;

create trigger super_admins_keep_one
  before delete on public.super_admins
  for each row execute function public.super_admins_keep_one();

-- ---------------------------------------------------------------------
-- 기존 부서별 admin → 전체 관리자 + 그 부서 회계담당
-- ---------------------------------------------------------------------
insert into public.super_admins (user_id)
select distinct user_id from public.ledger_members where role = 'admin'
on conflict do nothing;

update public.ledger_members set role = 'treasurer' where role = 'admin';

-- enum 값은 지울 수 없으므로 제약으로 막는다
alter table public.ledger_members
  add constraint ledger_members_no_admin_role check (role <> 'admin');

-- ---------------------------------------------------------------------
-- 권한 헬퍼: 전체 관리자는 모든 장부에서 통과
-- (RLS 정책, 트리거, 뷰가 모두 이 함수들을 쓰므로 여기만 바꾸면 전체에 적용된다)
-- ---------------------------------------------------------------------
create or replace function public.is_ledger_member(p_ledger_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_super_admin() or exists (
    select 1 from public.ledger_members
    where ledger_id = p_ledger_id and user_id = auth.uid()
  );
$$;

create or replace function public.is_treasurer(p_ledger_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_super_admin() or exists (
    select 1 from public.ledger_members
    where ledger_id = p_ledger_id and user_id = auth.uid() and role = 'treasurer'
  );
$$;

-- "구성원을 관리할 수 있는가" = 그 부서 회계담당 또는 전체 관리자
create or replace function public.is_ledger_admin(p_ledger_id uuid)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select public.is_treasurer(p_ledger_id);
$$;

-- ---------------------------------------------------------------------
-- 구성원 관리: 회계담당이 자기 부서 구성원을 지정·해제
-- (기존 정책은 is_ledger_admin 을 쓰므로 그대로 회계담당에게 열린다)
-- ---------------------------------------------------------------------
create function public.ledger_members_guard()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_ledger uuid := coalesce(old.ledger_id, new.ledger_id);
  v_removing_treasurer boolean;
begin
  if tg_op = 'UPDATE' and (new.ledger_id <> old.ledger_id or new.user_id <> old.user_id) then
    raise exception '부서나 사람은 바꿀 수 없습니다. 해제 후 다시 추가하세요';
  end if;

  v_removing_treasurer :=
    tg_op in ('UPDATE', 'DELETE') and old.role = 'treasurer'
    and (tg_op = 'DELETE' or new.role <> 'treasurer');

  -- 부서의 마지막 회계담당은 해제할 수 없다 (전체 관리자·관리 스크립트는 예외)
  if v_removing_treasurer
     and auth.uid() is not null
     and not public.is_super_admin()
     and not exists (
       select 1 from public.ledger_members
       where ledger_id = v_ledger and role = 'treasurer' and user_id <> old.user_id
     ) then
    raise exception '부서의 마지막 회계담당은 해제할 수 없습니다. 다른 회계담당을 먼저 지정하세요';
  end if;

  if tg_op = 'DELETE' then
    -- 구성원에서 빠지면 그 부서의 청구자 지정도 함께 해제
    delete from public.category_claimants where ledger_id = old.ledger_id and user_id = old.user_id;
    return old;
  end if;
  return new;
end;
$$;

create trigger ledger_members_guard
  before insert or update or delete on public.ledger_members
  for each row execute function public.ledger_members_guard();

-- ---------------------------------------------------------------------
-- 장부(부서) 생성: 전체 관리자만. 만든 사람은 구성원이 되지 않는다(전체 관리자라 이미 접근 가능).
-- ---------------------------------------------------------------------
create or replace function public.create_ledger(p_name text, p_fiscal_year_start_month int default 12)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
begin
  if not public.is_super_admin() then
    raise exception '부서는 전체 관리자만 만들 수 있습니다';
  end if;
  insert into public.ledgers (name, fiscal_year_start_month)
  values (p_name, p_fiscal_year_start_month)
  returning id into v_id;
  return v_id;
end;
$$;

-- 부서 이름 변경: 그 부서 회계담당 또는 전체 관리자
drop policy "admin 은 장부 수정" on public.ledgers;
create policy "회계담당은 장부 정보 수정" on public.ledgers
  for update using (public.is_treasurer(id)) with check (public.is_treasurer(id));

-- 전체 관리자는 모든 사용자 프로필을 보고 이름을 바꿀 수 있다 (부서에 사람을 배정할 때 필요)
create policy "전체 관리자는 모든 프로필 조회" on public.profiles
  for select using (public.is_super_admin());
create policy "전체 관리자는 이름 변경" on public.profiles
  for update using (public.is_super_admin());

-- 변경 이력: 전체 관리자 지정·해제도 남긴다
create trigger audit_super_admins after insert or delete on public.super_admins
  for each row execute function public.write_audit_log();

-- write_audit_log 는 row 의 id 를 쓰는데 super_admins 는 user_id 가 키이므로 보완
create or replace function public.write_audit_log()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.audit_log (ledger_id, table_name, row_id, action, old_data, new_data, changed_by)
  values (
    (v_row ->> 'ledger_id')::uuid,
    tg_table_name,
    coalesce((v_row ->> 'id')::uuid, (v_row ->> 'user_id')::uuid),
    tg_op,
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end,
    auth.uid()
  );
  return null;
end;
$$;

-- 전체 관리자는 부서와 무관한 변경 이력(ledger_id 없음)도 본다
drop policy "회계 담당자는 변경 이력 조회" on public.audit_log;
create policy "변경 이력 조회 권한" on public.audit_log
  for select using (
    public.is_super_admin()
    or (ledger_id is not null and public.is_treasurer(ledger_id))
  );

-- ---------------------------------------------------------------------
-- 접근 권한
-- ---------------------------------------------------------------------
grant select, insert, update, delete on public.super_admins to authenticated, service_role;
grant execute on function public.is_super_admin() to authenticated, service_role;
