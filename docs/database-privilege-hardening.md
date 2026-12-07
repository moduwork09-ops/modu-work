# Public client privilege hardening

이번 변경은 ACL만 수정하는 독립 보안 migration이다. 운영 DB에는 적용하지 않았다.

## 파일

- 운영 적용 SQL: `supabase/migrations/20261129090000_harden_public_client_privileges.sql`
- 로컬 검증: `supabase/tests/publicClientPrivileges.test.cjs`
- 운영 적용 전후 읽기 전용 검증: `supabase/tests/publicClientPrivileges.verify.sql`

계정 삭제 및 Together Push migration은 수정하지 않으며, 이 migration에는 두 migration의 적용을 요구하는 테이블·함수 의존성이 없다.

## 감사 근거 및 범위

제공된 운영 감사 CSV (14)의 23개 public 테이블에 대해 anon/authenticated 실효 TRUNCATE 권한을 검사했다. beta_feedback, profiles, share_policies, shared_event_participants, shared_events, together_spaces 6개 외 나머지 17개에서는 해당 권한이 발견되지 않았다. 실제 운영 상태는 CSV 생성 시점 이후 변경될 수 있다.

- 위 6개: PUBLIC, anon, authenticated의 TRUNCATE를 회수. 일반 SELECT/INSERT/UPDATE/DELETE 및 service_role 권한은 피드백을 제외하고 변경하지 않는다.
- create_together_space(text,text), is_together_owner(uuid), rename_together_space(uuid,text), revoke_together_invitation(uuid): PUBLIC/anon EXECUTE 회수. 기존 authenticated/service_role EXECUTE를 명시적으로 유지한다. 감사 CSV의 함수 ACL에는 이 두 역할과 postgres/anon의 직접 부여가 있으며 PUBLIC 부여는 없었지만, migration은 PUBLIC 경유 재노출도 제거한다.
- beta_feedback: PUBLIC/anon/authenticated의 테이블 및 독립 컬럼 ACL을 회수한 뒤 authenticated SELECT/INSERT만 재부여. service_role 직접 권한 유지. 본인 SELECT/INSERT RLS, 테이블 구조, 함수 본문·소유자·search_path·트리거는 변경하지 않는다.

## RLS helper와 내부 호출

운영 together_invitations SELECT 정책은 is_together_owner(space_id)를 호출한다. authenticated의 helper EXECUTE를 유지하므로 RLS 평가가 가능하다. 실제 로컬 update_together_space 함수도 같은 helper를 호출한다. SECURITY DEFINER 내부 호출은 함수 소유자의 권한으로 실행되며 PUBLIC/anon 부여를 요구하지 않는다. 함수 소유자 ACL과 함수 정의는 그대로 둔다. 앱은 create_together_space, update_together_space RPC를 사용한다. rename/revoke의 기존 authenticated/service_role 권한도 유지한다.

공동 일정 CRUD 함수·테이블의 기존 RLS/DML 권한은 그대로다. 피드백 앱 경로는 본인 user_id와 payload INSERT를 사용하므로 필요한 INSERT/SELECT를 유지한다.

## 상속·스키마 변경 시 처리

REVOKE는 PUBLIC·직접 부여를 제거하지만 상위 역할의 grant를 지우지 않는다. migration은 has_table_privilege/has_any_column_privilege/has_function_privilege로 실효 권한을 검사한다. 상위 역할을 통한 잔여 권한, 대상 외 public 테이블 TRUNCATE, 예상 밖 권한이 남으면 전체 transaction을 실패·rollback한다. unrelated 역할·테이블을 자동 변경하거나 REVOKE CASCADE로 의존 권한을 제거하지 않는다.

global/default privileges와 역할 멤버십은 변경하지 않는다. 향후 테이블·함수에 권한이 다시 생기는지 default ACL은 읽기 전용 검증 SQL로 따로 점검해야 한다. 기존 감사 CSV에는 default ACL 결과가 없으므로 운영 default ACL 상태는 UNKNOWN이다.

## 로컬 테스트 결과

PGlite 임시 PostgreSQL에서 18개 시나리오 PASS:

