# 소규모 파일럿 증거 집계 (오프라인)

이 도구는 **작은 수동 입력 루브릭**이다. CRM, 자동 이벤트 수집기, 결제 검증기 또는 성과 인증 도구가 아니다. 고객 자료 없이 빈 템플릿으로 실행할 수 있다. `pilot-evidence.test.mjs`의 레코드는 모두 합성 fixture이며 실제 성과가 아니다.

## 측정 단위

캠페인 시도, 실재하는 개별 산출물, 첫 캠페인을 완료한 유료 고객, 갱신 예정일이 도래한 고객은 서로 다른 단위다. 이메일·소셜·광고 문안과 이미지는 개별 산출물로 추적하며, 산출물이 전혀 없는 실패 시도로 사용률 분모를 늘리지 않는다. 반복 관찰은 결제일부터가 아니라 첫 캠페인 완료일부터 시작한다. 2회차는 시작 증빙으로 판정한다. 갱신은 실제 기회가 도래한 고객만 집계하고 실제 후속 결제를 별도로 연결한다. 목표 달성과 출시 여부는 자동 판정하지 않는다.

## 실행과 보안

프로젝트 루트, Node 22 이상에서 실행한다. Node 내장 모듈만 사용하며 네트워크, DB, 로그인, 외부 패키지 설치, 파일 쓰기는 하지 않는다. 입력 JSON을 로컬에서 읽고 집계 JSON만 stdout에 출력한다.

```sh
node scripts/pilot-evidence.mjs --as-of 2026-12-08
node scripts/pilot-evidence.mjs --file docs/pilot-template.json --as-of 2026-12-08
node --test scripts/pilot-evidence.test.mjs
node scripts/pilot-evidence.mjs --help
```

실제 관찰은 템플릿 자체에 넣지 말고 저장소 밖의 접근 제한 사본에 수동 입력한다.

```sh
umask 077
PILOT_DIR="$(mktemp -d /tmp/nexora-pilot.XXXXXX)"
cp docs/pilot-template.json "$PILOT_DIR/events.json"
# 로컬 편집기로 가명 관찰만 입력한다.
node scripts/pilot-evidence.mjs --file "$PILOT_DIR/events.json" --as-of 2026-12-08 > "$PILOT_DIR/report.json"
# 보존 정책에 따라 별도 삭제한다. CLI는 삭제하거나 업로드하지 않는다.
```

오류는 stderr와 종료 코드 1로 반환한다. ID는 영문자로 시작하는 1–64자 ASCII 영문·숫자·`_`·`-` 가명키다. `participantId`, 산출물 `id`, `comparisonId`, `evidenceId`, `paymentId`로 외부 시스템을 조회하지 않는다. 키 대응표와 원본 증빙은 입력 파일 및 저장소와 분리한다. 실제 이름·이메일·연락처·주소·주문번호 원문·고객 문서·접근 토큰·영수증 자체를 입력하지 않는다. 허용 문자 검사가 개인정보 제거를 보장하지 않으므로 무의미한 키를 사용한다. 출력은 개별 ID 없이 집계만 제공하지만 로그·파일·백업 역시 공개 게시하거나 Git에 넣지 않는다.

## 입력 계약: schemaVersion 2

루트는 `schemaVersion: 2`, `currency`(단일 3자리 대문자 통화), `participants`, `attempts`, `commercialEvents`, `costs`다. 배포 템플릿의 모든 배열은 비어 있다. **버전 1은 거절한다.** 과거 시도의 `outputUsed` 하나를 산출물 하나로 자동 변환하면 오류를 재현하므로 자동 마이그레이션하지 않는다. 원본 증빙에서 실제 산출물 목록과 사용 여부를 다시 확인하고 `firstCampaign`도 별도로 입력해야 한다.

아래 모든 필드는 필수이며 미관찰은 명시적 `null`로 남긴다. 지원하지 않는 필드는 거절한다. 배열별 최대 10,000행, 전체 산출물 최대 10,000개, 입력 파일 최대 5 MiB다. 배열 내 ID와 전체 산출물 ID는 각각 유일해야 하며 연결키는 실제 존재해야 한다. 수치형 금액·분은 0 이상 1e12 이하 유한한 숫자이며 소수 측정값을 허용한다. 산출물 개수는 실제 ID 목록의 길이로 계산하므로 소수 개수나 별도 `count` 필드는 허용하지 않는다.

