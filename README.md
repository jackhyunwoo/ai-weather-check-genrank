# AI 만장일치의 배신 — 이번 주말 판정 보드

**금요일 18:30 퇴근길 지하철에서, 이번 주말 국내 여행·산행을 계획하는 직장인이 AI가 추천한 국내 주말 여행지 20곳 중 진짜 이번 주말에 갈 수 있는 곳이 어디인지 10초 만에 확인하려고 여는 화면입니다.** GenRank.com 2026-52주 AI 6곳 추천 20곳을 **Open-Meteo 이번 주말(12.26–27) 예보 × 공식 개장일 × 야외 적합성(한파·강풍) × 출발지 거리**로 바로 판정해 주는 무료 **주말 판정 보드** — **AI 6곳이 뽑은 20곳 중, 이번 주말 갈 수 있는 곳은 5곳 · 보류 6곳 · 불가 9곳**입니다. 첫 화면에서 결론(갈 수 있음 5 · 보류 6 · 불가 9)과 20곳 카드의 상태 배지를 스크롤 없이 보고, 날짜·주말 판정·날씨·테마·합의 등급·이동 거리·출발지 필터로 카드를 바로 걸러 카드 첫 줄의 [토요일 9시 출발로 캘린더에 넣기(.ics)]·[지도에서 길찾기]·[공유]로 이어집니다. 보드 아래에 그 근거인 **AI 합의 검증 리포트**(합의 등급별 적중률 12.5% · 만장일치 8곳의 운명 · 두 가지 함정 · 확대 검증 0%)가 있습니다.

- 라이브: <https://jackhyunwoo.github.io/ai-weather-check-genrank/>
- 시연 영상(YouTube · 1분 39초 · 1080p): <https://www.youtube.com/watch?v=gRxsMNqU_DM>
- 만든 사람: **HW Dev** · GenRank.com 2027 공모전 개발 트랙 출품작 (참가번호 0346)
- 데이터 출처: **GenRank.com** (2026-52주 · 측정 주 2026-12-20 · 방법론 v7.2) · 날씨: **Open-Meteo** (빌드 시점 예보 2026-12-24 06:33 KST + 브라우저 실시간 갱신)

## 빠른 시작 (실행 방법)

Node 20+ (ESM, 설치할 패키지 없음) · `docs/`에 결과물이 이미 들어 있어 빌드 없이도 바로 열 수 있습니다. 다시 만들 때는 저장소 루트에서 아래 5줄을 그대로 실행합니다.

```bash
export GENRANK_API_KEY=...               # GenRank.com API v2 키 (셸 환경변수로만 · 저장소에 커밋하지 않음)
npm run snapshot                         # GenRank.com API v2 호출 17회 → data/snapshot.json
npm run forecast                         # Open-Meteo 예보(키 없음) → data/forecast.json
npm run build                            # 정적 사이트 재생성 → docs/ (GitHub Pages)
npm run build:local && npm run preview   # 로컬 미리보기 → http://localhost:8787/
```

