-- =====================================================================
-- 새 장부(부서) 만들기: 전체 관리자뿐 아니라 기존 장부의 회계담당도 만들 수 있게 한다
--
-- 변경
--   - public.create_ledger: 전체 관리자 또는 "어느 한 부서에서라도 회계담당"인 사용자만 호출 가능
--   - 이름(앞뒤 공백 제거 후 비어 있지 않음)과 회계연도 시작 월(1~12)을 검사
--   - 전체 관리자가 아닌 회계담당이 만들면, 만든 사람을 새 장부의 회계담당으로 등록
--
-- 트리거 확인
--   - public.ledger_members_guard(): INSERT 일 때는 권한을 검사하지 않고 그대로 통과시킨다.
--     (막는 것은 UPDATE 로 부서·사람 바꾸기, 마지막 회계담당 해제뿐)
--     따라서 새 장부에 만든 사람을 회계담당으로 넣는 INSERT 는 막히지 않으므로 트리거는 바꾸지 않는다.
--   - audit_ledger_members: ledger_members.ledger_id 를 기록하므로 문제 없음.
--   - create_ledger 는 security definer 라 RLS 를 거치지 않는다. 권한 검사는 함수 안에서 한다.
-- =====================================================================

create or replace function public.create_ledger(p_name text, p_fiscal_year_start_month int default 12)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid;
  v_name text := trim(coalesce(p_name, ''));
  v_is_super boolean := public.is_super_admin();
begin
  if auth.uid() is null then
    raise exception '로그인이 필요합니다';
  end if;

  if not v_is_super
     and not exists (
       select 1 from public.ledger_members
       where user_id = auth.uid() and role = 'treasurer'
     ) then
    raise exception '새 장부는 전체 관리자 또는 회계담당만 만들 수 있습니다';
  end if;

  if length(v_name) = 0 then
    raise exception '장부 이름을 입력하세요';
  end if;

  if p_fiscal_year_start_month is null or p_fiscal_year_start_month not between 1 and 12 then
    raise exception '회계연도 시작 월은 1~12 사이여야 합니다';
  end if;

  insert into public.ledgers (name, fiscal_year_start_month)
  values (v_name, p_fiscal_year_start_month)
  returning id into v_id;

  -- 전체 관리자는 모든 장부에 접근할 수 있으므로 구성원으로 넣지 않는다(기존 동작 유지).
  -- 회계담당이 만든 경우, 만든 사람이 새 장부의 회계담당이 되어 바로 관리할 수 있게 한다.
  if not v_is_super then
    insert into public.ledger_members (ledger_id, user_id, role)
    values (v_id, auth.uid(), 'treasurer');
  end if;

  return v_id;
end;
$$;

revoke execute on function public.create_ledger(text, int) from public, anon;
grant execute on function public.create_ledger(text, int) to authenticated, service_role;
