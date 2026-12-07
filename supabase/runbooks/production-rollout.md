# 모두의 근무 운영 전환 절차

대상은 Android 비공개 테스트 versionCode 4에서 첫 정식 후보로 넘어가는 배포다. 아래 명령은 운영 변경 승인 **후** 단계별로 실행한다. 각 단계의 통과 조건을 충족한 뒤 다음 단계로 진행한다.

| 순서 | 변경 | 다음 단계로 진행할 조건 |
|---|---|---|
| 0 | 대상·백업·복제 리허설 확인 | 대상 프로젝트 일치, 복구 리허설 성공, 파일별 SQL과 이력 일치 |
| 1 | `20261129090000` 보안 권한 | 실효 ACL 확인, 인증된 그룹·일정·피드백 정상 |
| 2 | `20261130090000` 검색 제한 | 카운터 전용 테이블과 서버 전용 RPC 확인 |
| 3 | 카카오 secret, place-search 단독 배포, Auth redirect 추가 | 테스트 계정 검색 성공, 정확한 redirect 등록 |
| 4 | 새 Android 후보를 비공개로 업데이트 | 서명·버전·설치 데이터·실제 복구 메일 QA, 구형 접근 종료 입증 |
| 5 | `20261128085000` 공유 계약 → 검증 → `20261128090000` 탈퇴 RPC | 잠금·무결성·권한·이력 확인, 탈퇴 안내와 실제 서비스 일치 |
| 6 | 정식 트랙 확대, 구형 카카오 키 종료 | 서버용 키로 정상 검색, 구형 직접 호출 지원 종료 확인 |

### 2026-12-01 · 보안 권한 변경 후 기존 앱 실기기 QA

운영 migration 20261129090000 적용 후 SM-S938N(Android 17)에 설치된 모두의 근무 1.0.0(versionCode 4)에서 기존 기능을 수동 점검했다. 테스트 수행자 보고 결과 12개 항목 모두 PASS. 장소검색 서버 배포 이후의 점검은 별도로 기록한다.

### 2026-12-01 · 운영 장소검색 요청 제한 적용

20261130090000을 단독 적용했다. 운영에서 anon·authenticated RPC 직접 호출 차단, service_role의 동일 사용자 30회 허용·31번째 거부를 확인했다. 시험 카운터는 rollback했다. 기존 public 업무 함수·ACL과 RLS 비교를 통과한 뒤 migration 이력이 17건에서 18건이 된 것을 확인했다.

### 2026-12-01 · 운영 장소검색 함수 배포

기존 versionCode 4의 카카오 REST 키를 운영 secret에 등록하고 place-search 한 함수만 배포했다. 운영 버전 1의 상태는 ACTIVE다. 전용 QA 계정으로 서울역을 검색해 HTTP 200 및 장소 ID·이름·좌표를 확인했다. 토큰 없는 요청과 잘못된 JWT는 각각 401, 로그인 후 한 글자 입력은 400이었다. 테스트 로그인 세션은 검증 직후 종료했다. 구버전 직접 호출을 위해 기존 키를 유지한다.

배포 후 SM-S938N(versionCode 4)의 Together 공동 일정 작성 화면에서도 서울역 검색 결과가 표시되고 선택한 장소가 입력됨을 테스트 수행자가 확인했다.

### 2026-12-01 · 운영 비밀번호 재설정

운영 Auth의 redirect 목록에 `teum://reset-password`를 추가했다(0개 → 1개). 적용 후 재조회해 정확한 URI, 기존 Site URL, CLI에서 조회 가능한 나머지 설정의 보존을 확인했다. 운영 메일 재요청 간격은 60초다. QA 계정에 PC에서 PKCE(S256) 복구 메일을 한 번 요청해 HTTP 200을 받았다. 실제 비밀번호는 변경하지 않았다.