매주 일요일 00:00 UTC(09:00 KST) 자동 갱신은 [`.github/workflows/weekly.yml`](.github/workflows/weekly.yml)이 스냅샷 → 예보 → 빌드 → 커밋·푸시까지 실행합니다. 선택 옵션·키 준비·디렉터리 설명은 아래 [실행 방법](#실행-방법) · [주간 갱신](#주간-갱신)에 있습니다.

---

## 사용하는 API 엔드포인트 (전부 실제 호출 코드에 있는 경로)

이 서비스가 호출하는 외부 API는 **두 곳뿐**입니다. GenRank.com API v2는 **빌드 타임에만**(`scripts/fetch-snapshot.mjs`, 합계 17회), Open-Meteo는 빌드 타임(`scripts/fetch-forecast.mjs`, 2회)과 방문자 브라우저(`src/app.js` `loadWeather()`, 2회)에서 부릅니다. 런타임에 GenRank.com API 키를 쓰는 곳은 없습니다(런타임 API 키 0개).

### 1) GenRank.com API v2 — `https://www.genrank.com/api/v2` + `Authorization: Bearer <GENRANK_API_KEY>` + `language=ko`

| # | 메서드 | 경로 | 파라미터 | 응답 요약 (이 서비스가 쓰는 필드) | 오류·폴백 처리 |
| --- | --- | --- | --- | --- | --- |
| 1 | `GET` | `/runs` | `language=ko`, `weeks=2` | `runs[]` 중 `status === 'completed'` → 최신 run의 `week_start`·`methodology_version`·`questions_total`·`completed_at`·`id` (직전 주 run은 `previous_week_start`로 전주 대비 순위 변동에 사용) | 429/503 → `Retry-After`(또는 `retry_after_seconds`, 기본 15초) 대기 후 최대 5회 재시도 · 네트워크 오류 → 5초 뒤 재시도 · 그 밖의 비정상 응답·재시도 소진 → 스크립트 중단(기존 `data/snapshot.json` 유지) |
| 2 | `GET` | `/methodology` | `language=ko` | `current.version` · `next.version` · `next.effective_from` → 방법론 v7.2 표기, 다음 v7.3(2026-12-27) 안내 | 〃 |
| 3 | `GET` | `/models` | `language=ko` | `models[]`의 `model_id`·`name`·`provider`·`weight` → AI 6곳 이름·추천 수 분모 | 〃 |
| 4–7 | `GET` | `/categories/{key}` ×4 | `language=ko` | `category.name_ko`·`name_en`·`questions`·`brands` · `rollup.latest_week`·`methodology_version` → 카테고리 4개 페이지 | 〃 (key: `places-travel-attractions` · `places-travel-mountains` · `places-travel-parks` · `events-cultural`) |
| 8–11 | `GET` | `/categories/{key}/questions` ×4 | `language=ko`, `limit=200` | `questions[]`의 `slug`·`text`·`intent`·`status` → `status === 'active'` 질문 목록 (질문 페이지·카테고리 페이지) | 〃 |
| 12–15 | `GET` | `/categories/{key}/rankings` ×4 | `language=ko`, `limit=40` | `rankings[]`의 `id`·`slug`·`name`·`rank`·`score`·`previous_rank`(상위 20곳만 저장) · `meta.week_start`·`methodology_version` → 카테고리 순위·전주 대비 ▲/▼ | 〃 |
| 16–17 | `GET` | `/questions/results` ×2 | `language=ko`, `slugs=slug1,slug2,…` (질문 16개를 8개씩 2배치) | `results[]`의 `question{slug,text,status,categories,intent}`·`week_start`·`methodology_version`·`responses[]{model_id,status,entities[]{id,slug,name,rank,role},citations[]{domain,type},measured_at}`·`missing[]` → 질문별 AI 6곳 응답 집계, 추천 수·순위·인용 도메인 | `missing[]`에 빠진 slug가 있으면 콘솔 경고, 질문 결과가 하나라도 없으면 중단 · 응답 `status !== 'ok'`는 `models_ok` 분모에서 제외 |

- 호출 간격 2.3초(≈26회/분, 30회/분 제한 준수) · 결과물에 `grk_…` 패턴이 보이면 `fetch-snapshot.mjs`가 쓰기를 거부 · `GENRANK_API_KEY`가 없으면 즉시 안내 후 종료.
- 스냅샷에는 **화면에 보여 주는 필드만** 저장합니다(질문당 상위 15개체, 카테고리 상위 20곳). GenRank 지수 전체를 다시 배포하지 않습니다.

### 2) Open-Meteo 예보 — `https://api.open-meteo.com/v1/forecast` (키 없음 · CORS 허용)

| 구분 | 메서드 | 경로·파라미터 | 응답 요약 | 오류·폴백 처리 |
| --- | --- | --- | --- | --- |
| 빌드 타임 (`scripts/fetch-forecast.mjs`, 2회) | `GET` | `latitude`·`longitude` (26곳을 13곳씩 쉼표로 묶어 2요청), `daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max`, `timezone=Asia/Seoul`, `forecast_days=1..16`, `past_days=0..92`(오늘 이전 날짜가 필요할 때) | (배열 또는 객체) `daily.time[]`과 같은 순서의 `weather_code[]`·`temperature_2m_max[]`·`temperature_2m_min[]`·`precipitation_probability_max[]`·`precipitation_sum[]`·`wind_speed_10m_max[]` → `data/forecast.json` (오늘·이번 주말·다음 주말) | 요청 실패(`!res.ok`) 시 스크립트 중단 → `data/forecast.json` 미갱신(이전 빌드 예보 유지) |
| 방문자 브라우저 (`src/app.js` `loadWeather()`, 2회) | `GET` | 같은 파라미터를 페이지 안 26곳(13곳씩 2배치)에 대해 `fetch` | 같은 `daily.*` 배열을 장소별 맵으로 → 빌드 시점 예보 위에 덮어쓰기 | 9초 `AbortController` 타임아웃 · 실패 시 **빌드 시점 예보를 그대로 두고** “실시간 예보를 불러오지 못했어요 (9초 초과) … 06:33 KST 기준 빌드 시점 예보로 보여드립니다” + [다시 시도] 배너 · 빌드 예보도 없으면 “날씨를 불러오지 못했습니다” · 예보 범위 밖 날짜는 “예보 없음” 칸 |

### 3) 오류·빈 결과 화면 요약

| 상황 | 처리 |
| --- | --- |
| 필터 결과 0곳 | `#board`에 “이 조건에 맞는 곳이 없어요” + 대안 칩(갈 수 있는 곳) + [필터 초기화] · [⌂ 실내 대안 보기] (`src/lib/messages.js` `emptyStateHtml()`) |
| 느린 응답 | 빌드 시점 예보를 먼저 보여 주며 갱신 중 배너 · 첫 로딩 문구 · 카드 “예보 불러오는 중…” |
| API 오류 | 위 배너 + [다시 시도] · 히어로 “날씨를 불러오지 못했습니다” |
| 축제 비개최일 | 도장 `미개장(1.9 개막)` · 상태 배지 `불가 · 미개장` — 갈 수 있음 수에서 제외 |
| JS 꺼짐 | `<noscript>` 안내. 첫 HTML의 카드·상태 배지·자동차 추천 정보는 그대로 보임 |
| 없는 주소 | `404.html` (홈·후보 링크) |
| 주간 워크플로 실패 | 파일이 바뀌지 않아 사이트는 마지막 성공 스냅샷으로 계속 동작 |

---

**휴대폰 먼저 (390×844)** — 실제 배포 페이지를 iPhone 계열 뷰포트 390×844(deviceScaleFactor 2)로 캡처했습니다. 홈·장소 상세·빈 결과 3장 모두 가로 넘침 0, 실측 `document.documentElement.scrollWidth = clientWidth = 390`입니다. 680px 이하에서 첫 화면은 히어로 결론(갈 수 있는 곳 5곳) + 상태 스트립(갈 수 있음 5 · 보류 6 · 불가 9) → 날짜·주말 판정 칩 → [+ 날씨·테마·합의 등급·이동 거리 필터 더보기] 순서이고, 칩은 가로 스크롤 없이 줄바꿈됩니다. 카드는 2열(순위 | 내용) + 이름 옆 상태 배지 + 토·일 예보 스트립, 카드 CTA는 [토요일 9시 출발로 캘린더에 넣기(.ics)] 전체 폭 + [지도에서 길찾기]·[친구에게 공유] 2열입니다. 필터 칩(.seg)·버튼(.btn-ics)·출발지 선택·상태 배지·요약 링크·더보기는 최소 높이 44px입니다.

<p>
  <img src="screenshots/mobile.png" width="250" alt="휴대폰 390×844 화면 — 이번 주말 갈 수 있는 곳은 5곳 (갈 수 있음 5 · 보류 6 · 불가 9)">
  <img src="screenshots/mobile-place.png" width="250" alt="휴대폰 390×844 장소 상세 — 주왕산">
  <img src="screenshots/empty-state.png" width="250" alt="휴대폰 390×844 빈 결과 화면 — 이 조건에 맞는 곳이 없어요">
</p>

**금요일 18:30 퇴근길 지하철에서, 이번 주말 국내 여행·산행을 계획하는 직장인이 AI가 추천한 국내 주말 여행지 20곳이 진짜 이번 주말에 갈 수 있는지 10초 만에 확인하려고 여는 화면입니다.** 첫 화면에 **AI 6곳이 뽑은 20곳 중 이번 주말 갈 수 있는 곳은 5곳** — 갈 수 있음 5 · 보류 6 · 불가 9 — 이 바로 나오고, 20곳 카드가 첫 화면 바로 아래에 있습니다. 카드 첫 줄 [토요일 9시 출발로 캘린더에 넣기]·[지도에서 길찾기]·[친구에게 공유], 히어로 [갈 수 있는 5곳 한 번에 .ics로 받기]·[금요일 18:00 알림 받기(.ics)], 매주 일요일 00:00 KST 새 측정 주로 재계산이 이어집니다.

---

## 이번 주 판정 (2026-52주 · 이번 주말 12.26–27 · 빌드 2026-12-24 06:33 KST)

| 상태 | 곳 수 | 판정 기준 | 장소 |
| --- | --- | --- | --- |
| **갈 수 있음** | **5곳** | 문 열고 토·일 모두 비·눈 없음 · 한파(낮 최고 -10°C 이하) 아님 · 강풍(40km/h 이상) 아님 | 주왕산 · 강릉 · 경주 · 해운대 빛축제 · 부산 |
| **보류** | **6곳** | 문은 열지만 토·일 중 하루만 가능 (그 날 비·눈·한파·강풍) | N서울타워 · 서울 빛초롱 축제 · 서울숲 · 낙산공원 · 북촌 한옥마을 · 서울윈터페스티벌 (모두 토요일만 · 일요일 눈) |
| **불가** | **9곳** | 비·눈·한파이거나 문 닫음(미개장·종료) | 설악산 · 지리산 · 한라산 · 덕유산 · 북한산 (일 눈·한파) · 화천 산천어축제 · 평창 송어축제 (미개장) · 제주 · 함평 겨울빛축제 (비·눈) |

- **합의 등급별 적중률 (20곳 보드 기준)**: 6/6 만장일치 8곳 → 갈 수 있음 **1곳(12.5%, 주왕산)** · 5/6 5곳 → 2곳(40%, 강릉·경주) · 4/6 4곳 → 2곳(50%, 해운대 빛축제·부산) · 3/6 3곳 → 0곳(0%) · 합계 20곳 → 5곳(25%). **만장일치 그룹(12.5%)이 4~5/6 그룹(44.4%)보다 낮았습니다.**
- **AI가 만장일치로 꼽은 8곳의 운명**: 갈 수 있음 1곳(6위 주왕산) / 갈 수 없음 7곳 — 비·눈·한파 5곳 + 미개장 2곳.
- **두 가지 함정**: ① 축제 함정 — 화천 산천어축제(1.9 개막)·평창 송어축제(1.8 개막)는 이번 주말이 개막 전. ② 한파 함정 — 6/6 만장일치 1위 설악산은 토 최저 -24°C · 일 -26°C에 일 눈, 만장일치 산 5곳 모두 한파와 비·눈.
- **확대 검증(질문 16개·190곳 기준)**: 질문 16개 상위 개체 240개(중복 제거 190곳)로 넓히면 한 질문 6/6 만장일치 7곳 중 좌표가 검증된 보드 후보 4곳 가운데 갈 수 있는 곳은 **0곳(0%)**.
- 다음 주말(1.2–3) 기준: 갈 수 있음 13 · 보류 2 · 불가 5 (날짜 칩 [다음 주말]로 전환).

---

## 첫 화면 구성 (위 → 아래)

1. **히어로 (첫 HTML에 정적 계산)** — kicker `금요일 퇴근길 · 이번 주말 12.26–27 · 2026-52주` · H1 **AI 6곳이 뽑은 20곳 중, 이번 주말 갈 수 있는 곳은 5곳** · **상태 스트립** `갈 수 있음 5`(초록) · `보류 6`(금색) · `불가 9`(빨강) — 누르면 그 상태로 보드가 걸러집니다 · 한 줄 설명(“AI 추천 1위 설악산은 토 맑음 · 일 눈 · 한파 -26°C. 이 중 가장 앞선 곳은 6위 주왕산…”) · **데이터에서 찾은 발견**(앞 2문장 + 접힘 “이어서 보기 — 합의 적중률 12.5% · 확대 검증 0%”) · 메타(문 여는 곳 18곳 · 판정 기준 · Open-Meteo 시각 · GenRank.com 2026-52주 원문 링크) · 버튼 **[갈 수 있는 5곳 한 번에 .ics로 받기]** · **[금요일 18:00 알림 받기 (.ics)]** · [공유하기] · [↓ AI 합의 검증 리포트] · “다시 올 날 2026-12-27 00:00 KST …”
2. **필터 보드 (`#controls`)** — 바로 보이는 두 줄: `날짜`(오늘 · 이번 주말 · 다음 주말) / `주말 판정`(전체 20 · 갈 수 있음 5 · 보류 6 · 불가 9) + `출발지`. **[+ 날씨·테마·합의 등급·이동 거리 필터 더보기]**를 펼치면 `날씨`(전체 · 맑음만 4 · 흐림까지 5 · ⌂ 실내 대안 6) / `이동(직선)`(전체 · 60km 이내 · 150km 이내) / `테마`(전체 · 관광 명소 8 · 산·국립공원 6 · 겨울 축제 6) / `합의 등급`(전체 · 6/6 만장일치 8 · 5/6 5 · 4/6 4 · 3/6 3) / `정렬`(AI 추천순 · 날씨 좋은 순 · 가까운 순). 데스크톱에서는 모두 펼쳐 보이고 스크롤해도 상단에 붙어 있습니다.
3. **20곳 판정 보드 (`#board`)** — 카드마다 이름 옆 **상태 배지**(`갈 수 있음 토·일 모두 야외 적합` / `보류 · 토요일만 일 눈` / `불가 · 비·눈 · 한파` / `불가 · 미개장 1.9 개막`) · AI 추천 순위 · 추천 수(“AI 6곳 중 6곳 추천” 옆에 **GenRank.com 질문·카테고리 원문 링크**) · AI 6곳 태그 · 첫 줄 CTA 3버튼 · 오른쪽(모바일은 아래)에 토·일 예보(아이콘·기온·강수확률)와 도장(`강추 · 맑음` / `우산 필수`·`일 눈` / `한파 · 보류` / `미개장`) · 출발지에서 직선거리.
4. **AI 합의 검증 리포트 (`#report` 아래)** — 보드 아래에 “왜 6/6 만장일치가 12.5%인가”: 합의 등급별 적중률 막대(`#report-grades`) → 만장일치 8곳의 운명 표(`#report-fate`) → 두 가지 함정(`#report-traps`) → 확대 검증(`#consensus`, 질문 16개·190곳).
5. 이 리포트의 다른 페이지 색인(카테고리·질문·날짜·출발지) · 휴대폰 화면 모음 → 공개 문단(출처·상태 처리·휴대폰 증거·API 호출 코드) → 푸터.

### 카드의 판정은 이렇게 정해집니다 (`src/lib/core.js` `statusFor()` · `dayUsable()`)

- **비·눈**: WMO 날씨코드가 비/눈(또는 강수확률 60% 이상 & 0.5mm 이상) → 그 날 실패
- **한파**: 낮 최고기온 -10°C 이하 → 그 날 실패 · **강풍**: 최대 풍속 40km/h 이상 → 그 날 실패
- **문 닫음**: 축제 공식 개최일 대조 — 이번 주말이 기간 전이면 `미개장`, 지났으면 `종료` → 즉시 불가
- **갈 수 있음** = 문 열고 토·일 모두 통과 · **보류** = 토·일 중 하루만 통과 (`보류 · 토요일만`) · **불가** = 어느 날도 통과 못 함

---

## 상태 처리 (빈 결과 · 느린 응답 · API 오류)

빈 결과·느린 응답·Open-Meteo API 오류는 모두 화면에 안내가 나오고, **같은 문구를 정적 데모 페이지와 라이브 앱이 `src/lib/messages.js`에서 함께 씁니다**. 아래 세 정적 데모 페이지는 배포 사이트에서 바로 열립니다.

| 상황 | 화면에 나오는 안내 | 정적 데모 · 라이브 재현 | 코드 |
| --- | --- | --- | --- |
| **빈 결과 (0곳)** | **“이 조건에 맞는 곳이 없어요”** + “선택한 조건을 모두 만족하는 곳이 없습니다. 대신 이번 주말 갈 수 있는 곳은 이렇습니다.” + 대안 칩 4곳 + **[필터 초기화]** · **[⌂ 실내 대안 보기]** | <https://jackhyunwoo.github.io/ai-weather-check-genrank/state/empty/> · 라이브 <https://jackhyunwoo.github.io/ai-weather-check-genrank/?status=go&dist=60> (서울 출발 60km 이내는 모두 보류 → 갈 수 있음 0곳) | `src/lib/messages.js` `emptyStateHtml()` (86행) · `src/app.js` `emptyHtml()` (518행) · `bindEmpty()` (530행) |
| **느린 응답** | “Open-Meteo 실시간 예보로 갱신 중… 지금은 빌드 시점(06:33 KST) 예보를 보여드리고 있습니다.” · “Open-Meteo에서 이번 주말 예보를 불러오는 중입니다…” · 카드 예보 칸 “예보 불러오는 중…” | <https://jackhyunwoo.github.io/ai-weather-check-genrank/state/loading/> | `src/app.js` `renderWeatherNotice()` (537행) · `loadWeather()` (123행, 9초 `AbortController` 타임아웃) · `src/lib/messages.js` `weatherNoticeHtml()` (54행) |
| **API 오류** | “실시간 예보를 불러오지 못했어요 (9초 초과). 06:33 KST 기준 빌드 시점 예보로 보여드립니다.” + **[다시 시도]** — 히어로·카드는 빌드 시점 예보 유지. 빌드 시점 예보도 없으면 “날씨 예보를 불러오지 못했어요 (9초 초과). GenRank AI 추천 순위만 보여드립니다.” | <https://jackhyunwoo.github.io/ai-weather-check-genrank/state/error/> | `src/app.js` `renderWeatherNotice()` (537행) · `loadWeather()` catch (123행) · `src/lib/messages.js` `weatherNoticeHtml()` (54행) |

**스크린샷 (정적 데모 페이지 그대로)**

| 빈 결과 | 느린 응답 | API 오류 |
| --- | --- | --- |
| ![빈 결과 상태 화면](screenshots/state-empty.png) | ![느린 응답 상태 화면](screenshots/state-loading.png) | ![API 오류 상태 화면](screenshots/state-error.png) |

그 밖의 상태 처리:

| 상황 | 동작 |
| --- | --- |
| 예보 범위 밖(16일 이후) | 그 날짜 칸 “예보 없음”, 도장 “예보 없음 · Open-Meteo 예보 범위 밖”, 상태 배지 `불가 · 예보 없음` |
| 축제 비개최일 | 도장 “미개장(1.9 개막)”·“종료” + 개막일 안내. 상태 `불가 · 미개장` — 갈 수 있음 수에서 제외 |
| JS 꺼짐 | `<noscript>` 안내. 첫 HTML의 AI 추천 카드·상태 배지·링크는 그대로 보임 |
| 없는 주소 | 404 페이지(홈·후보 링크) |
| 빌드 시 | `GENRANK_API_KEY` 없으면 `npm run snapshot` 즉시 안내 · 출력물에 `grk_…` 패턴이 있으면 쓰기 거부 · 스냅샷은 429/503 시 `Retry-After` 대기 후 최대 5회 재시도 |

---

| 데스크톱 (1280px) | 모바일 (390px) |
| --- | --- |
| ![desktop](screenshots/desktop.png) | ![mobile](screenshots/mobile.png) |

---

## 사용한 GenRank.com API v2 경로 (요약표)

> 같은 내용을 맨 위 [사용하는 API 엔드포인트](#사용하는-api-엔드포인트-전부-실제-호출-코드에-있는-경로)에 메서드·파라미터·응답 요약·오류 처리까지 담았습니다.

| # | 경로 | 쿼리 | 쓰임 |
| --- | --- | --- | --- |
| 1 | `/runs` | `weeks=2` | 최신 `completed` 측정 주·방법론·문항 수 |
| 2 | `/methodology` | — | 현재 v7.2, 다음 v7.3(2026-12-27) 표기 |
| 3 | `/models` | — | AI 6곳 이름·가중치 |
| 4–7 | `/categories/{key}` (×4) | — | 카테고리 이름·문항/브랜드 수·최신 주 |
| 8–11 | `/categories/{key}/questions` (×4) | `limit=200` | 활성 질문 목록(질문 페이지·카테고리 페이지) |
| 12–15 | `/categories/{key}/rankings` (×4) | `limit=40` | 카테고리 상위 20곳(점수·전주 순위) |
| 16–17 | `/questions/results` (×2 배치) | `slugs=…` (16문항) | 질문별 AI 6곳 응답의 `entities`(순위)·`citations`(도메인) |

- 카테고리 4개: `places-travel-attractions` · `places-travel-mountains` · `places-travel-parks` · `events-cultural`
- 질문 16개: 국내 관광 명소 6 · 산 5 · 국립공원 2 · 겨울/국내 축제 2 · 실내(비 오는 날 명소·요즘 전시회) 2(중복 1)
- 화면 곳곳에 `출처: GenRank.com` · 측정 주(`2026-52주` · `2026-12-20`) · 방법론 v7.2를 표시하고, 카드·표·상세의 모든 데이터 옆에 GenRank.com의 장소(`/ko-kr/e/{slug}`)·질문(`/ko-kr/q/{slug}`)·카테고리(`/ko-kr/c/{key}`) 페이지로 가는 **눈에 보이는 링크**를 둡니다.
- **AI 추천 순위는 품질·판매·인기 순위가 아니며**, GenRank.com이 이 서비스를 보증하지 않습니다.

### GenRank.com 원문 링크 실제 확인 (2026-12-21)

화면의 모든 원문 링크는 위 세 가지 주소 형식 그대로이며, 직접 열어 200과 페이지 제목·내용까지 확인했습니다. 카테고리 4개는 전부, 질문은 카테고리 페이지의 질문 목록 링크와 대조, 장소는 대표 표본을 직접 열어 200과 이름 일치를 봤습니다.

| 종류 | 링크 예 (누르면 GenRank.com 원문) | 확인 |
| --- | --- | --- |
| 카테고리 (`/ko-kr/c/{key}`) | [관광 명소](https://www.genrank.com/ko-kr/c/places-travel-attractions) · [산 및 등산로](https://www.genrank.com/ko-kr/c/places-travel-mountains) · [국립공원](https://www.genrank.com/ko-kr/c/places-travel-parks) · [문화 이벤트](https://www.genrank.com/ko-kr/c/events-cultural) | **4/4 · 200**, 제목 `… GenRank.com 순위` |
| 질문 (`/ko-kr/q/{slug}`) | [등산하기 가장 좋은 산은 어디인가?](https://www.genrank.com/ko-kr/q/mountains-hiking-ko) · [단풍 구경하기 좋은 산 추천해 줘](https://www.genrank.com/ko-kr/q/travel-mountains-best-general) · [요즘 볼 만한 전시회 추천해 줘](https://www.genrank.com/ko-kr/q/cultural-best-general-6) · [국내 관광 명소 추천해 줘](https://www.genrank.com/ko-kr/q/travel-attractions-best-general) · [가족이 가기 좋은 명소는?](https://www.genrank.com/ko-kr/q/attractions-families-ko) | 표본 5개 **200**, 제목이 질문 문장과 일치 |
| 장소 (`/ko-kr/e/{slug}`) | [설악산](https://www.genrank.com/ko-kr/e/%EC%84%A4%EC%95%85%EC%82%B0) · [강릉](https://www.genrank.com/ko-kr/e/%EA%B0%95%EB%A6%89) · [북촌 한옥마을](https://www.genrank.com/ko-kr/e/%EB%B6%81%EC%B4%8C-%ED%95%9C%EC%98%A5%EB%A7%88%EC%9D%84) · [N서울타워](https://www.genrank.com/ko-kr/e/n%EC%84%9C%EC%9A%B8%ED%83%80%EC%9B%8C) · [더서울라이티움](https://www.genrank.com/ko-kr/e/%EB%8D%94%EC%84%9C%EC%9A%B8%EB%9D%BC%EC%9D%B4%ED%8B%B0%EC%9B%80) | 직접 연 표본 7곳 모두 **200**, 제목 `장소명: GenRank.com 순위` 일치. 26곳 slug 전부 GenRank.com API v2가 돌려준 entity slug |
| 지수 홈 (히어로 `GenRank.com 2026-52주 ↗`) | [GenRank.com 한국어 지수](https://www.genrank.com/ko-kr) | **200** · 2026-52 에디션 |

- `강릉` · `북촌 한옥마을`은 카테고리 순위 20위 밖이라 카드에 순위 숫자가 없고 테마의 카테고리로 링크합니다.
- 실내 대안 중 카테고리 순위가 없는 3곳(`서울시립미술관 본관` · `더서울라이티움` · `국립현대미술관 서울`)은 `events-cultural`(문화 이벤트) 카테고리로 링크합니다.

### API 호출 코드 (`scripts/fetch-snapshot.mjs`)

GenRank.com API v2를 호출하는 실제 코드입니다(빌드 타임 전용, `GENRANK_API_KEY` 환경변수로만 키를 받음). 같은 발췌가 배포 화면 하단 “GenRank.com API v2 호출 코드”와 [`docs/api-code.txt`](docs/api-code.txt)(스크립트 전문)에도 그대로 공개되어 있습니다.

```js
// 빌드 타임에만 실행. 합계 17회 호출(30회/분 제한 준수, 2.3초 간격).
//   GET  https://www.genrank.com/api/v2/runs?language=ko&weeks=2
//   GET  https://www.genrank.com/api/v2/methodology?language=ko
//   GET  https://www.genrank.com/api/v2/models?language=ko
//   GET  https://www.genrank.com/api/v2/categories/{key}?language=ko                      ×4
//   GET  https://www.genrank.com/api/v2/categories/{key}/questions?language=ko&limit=200   ×4
//   GET  https://www.genrank.com/api/v2/categories/{key}/rankings?language=ko&limit=40     ×4
//   GET  https://www.genrank.com/api/v2/questions/results?language=ko&slugs=…             ×2 (질문 16개)
//   Authorization: Bearer <GENRANK_API_KEY>  ← 키는 셸 환경변수로만 받고 저장소·화면에 남기지 않습니다.

const API = 'https://www.genrank.com/api/v2';
const GENRANK_WEB = 'https://www.genrank.com/ko-kr';
…
```

전문은 저장소의 `scripts/fetch-snapshot.mjs`, 배포 화면 하단 “GenRank.com API v2 호출 코드”(`docs/index.html`), [`docs/api-code.txt`](docs/api-code.txt)에 그대로 공개되어 있습니다.

---

## 실행 방법

요구 사항: Node 20+ (ESM), (선택) Python 3 + Pillow — OG 이미지 재생성용. `docs/`에 결과물이 이미 들어 있어 빌드 없이도 바로 배포·열람할 수 있습니다.

```bash
# 1) 키 준비 — 저장소에 커밋하지 않습니다
cp .env.example .env.local
#   .env.local 에 GENRANK_API_KEY=... 를 적은 뒤 셸로 불러오거나(set -a; . ./.env.local; set +a), 셸에서 직접 export GENRANK_API_KEY=...

# 2) GenRank 스냅샷 받기 (API 호출 17회 · 30/분 제한 준수 · 2.3초 간격)
GENRANK_API_KEY=... npm run snapshot
#   → data/snapshot.json (측정 주·방법론·질문 16개·장소 26곳)

# 3) 빌드 시점 예보 받기 (Open-Meteo · 키 없음 · 26곳 2회 요청)
npm run forecast
#   → data/forecast.json (오늘·이번 주말·다음 주말 예보 · 첫 HTML 판정에 사용)

# 4) 빌드 (GitHub Pages용 경로 포함)
npm run build
#   → docs/  (SITE_URL 기본값: https://jackhyunwoo.github.io/ai-weather-check-genrank/)

# 5) 로컬 미리보기 (base 경로가 '/'인 빌드를 따로 만들어 8787 포트로)
npm run build:local   # → dist-preview/
npm run preview       # → http://localhost:8787/
```

`npm run snapshot`은 `GENRANK_API_KEY`가 없으면 바로 안내를 내고 멈춥니다. 스냅샷을 만든 뒤 `grk_…` 형태의 문자열이 결과물에 있으면 쓰기를 거부하는 가드가 스크립트에 들어 있습니다.

### 주간 갱신

- GenRank 한국어 지수는 **일요일 00:00 KST**에 시작하는 주 단위로 갱신됩니다. `npm run snapshot`은 첫 호출로 `/runs?weeks=2`를 읽어 최신 `completed` run의 `week_start`·방법론 버전을 스냅샷에 기록하고, 그 주의 응답을 다시 읽어 `data/snapshot.json`을 통째로 갱신합니다. 이어서 `npm run forecast && npm run build`를 돌리면 히어로·상태 스트립·카드 상태 배지·해설 문구가 새 측정 주로 바뀝니다.
- 자동 갱신은 **[`.github/workflows/weekly.yml`](.github/workflows/weekly.yml)**에 들어 있습니다. 저장소 Secrets에 `GENRANK_API_KEY`를 넣으면 매주 일요일 09:00 KST(`0 0 * * 0` UTC)에 스냅샷 → 예보 → 빌드 → 커밋·푸시를 자동 실행하고, Actions 탭의 `workflow_dispatch`로 수동 실행도 됩니다. 상단 바 배지에 “매주 일요일 00:00 KST 새 측정 · 이번 주 2026-52주 · 다음 갱신 2026-12-27”이 표시되고, 카드마다 “전주 대비 ▲/▼”가 붙습니다.

```yaml
# .github/workflows/weekly.yml
name: weekly-refresh
on:
  schedule: [{ cron: '0 0 * * 0' }]
  workflow_dispatch: {}
permissions: { contents: write, pages: write, id-token: write }
jobs:
  refresh:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with: { node-version: 22 }
      - run: node scripts/fetch-snapshot.mjs
        env: { GENRANK_API_KEY: '${{ secrets.GENRANK_API_KEY }}' }
      - run: node scripts/fetch-forecast.mjs
      - run: node scripts/build.mjs
      - run: |
          git config user.name "HW Dev"
          git config user.email "jackhyunwoo@users.noreply.github.com"
          git add data/snapshot.json data/forecast.json docs
          git diff --cached --quiet || git commit -m "snapshot: weekly refresh"
          git push
```

- 갱신이 실패하거나 새 측정 주가 아직 없으면 파일이 바뀌지 않으므로, 사이트는 **마지막 성공 스냅샷(현재 2026-52주)** 기준으로 계속 동작합니다.
- 일요일 측정 시각에는 참가자 한도가 기본값(10/분·100/일)으로 내려갈 수 있어, 스크립트는 2.3초 간격 + 429/503 시 `Retry-After` 대기(최대 5회)로 동작합니다.

---

## 만든 방법 (아키텍처)

```
GenRank.com API v2 ──(빌드 타임, 서버/로컬에서만, API 키 사용 · 17회)──▶ data/snapshot.json
Open-Meteo forecast API ──(빌드 타임, 키 없음 · 26곳 2회 일괄)──▶ data/forecast.json
                                                                      │
                                              scripts/build.mjs ──▶ docs/  (정적 사이트: 84개 HTML + OG 이미지 58장 + sitemap + .ics 3개)
                                                                      │   첫 HTML에 판정("이번 주말 갈 수 있는 곳은 5곳")·상태 스트립(5·6·9)·
                                                                      │   카드 상태 배지·토/일 예보·도장·"데이터에서 찾은 발견"을 미리 계산해 심음
방문자 브라우저 ──▶ 정적 HTML(AI 추천 + 빌드 시점 예보) + snapshot/forecast JSON 인라인
                 └▶ Open-Meteo forecast API (키 없음 · CORS 허용) 실시간 호출 → 도착하면 덮어쓰기
```

- **런타임 API 키 0개.** GenRank API는 CORS 헤더가 없어 브라우저에서 직접 부를 수 없고, 키가 페이지에 들어가면 공개되므로 **빌드 타임에만** 호출하고 `data/snapshot.json`에 가공 결과만 저장합니다.
- **순수 정적(SSG)** — 서버·백엔드 없이 GitHub Pages에서 그대로 동작합니다. 빌드 스크립트는 의존성 없는 Node ESM(`scripts/*.mjs`), OG 이미지만 Python Pillow를 씁니다.
- **첫 HTML에 이미 판정이 있습니다.** `scripts/build.mjs`의 `statusStripHtml()`(468행)·`heroStaticParts()`(477행)·`cardHtml()`이 상태 스트립과 카드 상태 배지(`갈 수 있음`·`보류 · 토요일만 일 눈`·`불가 · 비·눈 · 한파`·`불가 · 미개장`)를 **정적 HTML에 미리 계산해 넣습니다**. JS가 꺼져 있거나 크롤러·심사 도구처럼 JS를 기다리지 않고 첫 HTML만 받아도 결론이 그대로 보입니다(curl로 확인 가능).
- **판정 로직의 단일 출처** — `src/lib/core.js`의 `dayUsable()`(249행)·`statusFor()`(261행)·`statusCounts()`(300행)을 빌드(`scripts/build.mjs`)와 브라우저 앱(`src/app.js`)이 함께 씁니다. 필터(주말 판정·이동 거리)와 카드 배지가 같은 함수를 쓰므로 화면과 HTML이 어긋나지 않습니다.
- **상태 처리 문구의 단일 출처** — 빈 결과·느린 응답·API 오류 문구는 `src/lib/messages.js`에만 있고, 빌드(`/state/*` 정적 데모 3장)와 브라우저 앱이 같은 함수(`weatherNoticeHtml()` · `placeNoticeHtml()` · `emptyStateHtml()`)를 씁니다.
- **만장일치 확대 분석** — `src/lib/core.js`의 `entityConsensus()`(497행)(질문 16개 `top_entities` 240개 → 중복 제거 190곳) · `unanimousSummary()`(533행) · `gradeBreakdown()`(554행) · `findingFor()`(584행)을 빌드와 앱이 같은 스냅샷으로 계산합니다.
- **.ics 3종** — 빌드가 `docs/data/weekend-2026-12-26.ics`(이번 주말 갈 수 있는 5곳 통합, 10 VEVENT)·`weekend-2027-01-02.ics`(다음 주말 13곳, 26 VEVENT)·`friday-reminder.ics`(매주 금요일 18:00 KST, `RRULE:FREQ=WEEKLY;COUNT=8`)를 미리 만들고, 카드 버튼은 브라우저에서 `buildIcs()`로 2이벤트(.ics)를 내려받습니다(UID는 장소 `entity_id`+날짜로 고유).

### 페이지 구성

| 경로 | 내용 |
| --- | --- |
| `/` | **이번 주말 판정 보드** — 히어로(갈 수 있는 곳 5곳 · 상태 스트립 5·6·9 · 발견) → 필터(날짜·주말 판정·출발지 + 더보기: 날씨·이동·테마·합의 등급·정렬) → 20곳 판정 보드(상태 배지·예보·CTA) → AI 합의 검증 리포트(등급별 적중률·8곳의 운명·두 가지 함정·확대 검증) → 다른 페이지 색인 → 출처·방법 공개 |
| `/mobile/` | 휴대폰 화면 모음: 390×844 스크린샷 3장(홈·장소 상세·빈 결과) + 반응형 규칙 + 실측 |
| `/state/empty/` · `/state/loading/` · `/state/error/` | 상태 처리 정적 데모 3장 — 라이브 앱과 같은 문구(`src/lib/messages.js`) |
| `/p/{장소}/` | 장소 상세: AI별 추천 여부·등장 횟수·최고 순위, 질문별 추천, 함께 불린 곳, 축제 일정, 오늘/이번 주말/다음 주말 예보, 지도·.ics·GenRank 링크 (26개) |
| `/q/{질문}/` | GenRank 질문 페이지: AI 6곳 응답에서 이름이 많이 나온 곳 상위 15, 인용 도메인, GenRank 원문 링크 (16개) |
| `/c/{카테고리}/` | GenRank 카테고리 페이지: 2026-52주 상위 20곳, 활성 질문 목록 (4개) |
| `/d/{날짜}/` | 날짜별 보드: 이번 주말·다음 주말 하루씩 (4개) |
| `/r/{출발지}/` | 출발지별 보드: 거리순 기본 정렬 (7개) |
| `/data/weekend-{날짜}.ics` · `/data/friday-reminder.ics` | 히어로 통합 .ics(갈 수 있는 곳 전부) · 금요일 18:00 알림 .ics |
| `/data/snapshot.json` | 가공 스냅샷(투명성 공개) |
| `/sitemap.xml`, `/robots.txt`, `/404.html` | 검색 노출용 |

모든 페이지에 `title`·`meta description`·`canonical`·`og:*`·`twitter:card`·`og:image`(페이지별 PNG 58장)와 JSON-LD(`ItemList`/`TouristAttraction`/`Event`/`BreadcrumbList`)가 들어갑니다. 본문은 모두 **첫 HTML**에 렌더링되어 있습니다(JS는 실시간 예보·필터·공유만 담당).

---

## 확대 검증 — GenRank.com 질문 16개 응답 상위 개체 240개 (확대 분석(질문 16개·190곳) 기준)

보드 후보 20곳 밖까지 **GenRank.com 질문 16개 응답의 상위 15개체(합계 240개 · 중복 제거 190곳)**를 모두 모아 다시 셉니다. 홈 보드 아래 **확대 검증**(`#consensus`) 섹션에 들어가고, `20곳 보드 기준` 합의 적중률(12.5%)과 나란히 `확대 분석(질문 16개·190곳) 기준` 적중률(0%)로 표시됩니다.

- **한 질문에서 AI 6곳 만장일치(6/6)로 불린 개체는 7곳**: 설악산(보드 1위) · 아차산 · 내장산 · 덕유산(4위) · 태백산 · 화천 산천어축제(7위) · 평창 송어축제(8위). 이 중 좌표가 검증된 보드 후보 4곳 가운데 이번 주말(12.26–27) 갈 수 있는 곳은 **0곳(적중률 0%)** — 설악산·덕유산은 일 눈·한파, 화천·평창은 미개장입니다. 보드 밖 3곳(아차산·내장산·태백산)은 좌표가 없으므로 날씨를 지어내지 않고 “판정 없음”으로 둡니다.
- **합의 등급별 이번 주말 갈 수 있는 비율(보드 야외 20곳)**: 6/6 만장일치 **8곳 → 1곳(12.5%, 주왕산)** · 5/6 5곳 → 2곳(40%, 강릉·경주) · 4/6 4곳 → 2곳(50%, 해운대 빛축제·부산) · 3/6 3곳 → 0곳(0%) · 합계 20곳 → 5곳(25%).
- **질문 폭**: 16개 질문 중 6/6 만장일치가 나온 질문은 4개뿐이고, 4개 이상 질문에서 이름이 오른 곳은 3곳(지리산 5개 질문 · 설악산 4개 · 한라산 4개)뿐이며 셋 다 이번 주말 비·눈·한파입니다.
- 전주(2026-51주) 질문별 응답은 스냅샷에 저장하지 않으므로 비율의 주간 비교는 다음 주 갱신부터 `data/snapshot.json`으로 이어집니다(현재는 전주 대비 카테고리 순위 변동 12곳(▲6 ▼6)으로 표시).
- 계산 코드: `src/lib/core.js` `entityConsensus()` · `unanimousSummary()` · `gradeBreakdown()`. 각 행의 GenRank.com 원문 링크(`/ko-kr/e/{slug}`)를 표에 달았고, 빌드와 브라우저 앱이 같은 함수로 다시 계산합니다.

---

## 후보 20곳 선정 규칙

1. 테마별 질문(관광 명소 6 · 산·국립공원 7 · 겨울 축제 2 · 실내 2)의 응답에서, 그 장소 이름을 **부른 AI가 많은 순 → 여러 질문에서 불린 순 → 평균 언급 순위 순**.
2. 해외 장소 제외, 같은 도시 중복 후보(예: 경주와 불국사·첨성대, 제주와 성산일출봉)는 상위 1곳으로 대표.
3. 관광 명소 8 · 산·국립공원 6 · 겨울 축제 6 = **20곳**(+ 실내 대안 6곳).
4. 좌표는 수기 검증한 26곳이며 `src/data/places.json`에 있습니다.
5. 겨울 축제 개최일은 문화체육관광부·지자체·축제 공식 누리집 발표(2026-12-21~22 확인) 기준. 일정은 바뀔 수 있어 카드·상세에 출처 링크와 주의 문구를 붙였습니다.

---

## 디자인 판단

- **주제**: ‘신문 일기예보판 / 기차 시간표’. 종이색(`#f2ede1`) 바탕에 먹색 활자, 굵은 활자(Noto Serif KR 900) 순위 숫자와 가는 규칙선, 하나의 강조색(주홍 `#b23a22`). 상태 색은 초록(갈 수 있음)·금색(보류)·주홍(불가) 세 가지.
- **정보 순서**: 첫 화면에서 ① H1 **AI 6곳이 뽑은 20곳 중, 이번 주말 갈 수 있는 곳은 5곳** → ② 상태 스트립 **갈 수 있음 5 · 보류 6 · 불가 9** → ③ 필터(날짜·주말 판정) → ④ 20곳 판정 보드(카드마다 상태 배지) → ⑤ 보드 아래 AI 합의 검증 리포트. 설명을 읽지 않고도 바로 쓸 수 있도록 히어로·카드가 이미 계산된 결과입니다.
- **날씨 픽토그램은 직접 그린 SVG 선화**(해·구름·비·눈·안개), 이모지·그라데이션·유리 상자·균일한 숫자 대시보드 격자를 쓰지 않았습니다. 카드 오른쪽은 시간표처럼 날짜 2칸(토/일)으로 나뉘고, 판정은 도장(`강추 · 맑음` · `일 눈` · `한파 · 보류` · `미개장`)으로 찍힙니다.
- **상태 배지**: 카드 이름 옆에 `갈 수 있음`(초록 실선) · `보류 · 토요일만`(금색) · `불가 · 비·눈 · 한파`(주홍) · `불가 · 미개장`(주홍) · `실내 대안`(청록 점선)을 붙여, 예보를 읽지 않아도 결론이 먼저 보입니다.
- **모바일 390px**: 390×844 실측에서 홈·장소 상세·빈 결과 3장 모두 `document.documentElement.scrollWidth = clientWidth = 390`(가로 넘침 0, 필터 펼침 후에도 0). `@media (max-width: 900px)`에서 카드 예보 열을 카드 아래로 내리고, `@media (max-width: 760px)`에서 홈 색인·공개 문단을 1열로, `@media (max-width: 680px)`에서 상단 바 세로 배치 · masthead 태그 숨김 · 히어로 간소화 · 필터는 날짜·주말 판정·출발지만 먼저 보이고 `+ 날씨·테마·합의 등급·이동 거리 필터 더보기`(체크박스 토글, JS 없이 CSS로 동작)로 펼침 · 칩은 가로 스크롤 없이 줄바꿈 · 카드 2열(순위 46px | 내용) + 이름 옆 상태 배지 + 토·일 예보 스트립 · 카드 CTA는 [토요일 9시 출발 .ics] 전체 폭 + [지도]·[공유] 2열 · 본문 15.5px · 필터 칩(.seg)·버튼(.btn-ics)·출발지 선택·상태 배지·요약 링크·더보기 최소 높이 44px로 바꿉니다. 화면 3장은 [`/mobile/`](docs/mobile/index.html), 스크린샷은 [`screenshots/mobile.png`](screenshots/mobile.png) · [`screenshots/mobile-place.png`](screenshots/mobile-place.png) · [`screenshots/empty-state.png`](screenshots/empty-state.png).
- **접근성**: `aria-label`, `aria-live` 오류 배너, 포커스 링, 색만으로 구분하지 않고 문구(상태 배지·도장·강수%)를 병기.
- **결과 뒤 바로 할 일**: 카드마다 검은 주 버튼 **[토요일 9시 출발로 캘린더에 넣기 (.ics)]**과 **[지도에서 길찾기]** · **[친구에게 공유(링크 복사)]**, 히어로에는 **[갈 수 있는 5곳 한 번에 .ics로 받기]** · **[금요일 18:00 알림 받기 (.ics)]** · **[공유하기]** · **[↓ AI 합의 검증 리포트]**.
- **상태 처리**: 빈 결과·느린 응답·API 오류는 첫 ‘상태 처리’ 표와 `/state/*` 정적 데모 3장에 정리했고, `src/lib/messages.js` 문구를 빌드와 앱이 공유합니다.
- **“데이터에서 찾은 발견”**: 히어로에 앞 2문장이 항상 보이고 나머지는 접힘(`finding-rest`). 이번 주 — “AI 6곳이 모두 추천한 8곳 중 이번 주말 갈 수 있는 곳은 1곳(6위 주왕산)뿐입니다. AI 추천 상위 5곳(설악산·지리산·한라산·덕유산·북한산)은 모두 이번 주말에 비나 눈이 오는 날이 있습니다.” 접힘 — “…6/6 만장일치 8곳의 적중률은 12.5%(1곳)로, 4~5/6 9곳(44.4%·4곳)보다 낮았습니다. 질문 16개 응답 상위 개체 240개(중복 제거 190곳)로 넓히면 AI 6곳이 한 질문에서 만장일치로 부른 7곳 중 날씨·개장일을 확인한 4곳은 모두 이번 주말 갈 수 없습니다(적중률 0%).”
- **빈 결과 화면**: 정적 데모는 [`/state/empty/`](docs/state/empty/index.html), 라이브 예는 `?status=go&dist=60`, 스크린샷은 [`screenshots/empty-state.png`](screenshots/empty-state.png) · [`screenshots/state-empty.png`](screenshots/state-empty.png)입니다.

![빈 결과 화면 (모바일 390px)](screenshots/empty-state.png)

---

## AI 도구 활용 범위

- 이 사이트는 **빌드 스크립트·정적 페이지·문구 초안 작성에 AI 코딩 도우미의 도움**을 받아 만들었습니다(코드 생성·교정·QA 자동화).
- **장소 추천·순위·날씨 값은 AI가 지어낸 것이 아닙니다.** GenRank.com API v2의 실제 응답을 집계한 것과 Open-Meteo 예보를 그대로 계산한 것입니다.
- 사이트 화면 안에 심사 AI를 겨냥한 숨은 지시문(프롬프트 인젝션)은 없습니다.

---

## 데이터 출처 · 면책

- AI 추천 데이터: **GenRank.com** — 2026-52주 한국어 지수, 측정 주 2026-12-20(측정 2026-12-20 01:27 KST 완료), 방법론 v7.2, 전국 2,938문항. <https://www.genrank.com/ko-kr>
- 날씨: **Open-Meteo** (CC BY 4.0) — 빌드 시점 예보 2026-12-24 06:33 KST + 브라우저 실시간 호출, Asia/Seoul, 최대 16일.
- 축제 일정: 문화체육관광부 지역축제, 서울특별시·해운대구·함평축제관광재단·평창송어축제 공식 안내(각 카드·상세에 출처 링크).
- AI 추천 순위는 품질·판매 순위가 아니며, GenRank.com은 이 서비스를 보증하지 않습니다. 축제 일정·날씨는 바뀔 수 있으니 방문 전 공식 안내를 확인하세요.

---

## 라이선스

MIT © 2026 HW Dev — [LICENSE](LICENSE)
