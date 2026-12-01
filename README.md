# 교회 장부

교회 부서(시심나) 회계 장부 웹앱입니다. 휴대폰에서 거래를 입력하고 잔액을 확인합니다.

- 화면·서버: TypeScript + Next.js (Vercel 배포)
- DB·로그인: Supabase (PostgreSQL)
- 데이터 구조와 권한: [`docs/data-model.md`](docs/data-model.md)

## 1차 기능

- 이름 + 비밀번호 로그인
- 항목 관리 (계층형, 숨기기, 미사용 항목 삭제)
- 거래 입력·수정·삭제 (삭제는 숨김 처리, 변경 이력 보관)
- 월별 장부: 현재 잔액, 월 수입·지출(이체 제외), 거래별 누적 잔액
- 처음 설정 화면(`/setup`): 장부와 관리자 계정을 한 번 만듦

## 배포 방법

### 1. Supabase

1. [supabase.com](https://supabase.com)에서 새 프로젝트를 만듭니다. 리전은 **Northeast Asia (Seoul)**.
2. **Project Settings → Integrations → GitHub Integration**에서 이 저장소를 연결합니다.
   - Working directory: `.`
   - Deploy to production: 켜기, Production branch name: `main`
   - `main`에 변경이 올라오면 `supabase/migrations/`의 아직 적용되지 않은 파일이 자동으로 실행됩니다.
3. **Authentication → Sign In / Providers**에서 **Allow new users to sign up**을 끕니다. 계정은 관리자만 만듭니다.
   (GitHub 연결은 DB 마이그레이션만 적용하고 로그인 설정은 적용하지 않습니다.)
4. **Project Settings → API**에서 아래 세 값을 확인합니다.
   - Project URL
   - `anon` (public) 키
   - `service_role` 키 (비밀. 다른 곳에 공유하지 마세요)

### 2. Vercel

1. [vercel.com](https://vercel.com)에 GitHub 계정으로 로그인하고 이 저장소를 Import 합니다.
   운영 브랜치는 `main`입니다(Settings → Git → Production Branch).
2. **Environment Variables**에 아래 값을 넣습니다.

   | 이름 | 값 |
   |---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | Supabase Project URL |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | `anon` 키 |
   | `SUPABASE_SERVICE_ROLE_KEY` | `service_role` 키 |
   | `SETUP_CODE` | 처음 설정 화면에서 쓸 코드 (직접 정함) |

3. **Settings → Functions**에서 리전을 **Seoul (icn1)**로 바꾸면 더 빠릅니다.
4. Deploy 합니다.

### 3. 처음 설정

1. 배포된 주소 뒤에 `/setup`을 붙여 엽니다.
2. 장부 이름, 관리자 이름, 비밀번호, `SETUP_CODE`를 입력합니다.
3. 로그인한 뒤 **항목** 탭에서 항목을 만듭니다.

장부가 한 번 만들어지면 `/setup`은 더 이상 동작하지 않습니다.

## DB 변경 방법

`supabase/migrations/`에 새 SQL 파일을 `YYYYMMDDHHMMSS_설명.sql` 이름으로 추가하고 `main`에 올리면
Supabase가 자동으로 적용합니다. 이미 적용된 파일은 수정하지 말고, 바꿀 내용은 새 파일로 추가하세요.

## 개발

```bash
npm install
npm run dev
```

`.env.local`에 위 환경변수 네 개를 넣어야 합니다.

DB 권한 테스트는 [`docs/data-model.md`](docs/data-model.md)의 "테스트 실행"을 참고하세요.