복구·계정 관리 테스트 16건이 통과했다. 앱과 동일한 SDK의 격리된 모의 서버 검증에서 S256 challenge와 verifier, recovery 유형, 사용자 일치 검증, 비밀번호 갱신 및 복구 세션 종료를 확인했다. 메인 로그인과 복구 클라이언트는 서로 다른 저장 키를 사용한다.

기본 SMTP에서 조직 Team 주소의 QA 계정은 복구 요청 후 운영 발송 시각이 갱신됐고, 사용자가 메일함 수신을 확인했다. Site URL은 공식 홈페이지로 변경한 뒤 재조회했으며 복구 허용 주소는 `teum://reset-password`로 유지했다.

#### 2026-12-02 · Gmail Custom SMTP

운영자가 Dashboard에서 Gmail SMTP(`smtp.gmail.com`, 포트 465), 발신자 ‘모두의 근무’, 프로젝트 시간당 30건, 동일 사용자 재발송 간격 60초가 반영된 것을 확인했다.

운영자가 비팀 전용으로 지정한 주소가 운영 앱의 이메일 가입 계정과 일치하는지 확인한 뒤, PC에서 PKCE(S256)로 비밀번호 재설정 이메일을 1회 요청했다. 앞선 주소 확인 단계의 발송은 0건이다. 운영 Auth가 HTTP 200을 반환했고 해당 계정의 `recovery_sent_at`이 이번 요청 이후 갱신됐다. 발송 요청 검증은 PASS다. 운영자는 2026-12-02 00:31 KST 기록 시점에 메일이 아직 도착하지 않았다고 보고했다. 첫 요청의 수신 검증은 보류했다. 이후 운영자가 수신 메일함 휴면 해제를 알리고 재발송을 별도로 요청했다. 같은 비팀 QA 주소의 기존 요청 기록과 60초 경과를 확인한 뒤 00:35 KST에 한 번 재발송했다(누적 2회). 두 번째 요청도 HTTP 200이었고 해당 계정의 발송 시각이 갱신됐다. 운영자가 재발송 후 비팀 QA 계정의 받은메일함 도착을 확인했다. Gmail Custom SMTP를 통한 비밀번호 재설정 메일 발송·수신 검증은 PASS다. 최초 미도착 원인은 미확인이다. versionCode 5 실기기의 복구 링크 열기와 비밀번호 변경 후 재로그인은 별도 출시 전 필수 검증이다.

#### 2026-12-02 · 공개 개인정보처리방침 및 계정 삭제 안내 검토