날짜는 1900년 이후의 유효한 `YYYY-MM-DD`다. 기준일 이후 실제 관찰·시도·결제·완료일은 거절하지만 향후 갱신 예정일은 허용한다. 기간은 UTC 달력 날짜 기준이다.

### participants: 캠페인 완료와 코호트 관찰

각 행은 `id`, `firstCampaign`, `repeat30`, `renewal`을 갖는다.

| 중첩 필드 | 의미와 검증 |
|---|---|
| `firstCampaign.completedDate` | **첫 캠페인 전체가 완료된 날짜** 또는 null. 개별 시도 완료일이나 결제일로 추정하지 않는다. |
| `firstCampaign.evidenceId` | 완료 증빙의 로컬 가명키. 날짜와 함께 입력하거나 둘 다 null. |
| `repeat30.status` | `yes` / `no` / `unknown` / null. unknown은 추적했으나 판정 불가, null은 미입력. |
| `repeat30.date` | yes는 **실제 2회차 캠페인 시작일**, 첫 완료일부터 30일째까지. no는 전체 30일 관찰을 마친 확인일(30일째 이후). unknown/null이면 null. |
| `repeat30.evidenceId` | yes/no에 필수인 실제 시작 또는 전체 창 미시작 관찰 증빙키. unknown/null이면 null. |
| `renewal.dueDate` | 최초 갱신 기회 예정일 또는 null. 입력하려면 확인된 최초 결제가 있고 그 날짜보다 뒤여야 한다. |
| `renewal.status` | `paid` / `not_paid` / `unknown` / null. 갱신 의향·견적은 paid가 아니다. |
| `renewal.date` | paid는 실제 별도 갱신 결제일, not_paid는 예정일 이후 확인일. unknown/null이면 null. |
| `renewal.paymentId` | paid이면 동일 참여자의 별도 후속 `commercialEvents.id`, 아니면 null. |

유료 여부는 해당 참여자에게 확인된 `paid` 이벤트가 있는지로 판정한다. 무료·견적·의향은 유료 분모에 들어가지 않는다. repeat yes/no에는 유료 확인 및 첫 캠페인 완료 증빙이 모두 필요하다. 첫 캠페인이 무료 체험 중 완료되었더라도 기준일 현재 유료라면 완료일을 그대로 사용한다. 유료 자격을 특정 시점으로 제한해야 하는 파일럿은 운영자가 모집단을 별도 정의해야 한다.

같은 날짜에 첫 완료 후 별도 2회차를 시작했을 수 있으므로 날짜 차이 **0–30일**을 허용한다. 동일 날짜의 선후관계와 별도 캠페인 여부는 증빙으로 사람이 확인한다. 재시도·로그인·미완료 첫 캠페인 재개를 2회차 시작으로 세지 않는다. 2회차 완료일은 요구하지 않는다. 완료일+30일이 기준일에 도달했더라도 관찰하지 못했다면 unknown/null로 남긴다. 날짜 경과만으로 실제 관찰 완료를 추정하지 않는다.

### attempts: 작업 단위 시간·실패·실제 산출물 목록

각 행 필드는 `id`, `participantId`, `date`, `phase`, `status`, `quality`, `matched`, `outputs`, `comparisonId`, `baseline`, `service`다.

| 필드 | 의미 |
|---|---|
| `phase` | `first` 또는 `repeat`. 시간 비교 집단이며 캠페인 완료나 시작 증빙을 대체하지 않는다. |
| `status` | `completed`, `failed`, `pending`. 재시도는 별도 시도 ID. |
| `quality` | `valid`, `invalid`, `unknown`, null. 사전 합의한 범위·수용기준에 대한 시도 단위 수동 평가. |
| `matched` | true/false/null. 동일 과업·범위·난이도·수용기준의 기존 방식 대비 비교 여부. |
| `comparisonId` | 비교 증빙키 또는 null. matched=true면 필수. 동일 baseline을 이중 계산하지 않도록 전체 파일에서 유일. |
| `outputs` | 실제 생성된 산출물 객체 배열. `[]`는 **실제 산출물 없음 확인**, null은 **산출물 목록 자체 미확인**. |
| `baseline`, `service` | 각각 `setupMinutes`, `touchMinutes`, `waitMinutes` 객체. 측정 분 또는 null. |