- PUBLIC/직접 TRUNCATE 회수, 6개 테이블 실제 TRUNCATE 거부, 모든 public 테이블 실효 권한 검사
- anon 4개 RPC 호출 거부 (subject를 설정해도 SQLSTATE 42501)
- authenticated helper 직접 호출 및 초대 RLS 평가 유지
- 그룹 생성 fixture, legacy rename/revoke fixture 정상 및 다른 그룹 거부
- 실제 update_together_space migration의 그룹 수정 및 다른 소유자 거부
- 공동 일정 생성/삭제 fixture, 실제 update_shared_event migration의 수정 및 멤버 RLS 유지
- 실제 beta_feedback DDL·정책으로 제출/조회, 타인 user_id INSERT 차단·타인 조회 제외
- anon 피드백 접근 및 authenticated UPDATE/DELETE/TRUNCATE/REFERENCES 거부
- 독립 컬럼 grant 제거, service_role 기존 권한 유지
- RLS·함수 본문/소유자/search_path·트리거·default ACL snapshot 불변, migration 재실행 가능
- 상속 TRUNCATE/anon EXECUTE/feedback 컬럼 grant, 추가 public 테이블 노출 시 실패 및 ACL rollback

추가 회귀: betaFeedback.test.cjs, togetherGroupManagement.test.cjs, togetherRouteProtection.test.cjs (2 tests), togetherSpaceUpdate.test.ts, sharedEventServerData.test.ts PASS. 운영 읽기 전용 verify.sql 구문 검사와 신규 파일 포함 git diff --check PASS. 계정 삭제 및 Together Push migration SHA-256은 작업 전후 동일하며 staging 파일은 0개다.

테스트는 합성 초기 schema를 사용한다. 초기 RPC 원문이 없는 생성/legacy rename/revoke/일정 생성·삭제 함수는 최소 fixture이므로 운영 기능 검증 PASS로 해석하지 않는다. 실제 로컬 migration의 함수 본문은 운영 감사 hash와 일치하지만, 운영 JWT/PostgREST/실기기 및 전체 운영 schema에서의 동작은 UNKNOWN이다. 의존성은 임시 디렉터리의 PGlite를 사용하며 앱 package 파일은 변경하지 않는다.

실행 예 (PowerShell):

    $env:PGLITE_MODULE_PATH = Join-Path $env:TEMP 'modu-work-account-qa/node_modules/@electric-sql/pglite'
    node supabase/tests/publicClientPrivileges.test.cjs

## 운영 적용 절차 (아직 실행하지 않음)

1. 운영 프로젝트와 schema를 확인하고 읽기 전용 verify.sql 결과를 보관한다. PUBLIC/역할 상속/default ACL을 재확인한다. 사용자 행이나 secret을 출력하지 않는다.
2. 운영과 같은 별도 검증 환경에서 로그인 사용자 그룹 생성·수정·초대 조회·철회, 일정 CRUD, 피드백, 다른 그룹/사용자 격리를 확인한다. 운영 권한으로 TRUNCATE를 시험하지 않는다.
3. 검토 완료 후 migration 파일 전체를 독립 transaction으로 적용한다. 계정 삭제/Push 미적용 파일까지 실행하는 일괄 db push는 사용하지 않는다. 이 단계에서는 아무것도 배포하지 않았다.
4. 실제 적용 도구의 migration 이력 관리 절차를 따른다. SQL Editor에서 SQL만 수동 실행하면 migration 이력이 자동 등록되지 않으므로 별도 이력 관리가 필요하다. 이력을 기록하려고 미적용 과거 migration을 실행하지 않는다.
5. 읽기 전용 verify.sql로 모든 public 테이블의 anon/authenticated 실효 TRUNCATE 0건, 대상 함수 anon=false/authenticated·service_role=true, 피드백 authenticated SELECT/INSERT만 허용됨, PUBLIC ACL 없음, RLS hash 유지 확인.
6. 권한 잔존 오류가 발생하면 전체 rollback 상태를 확인하고 원인 역할·ACL을 별도 검토한다. 상위 역할이나 함수 본문을 임의 수정하지 않는다.

현재 운영에는 권한 변경이 반영되지 않았다. 계정 삭제의 기존 BLOCKER는 이 보안 migration으로 해결되지 않는다.