공개 [개인정보처리방침](https://moduwork09-ops.github.io/modu-work/privacy.html)과 [계정 삭제 안내](https://moduwork09-ops.github.io/modu-work/delete-account.html)는 모두 HTTP 200이며 검토 당시 Git HEAD의 HTML과 일치했다. 로컬 변경본 두 페이지의 내부 링크와 문의 주소도 확인했다.

- 장소검색 안내에는 v4가 검색어를 기기에서 카카오로 보내는 경로와 v5가 로그인 후 Supabase Edge Function을 거쳐 카카오로 보내는 경로를 구분한다. 검색과 공동 일정에 저장한 장소의 공유 범위를 각각 설명한다.
- 로컬 개인정보처리방침은 프로필 표시 이름·사용자 ID·이메일 및 피드백의 앱·기기 정보를 구체화했다. 최종본에는 비밀번호 재설정 시 Supabase Auth가 가입 주소로 보낼 복구 링크를 Gmail SMTP를 통해 발송한다는 내용을 추가한다. 문의에 확인되지 않은 보관 기간을 약속하지 않는다.
- 현재 운영 삭제 경로는 이메일 요청이다. 최종 문안은 서버 적용 결과에 따라 앱 내 탈퇴 경로, 그룹 승계·동결, 공동 일정 작성자 참조 제거, 공개 프리셋 원본 철회와 타인 사본·이력 보존을 설명한다. 자유 입력 정보의 재식별 가능성과 기기·백업의 별도 정리를 안내한다. 이메일로 처리한 요청에 기기 세션 자동 정리를 약속하지 않는다.
- Together Push는 운영 미배포이므로 푸시 토큰·대기 데이터의 현재 수집·삭제를 단정하지 않는다. 기기에 저장하거나 계산하는 개인 일정·메모·추천 정보를 일괄 서버 삭제 대상으로 적지 않는다.

회원 탈퇴 기능을 운영에 적용하고 실제 제공 범위를 확인한 뒤 두 HTML을 최종 출시 상태에 맞춰 함께 수정·공개한다. 이번 단계의 공개 페이지 수정과 배포는 보류했다.

#### versionCode 5 실기기 QA

현재 연결된 기기는 versionCode 3과 4이고, 확인한 로컬 APK는 모두 3이다. versionCode 5 설치본을 확보하면 기존 실기기 데이터를 유지하는 업데이트 방식으로 다음을 확인한다.

1. 전용 QA 계정의 같은 날짜에 있는 근무표·개인 일정·메모를 기준으로 기록한다. 앱 로그인과 로그아웃을 거쳐도 이 계정의 로컬 데이터가 남는지 비교한다.
2. 앱에서 직접 복구 메일을 요청한다. 앱을 완전히 종료한 뒤 같은 기기에서 최신 메일을 열어 ‘새 비밀번호 설정’ 화면으로 이동하는지 확인한다. 실제 기기의 PKCE 방식도 값·코드 노출 없이 확인한다. PC에서 요청한 메일은 이 테스트에 사용할 수 없다.
3. 전용 QA 계정에서만 새 비밀번호를 설정한다. 기존 비밀번호가 거부되고 새 비밀번호로 재로그인되는지, 1단계의 데이터가 그대로 있는지 확인한다.
4. 재요청 간격 후 앱에서 새 메일을 요청하고 이번에는 앱이 실행 중일 때 링크를 연다. 기존 화면에서 정상 복구 화면으로 이동하는지, 다른 QA 계정 로그인 세션이 있었다면 복구 과정에서 계정이 바뀌지 않는지 확인한다.
5. 사용한 링크 재개방, 만료 링크, verifier가 없는 다른 기기에서 오류와 재요청 안내가 표시되는지 확인한다. 메일 원문·링크·코드·비밀번호는 증빙에 남기지 않는다.

### 0. 대상과 복구

- Supabase Dashboard의 project ref, Auth·Functions URL, SQL 접속 대상, Play 앱 ID `com.moduwork.app`를 운영 변경표에 명시한다. 운영 자격 증명은 시크릿 저장소로 공급한다. 프로젝트 전용 libpq service `modu_prod`를 Dashboard의 **직접 또는 session pooler** 접속 정보와 서버 인증서 검증(`sslmode=verify-full`)으로 구성한다. `pgpass`와 CLI 토큰은 권한 제한된 저장소로 관리한다.
- Database → Backups에서 최근 성공 시점, PITR 사용 가능 구간, 허용 가능한 데이터 손실 시간(RPO)·복구 시간(RTO)을 기록한다. 별도의 접근 제한 프로젝트에 복구해 스키마·Auth FK·행 수 집계와 주요 RPC를 대조한다. 운영 이메일/웹훅/푸시 발송과 실서비스 키 연결을 차단한 뒤 리허설한다. 운영 사용자 행이나 인증 정보를 로그로 내보내지 않는다. DB 백업과 별도로 Storage 객체 파일, Edge 소스·secret 복구 수단, redirect·SMTP 설정도 점검한다. 복원 대상과 담당자, 실제 소요 시간까지 확인되어야 승인한다. [Supabase 백업 범위](https://supabase.com/docs/guides/platform/backups)
- 운영 크기의 복제본에서 **운영의 실제** 함수 정의·인자명·반환형, 함수 소유자, FK/제약 이름, RLS·트리거·역할 상속·default privileges를 보존한다. 감사 CSV의 해시와 로컬 합성 fixture만으로 운영 함수의 동작을 확정할 수 없다. 합성 QA 계정 A(소유자), B(멤버), C(외부인)로 검증하고 복제된 실제 계정을 탈퇴 테스트에 쓰지 않는다.
- SQL 파일과 이력을 개별 대조한다. 아래는 PowerShell, `psql`, **Supabase CLI 2.122.1** 문법이다. `$Ref`는 승인된 project ref다. 실제 작업 셸의 `supabase --version`을 확인한다. `link`는 운영자가 사용할 작업 디렉터리의 연결을 지정한다.

```powershell
Set-Location C:\Dev\modu-work-v1
$Ref = Read-Host '승인된 운영 project ref'
supabase --version
supabase link --project-ref $Ref
if ($LASTEXITCODE -ne 0) { throw '프로젝트 연결 실패' }
supabase migration list --linked
if ($LASTEXITCODE -ne 0) { throw 'migration 이력 확인 실패' }
psql -X -w -v ON_ERROR_STOP=1 -d "service=modu_prod" -c "\conninfo"
```

접속 서비스의 호스트·사용자(풀러 사용 시 project ref 포함)와 CLI 연결 대상을 Dashboard와 대조한다. 이력만 확인할 때의 SQL은 다음과 같다.

```sql
select version from supabase_migrations.schema_migrations
where version in ('20261013170000','20261128085000','20261128090000',
                  '20261129090000','20261130090000') order by version;
```

**각 파일의 공통 실행 절차.** 아래 함수는 적용·검증·기록을 독립 명령으로 유지한다. 같은 PowerShell 세션에 먼저 정의한다. 대상 파일 이름과 SHA256을 승인본과 비교한 뒤 실행한다. 파일마다 자체 BEGIN/COMMIT이 있다.

```powershell
function Invoke-ReleaseSql([string]$File) {
    psql -X -w -v ON_ERROR_STOP=1 -d "service=modu_prod" -f $File
    if ($LASTEXITCODE -ne 0) { throw "SQL 중단: $File" }
}
function Save-MigrationReceipt([string]$Version) {
    supabase migration repair $Version --status applied --linked
    if ($LASTEXITCODE -ne 0) { throw "이력 기록 실패: $Version" }
    supabase migration list --linked
    if ($LASTEXITCODE -ne 0) { throw '이력 재확인 실패' }
}
$Acl = 'supabase/migrations/20261129090000_harden_public_client_privileges.sql'
$Quota = 'supabase/migrations/20261130090000_limit_place_search_requests.sql'
$Shared = 'supabase/migrations/20261128085000_preserve_shared_data.sql'
$Delete = 'supabase/migrations/20261128090000_add_delete_my_account.sql'
$Verify = 'supabase/tests/productionRollout.verify.sql'
$VerifyAcl = 'supabase/tests/publicClientPrivileges.verify.sql'
Get-FileHash -Algorithm SHA256 -Path $Acl,$Quota,$Shared,$Delete
Invoke-ReleaseSql $Verify
Invoke-ReleaseSql $VerifyAcl
```

`migration repair`는 DDL을 적용하지 않는다. 각 단계에서 **SQL 성공 → 실제 정의·동작 검증 → 그 버전 한 개만 applied 기록** 순서를 지킨다. DDL 성공 후 이력 기록이 실패했거나 연결이 끊겼다면 이후 작업을 중단하고 독립 연결에서 실제 상태와 해시를 대조한다. 모두 일치할 때만 누락된 이력을 기록한다. 이미 만들어진 객체에 동일 SQL을 반복 실행하지 않는다. 이력만 있고 실제 객체가 다를 때에는 변경 경로부터 확인한다. 보류한 과거 timestamp를 맞추기 위해 Push·탈퇴 migration을 실행하거나 applied 표시하지 않는다. [CLI 이력 관리](https://supabase.com/docs/reference/cli/supabase-migration-repair)

### 1. 보안 권한

기존 Together·피드백 테이블 및 네 함수가 있는 운영 기준 스키마가 전제다. 로컬 격리 DB에서 검색 제한보다 먼저/나중에 적용하는 두 순서를 확인했다. 빈 DB 초기화용 파일은 아니다. 별도의 계정 삭제·Push 객체를 요구하지 않는다.

1. `Invoke-ReleaseSql $Acl` 실행.
2. `Invoke-ReleaseSql $VerifyAcl` 실행. 모든 public 테이블에서 anon/authenticated 실효 TRUNCATE 조회가 0행이어야 한다. 네 함수의 anon 실행은 false, authenticated/service_role은 true, beta_feedback은 anon 접근 없음·authenticated SELECT/INSERT만 허용되어야 한다. 파일의 default privileges 결과는 미래 객체의 권한 재발 가능성 점검용이다. 예상 밖 역할 상속이나 다른 테이블의 과도한 권한으로 migration이 중단되면 원인을 검토한다.
3. 비공개 QA 그룹에서 **기존 4 설치본**으로 로그인, 그룹 생성·수정, 공동 일정 생성·조회·수정·삭제, 본인 피드백 제출을 확인한다. 타 그룹 접근 제한은 복제 환경의 합성 계정으로 검사한다. 운영 smoke의 모든 쓰기는 전용 QA 자료로 한정한다.
4. 통과 후 `Save-MigrationReceipt '20261129090000'` 실행.

### 2. 검색 요청 제한

`Invoke-ReleaseSql $Quota` → `Invoke-ReleaseSql $Verify`. `place_search_quota`의 RLS가 켜져 있고 세 API 역할의 테이블 직접 ACL은 모두 false여야 한다. `take_place_search_request(uuid)`는 boolean, SECURITY DEFINER, 빈 search_path, anon/authenticated 실행 false 및 service_role 실행 true여야 한다. 기존 Together나 1단계의 객체를 참조하지 않는다. 4는 카카오 직접 호출 방식이므로 이 카운터를 사용하지 않는다. 통과 후 `Save-MigrationReceipt '20261130090000'` 실행.

### 3. 서버 검색과 비밀번호 복구 준비

**장소검색.** Dashboard → Edge Functions → Secrets에 `KAKAO_REST_API_KEY`를 등록한다. CLI 사용 시에는 이 항목 하나만 담은 저장소 밖 보호 파일의 경로를 `$SecretFile`로 지정한다. 명령행·로그·모바일 환경에 키 값을 남기지 않는다. 기존 앱 키와 병행 가능한 독립 서버 키가 있으면 우선 사용한다.

```powershell
supabase secrets set --env-file $SecretFile --project-ref $Ref
if ($LASTEXITCODE -ne 0) { throw 'secret 등록 실패' }
supabase functions deploy place-search --project-ref $Ref
if ($LASTEXITCODE -ne 0) { throw 'place-search 배포 실패' }
```

Dashboard로 등록했다면 첫 명령은 생략한다. 임시 secret 파일은 안전하게 정리한다. 저장소 루트의 `supabase/config.toml`에서 `[functions.place-search] verify_jwt=false`를 사용한다. 이 값은 게이트웨이 설정이다. 함수는 bearer를 Auth `/auth/v1/user`로 검증하고 유효한 비익명 사용자의 ID로 서버 자격 증명을 사용해 `take_place_search_request`를 호출한다. 서버 키 조회 순서는 `SUPABASE_SECRET_KEYS`의 backend_admin/default, `BACKEND_ADMIN_KEY`, `SUPABASE_SERVICE_ROLE_KEY`다. 인증·쿼터 검증이 실패하면 카카오 요청 전에 중단한다. 앱에서는 기존 publishable key와 로그인 세션을 사용한다. [Supabase Edge secrets](https://supabase.com/docs/guides/functions/secrets)

PowerShell 7 운영 smoke 예시. 보호된 테스트 환경에서 `QA_ACCESS_TOKEN`(전용 QA 계정), `QA_PUBLISHABLE_KEY`를 주입한다. 성공 응답을 출력하는 대신 상태와 결과 형식만 확인한다.

```powershell
$Uri = "https://$Ref.supabase.co/functions/v1/place-search"
$Headers = @{ apikey = $env:QA_PUBLISHABLE_KEY }
function Test-Place([string]$Query) {
    $Body = @{ query = $Query } | ConvertTo-Json -Compress
    Invoke-WebRequest -Uri $Uri -Method Post -Headers $Headers -ContentType 'application/json; charset=utf-8' -Body ([Text.Encoding]::UTF8.GetBytes($Body)) -SkipHttpErrorCheck
}
if ((Test-Place '서울역').StatusCode -ne 401) { throw '미인증 처리 확인 필요' }
$Headers.Authorization = "Bearer $env:QA_ACCESS_TOKEN"
if ((Test-Place '가').StatusCode -ne 400) { throw '입력 처리 확인 필요' }
$Result = Test-Place '서울역'
if ($Result.StatusCode -ne 200 -or (($Result.Content | ConvertFrom-Json).places -isnot [array]) -or ($Result.Content | ConvertFrom-Json).places.Count -lt 1) { throw '장소 검색 확인 필요' }
```

만료된 전용 QA 토큰은 401, 결과가 없는 검색은 200과 빈 배열이어야 한다. 신규 클라이언트에서 장소를 선택하고 QA 일정을 저장한 뒤 다시 열어 확인한다. 제한 429, 공급자 502, timeout 504, 쿼터 RPC 장애 503은 격리 환경에서 재현한다. 운영 한도를 소진하는 부하 테스트는 피한다. 운영 상태는 상태 코드·지연·공급자 쿼터 집계로 본다. [장소검색 상세](../../docs/place-search-rollout.md)

**비밀번호.** Authentication → URL Configuration → Redirect URLs에 `teum://reset-password`를 정확히 추가·저장한다. 기존 Site URL과 필요한 redirect 항목을 유지한다. Auth의 비밀번호 복구 이메일 템플릿에서 `{{ .ConfirmationURL }}` 또는 동등하게 PKCE 콜백을 보존하는 링크와 실제 SMTP 발송 가능 여부를 확인한다. 앱에는 teum scheme, Android VIEW/DEFAULT/BROWSABLE 인텐트 필터와 reset-password 화면이 있다. 전용 복구 클라이언트가 PKCE 코드를 교환하고 recovery 유형과 사용자 세션을 확인한 뒤 비밀번호를 변경한다. [Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls) · [비밀번호 재설정](https://supabase.com/docs/guides/auth/passwords)

- 후보 설치 후 `adb shell am start -W -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d "teum://reset-password" com.moduwork.app`로 라우팅과 코드 없는 링크의 오류 처리를 확인한다.
- 로그인 전 ‘비밀번호 찾기’에서 전용 메일 주소로 요청한다. **요청한 기기·동일 설치본**에서 실제 메일 링크를 열고 새 비밀번호 저장 → 이전 비밀번호 실패·새 비밀번호 로그인 성공을 확인한다. 앱 종료/실행 중 진입, 링크 만료·재사용·다른 기기, 취소 후 재요청, 다른 로그인 세션의 격리도 확인한다. 메일 링크·코드·토큰을 증빙에 복사하지 않는다.

### 4. Android 후보와 기존 설치 사용자

| 항목 | 현재 값 | 후보 승인 기준 |
|---|---|---|
| Play 비공개 테스트 | 사용자 확인값 4 | Play Console의 전체 트랙·업로드 이력에서 실제 최대값 확인 |
| app.json | versionCode 5, version 1.0.0 | 모든 업로드 코드보다 큰 미사용 번호, 최소 5 |
| android/app/build.gradle | versionCode 5, versionName 1.0.0 | app.json과 같은 코드 및 릴리스용 이름 |
| eas.json / 빌드 훅 | appVersionSource local, production은 app-bundle, 자동 증가 미설정 | production Android post-install이 app.json의 코드를 Gradle에 복사한다. 로컬·preview는 이 훅의 동기화 대상에서 제외된다. |

로컬 출시 후보는 1.0.0 (5)다. Play Console 전체 트랙의 기사용 최대값이 5 이상이면 두 파일의 번호를 최대값보다 큰 값으로 함께 올린 뒤 재검증한다. 후보의 EAS 환경에서 `EXPO_PUBLIC_KAKAO_REST_API_KEY`를 제거하고 앱 번들에서 원래 키와 직접 호출 경로의 부재를 비밀 값 출력 없이 검사한다. versionName·서명 키/Play App Signing·package ID도 확인한다. [Expo 앱 버전 관리](https://docs.expo.dev/build-reference/app-versions/)

Play 비공개 트랙을 통해 **4가 설치된 동일 기기에 업데이트**한다. 삭제·재설치 없이 DB 적용 전 기존 로그인·근무표·Together·개인 데이터가 유지되는지, 검색·복구·탈퇴 진입 동작을 확인한다. 실제 설치 버전은 `adb shell dumpsys package com.moduwork.app | Select-String 'versionCode=|versionName='`로 확인한다. 서버에 탈퇴 RPC가 없으면 전용 QA 계정의 시도에서 오류/이메일 지원으로 안내되고 세션·로컬 자료가 남아야 한다(운영 대신 미배포 상태의 복제 환경에서 검사). 서버가 완료를 반환하고 대상 계정이 일치해야 정리한다. 응답 유실 시 임의 로그아웃 대신 서버 결과를 확인한다.

**탈퇴 개방 조건.** 구형 파서는 NULL 작성자가 포함된 일정 목록·상세를 읽지 못한다. 폐쇄형 테스트라면 설치 기기·테스터 전체 업데이트, 구형 재설치·접속 가능성 통제까지 증빙한다. 확인할 수 없는 설치본이 남으면 이미 배포된 4에도 실제로 적용되는 접근 제한 또는 하위 호환 읽기 경로를 마련하고 별도로 검증할 때까지 5단계를 보류한다. 신규 앱 배포·점유율·신형 앱의 업데이트 안내만으로는 통과시킬 수 없다. 과도기에는 이메일 지원이 실제로 처리 가능해야 하며 지원 안내와 공개 정책을 배포 시점에 대조한다.

### 5. 공유 데이터 계약과 탈퇴

복제본에서 순서대로 다음 시나리오를 통과시킨다.

- 기존 작성자가 있는 일정 CRUD, 작성자 참조 제거 후 활성 멤버 조회·소유자만 수정/삭제, 비멤버 접근 차단. 소유자 탈퇴 시 가입일·UUID 순 승계, 단독 빈 그룹 삭제, 타인 자료가 있는 단독 그룹 동결 및 재가입 차단.
- 공개 프리셋 철회·타인 적용본과 영수증 보존, 소비된 일회용 코드의 재사용 거부. 독립 연결 두 개로 일정 생성/탈퇴, 코드 claim/탈퇴, 소유자/승계자 동시 탈퇴 경합과 실패 시 전체 rollback을 검증한다. 실제 create_shared_event RPC와 운영 권한으로도 반복한다. 운영 크기 receipt 기본 키 교체 시 잠금 시간·대기열을 측정한다.
- Push 미설치 상태에서 본인 요청만 성공하고 잘못된 토큰·다른 ID가 거부되는지, 서버 성공 및 실패 시 기기별 로컬 데이터 격리를 확인한다. 운영 검증은 카탈로그·권한 조회와 일반 QA 기능으로 한정한다.

**5a.** `Invoke-ReleaseSql $Shared` → `Invoke-ReleaseSql $Verify`. shared_events.created_by는 nullable 및 ON DELETE SET NULL, together_spaces.created_by는 nullable, frozen membership 트리거는 활성, 타인의 수령/검증 이력의 원본·코드 FK는 SET NULL, receipt_id 기본 키·단일 사용 CHECK는 파일과 같아야 한다. 기존 일정 CRUD 및 소비된 코드 계약이 유지되면 `Save-MigrationReceipt '20261128085000'`를 실행한다.

**5b.** `Invoke-ReleaseSql $Delete` → `Invoke-ReleaseSql $Verify`. delete_my_account(uuid)는 SECURITY DEFINER·빈 search_path, authenticated만 실행(anon/service_role false), 내부 cascade 점검 helper는 세 API 역할 모두 실행 false여야 한다. Push 테이블 존재 여부가 배포 전과 같은지 확인하고 `Save-MigrationReceipt '20261128090000'` 실행. 로그인 사용자 범위는 함수 내 auth.uid()와 요청 대상 검증까지 복제본에서 입증한다. 운영에서 삭제 호출을 smoke test로 쓰지 않는다. [공유 데이터 계약](../../docs/shared-data-deletion-policy.md)

### 6. 확대, 키 교체 및 장애 대응

- 비공개 QA를 통과한 같은 후보를 정식 트랙에 단계적으로 확대한다. 장애율·로그인·검색·일정 열기·복구 메일 실패를 관찰한다. 구버전은 직접 호출하므로 Edge 요청 수 감소만으로 구형 이용 종료를 판정할 수 없다. 구버전 지원 종료 및 서버 전용 키의 실제 검색 성공을 확인한 뒤 별도 승인으로 기존 키를 폐기한다. 키 재발급 즉시 기존 키가 무효가 되는 계약이면 구형 지원 종료 후 점검 시간에 재발급 → 서버 secret 갱신 → 검색 QA 순으로 실시한다.
- 파일 내부 오류는 해당 트랜잭션을 취소한다. 이전에 커밋된 다른 파일의 효과는 유지된다. 잠금 실패는 트래픽과 대기 트랜잭션을 확인한 뒤 재예약한다. 장애 중 이력을 임의로 reverted 처리하지 않는다.
- ACL 회귀는 해당 로그인 역할과 필요한 작업만 확인해 최소 범위 수정 SQL을 별도 검토한다. 카카오 장애는 신규 배포 확대를 중지하고 서비스 키·쿼터·함수 버전을 점검한다. 직전 정상 함수/secret 조합이 있으면 단일 함수만 복원한다. redirect 오류는 변경 전 설정과 템플릿을 복구한 뒤 QA 메일을 다시 요청한다.
- 탈퇴 장애 시 신규 요청을 닫는 비상 SQL은 `REVOKE EXECUTE ON FUNCTION public.delete_my_account(uuid) FROM authenticated;`다. 실행 후 `$Verify`에서 실효 권한이 false인지 확인하고 진행 중 트랜잭션과 커밋 여부를 확인한다. 이메일 지원으로 전환한다. 원인 수정·재검증 후 승인된 서비스 복구 시 `GRANT EXECUTE ON FUNCTION public.delete_my_account(uuid) TO authenticated;`와 실효 권한 검사를 짝지어 실행한다.
- 이미 삭제된 계정·참조는 역방향 DDL로 복구할 수 없다. NULL을 확인하지 않고 예전 NOT NULL/CASCADE를 복원하면 데이터가 훼손된다. 우선 쓰기를 제한하고 격리 복원본에서 범위를 산정한다. 시점 복구가 필요하면 복구 시점 이후 정상 쓰기 손실과 완료된 탈퇴 정보 재노출을 검토한 뒤 승인된 복구 계획을 사용한다.