`outputs`의 각 객체는 정확히 `id`, `kind`, `used`를 갖는다. `kind`는 `email`, `social`, `ad`, `image`, `other` 중 하나다. `used`는 실제 게시·발송·업무 사용 확인이면 true, 미사용 확인이면 false, 추적했으나 판정 불가면 `"unknown"`, 관찰 미입력이면 null이다. 사용 미확인도 **실재가 확인된 산출물이면 분모에 남긴다.**

예를 들어 한 시도에서 이메일·소셜·광고 문안 각 1개와 이미지 2개를 만들었다면 서로 다른 가명 ID 5개를 입력한다. 사람이 미리 정한 추적 단위를 일관되게 적용하고, 동일 파일의 재다운로드·재전송·시도 간 참조를 새 산출물로 중복 등록하지 않는다. 실패한 시도에 실제 부분 산출물이 있다면 그 실물만 기록할 수 있다. 실패/대기/품질 상태만으로 산출물을 만들거나 지우지 않는다. 아무것도 만들지 못한 실패는 `outputs: []`다. 목록을 모르면 null이지 빈 배열이 아니다. null 목록에서 미지의 산출물 수를 추정하지 않으며, 불완전한 목록으로 얻은 비율을 전체 서비스 성과처럼 보고하지 않는다.

setup은 배분된 설정·온보딩 시간, touch는 고객 직접 작업시간, wait는 손대지 않고 기다린 시간이다. 구간이 중복되지 않도록 양측에 같은 정의를 적용한다. 반복에서 추가 설정이 없음을 확인했다면 setup=0, 미확인이면 null이다. 실패 시간·비용도 기록하되 비교 절감 표본에서는 제외한다.

### commercialEvents: 견적·의향과 실제 지급의 분리

각 행 필드는 `id`, `participantId`, `date`, `kind`, `amount`, `evidenceId`다. kind는 `quote`, `intent`, `paid`다. quote/intent의 금액·증빙은 null을 허용한다. paid는 양수 금액과 수동 확인한 결제 증빙 가명키가 필수다. paid 증빙키 중복은 거절한다. 같은 참여자의 최초 paid가 유료 시작이다.

첫 갱신 paid는 최초 결제와 다른 **더 늦은 날짜의** 실제 paid 이벤트여야 하며 참여자 및 관찰 날짜가 일치해야 한다. 수동으로 최초 갱신에 해당하는 결제를 연결한다. 선납 갱신은 입력할 수 있지만 아직 예정일이 오지 않았다면 due 분모에는 들어가지 않는다. 단순 추가 구매를 갱신으로 잘못 연결했는지 도구는 판단하지 못한다. 같은 날의 최초·후속 결제 순서는 이 날짜 전용 스키마로 구별하지 못하므로 거절한다.

환불·세금·미수금·회계 원장을 처리하지 않으며, 환불이 있다면 부정확한 매출/원가 비율을 성과로 보고하지 않는다. paid는 담당자의 확인 주장이지 결제사 조회 결과가 아니다.

### costs: 실패와 지원을 포함한 변동비

각 행 필드는 `id`, `attemptId`, `api`, `software`, `support`, `other`다. 시도당 한 행으로 같은 통화의 배분 변동비를 기록한다. 실패 호출·재시도·지원도 포함한다. 지원시간×단가 등은 담당자가 근거에 따라 계산해 금액으로 입력한다. 확인한 무비용은 0, 미확인은 null이며 행 미입력도 누락이다. 고정비를 포함한 총손익은 계산하지 않는다.

모든 시도·결제·비용은 동일한 파일럿 범위여야 한다. 기간 필터나 자동 모집단 수집은 없다. 성공만 입력하거나 실패 비용을 빼면 집계가 왜곡된다. 시도 누락, 산출물 누락, 모집단 선택 기준은 별도 운영 기록에 남긴다.

## 출력과 해석

| 질문 | 출력과 분모 |
|---|---|
| 비교 가능한 시간이 줄었는가? | `time.first`, `time.repeat`: completed+valid+matched+양측 시간 완전 입력인 유일 쌍만 사용. setup 포함 합계와 구간별 시간 표시. savedMinutes=baseline−service, savedShare=합계 차이/합계 baseline. 음수 절감도 유지하며 개별 비율 평균이 아니다. |
| 비교에서 무엇이 빠졌는가? | `time.exclusions`: 미완료 → invalid 품질 → 품질 미확인/미입력 → 비교 불일치/미확인 → 시간 누락의 첫 사유 한 개씩. 실패를 0분 성공으로 보정하지 않는다. |
| 실제 산출물이 사용되었는가? | `outputs.actualUsedOfAllTracked`: **실제 사용 확인 산출물 수 / 전체 개별 추적 산출물 수**. 시도 수가 분모가 아니다. unknown/null 사용도 분모에 포함한다. |
| 산출물 목록이 완전한가? | `outputs.tracked`, `confirmedNotUsed`, `unknownUseObservation`, `missingUseObservation`; `attemptsWithConfirmedNoOutputs`, `attemptsWithUnknownOutputInventory`, `inventoryComplete`를 함께 본다. inventoryComplete는 입력자가 모든 목록을 확인했다고 기재한 상태일 뿐 독립 검증이 아니다. |
| 사용과 품질은 구분되는가? | `usedWithInvalidQuality`, `usedWithUnknownOrMissingQuality`는 해당 시도 품질을 가진 실제 사용 산출물 수다. 사용은 품질 합격과 별개다. 산출물별 별도 품질 판정은 지원하지 않는다. |
| 30일 반복은? | `cohorts.repeat30`: 유료이며 첫 캠페인 완료+30일 경과한 참여자만 eligible. yes는 창 내 2회차 **시작**이다. `maturePaidParticipants`, `immaturePaidParticipants`는 이 완료일 기준이며 결제 연령이 아니다. `paidWithoutCompletedFirstCampaign`는 완료 기록 없는 유료 집단이다. |
| 젊은 코호트는? | `repeat30ImmatureObservedYes`로 조기 시작 관찰을 분리한다. 미성숙 집단을 성숙 분모에 섞지 않는다. |
| 첫 갱신은? | `cohorts.renewal`: 유료이며 dueDate≤기준일인 집단. **30일 성숙·첫 캠페인 완료 여부와 독립적**이다. `renewalDueDateMissing`, `renewalNotYetDue`는 전체 유료 집단에서 별도 집계한다. 실제 후속 결제만 positive다. |
| 미결이 있는가? | repeat/renewal의 positive, negative, unknown, missing과 `outstanding=unknown+missing`을 표시. `confirmedShareOfEligible`=positive/전체 eligible, `observedRate`=positive/(positive+negative). 미결을 음성으로 판정하지 않는다. |
| 가격과 실제 지급은? | `commercial.quote`, `intent`, `paid`의 이벤트 수·참여자 수·공급 금액 소계·금액 누락. 견적/의향은 매출이 아니며 이벤트 수는 고객 전환율이 아니다. |
| 변동비 비중은? | `variableCost.components`의 공급 소계/공급 시도/누락 시도. 모든 추적 시도의 비용이 완전해야 totalCost 및 paid 대비 비중을 계산한다. 실패·대기도 포함한다. 미완전하면 소계만 표시하고 총비용/비중은 null. |

모든 비율에 `numerator`, `denominator`, `ratio`를 함께 제공한다. 분모 0은 ratio=null이지 0%나 100%가 아니다. 빈 표본의 절감 분·총비용은 null이다. 비용 미확인은 numerator도 null이다. 분자/분모·미결·누락을 숨긴 비율만 인용하지 않는다.

## 한계와 테스트

이 도구는 원본 증빙·개인정보 비포함·산출물 실재·완료 범위·전 기간 관찰·갱신 결제 성격을 독립 검증하지 않는다. 가명키 중복 방지는 같은 실물에 다른 키를 붙이는 조작까지 막지는 못한다. 통계적 유의성, 월별 구독 상태, 장기 이탈, 복수 갱신, 총이익 또는 목표 달성도 제공하지 않는다. unknown 목록은 크기를 알 수 없어 분모 추정이 불가능하며 불완전 표시와 함께 추적된 산출물 비율만 반환한다. 같은 날 선후관계, 시도 품질을 여러 산출물에 적용하는 한계도 수동 확인해야 한다.

테스트는 빈 표본, 분자·분모, 다중 문안/이미지 혼합, 사용 unknown/null, 산출물 없는 실패, 목록 미확인, 실제 부분 산출물이 있는 실패, 중복 산출물, 잘못된 소수 개수/사용값, 합법적인 소수 분·금액, 완료일과 결제일의 차이, 30일 경계, 2회차 미완료 시작, 미성숙/예정일 도래 갱신 및 실제 결제 연결, 실패 비용, 시간 비교 제외와 CLI 오류를 검증한다. 수동 관찰의 진위까지 테스트한 것은 아니다.
