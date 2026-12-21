# AI는 날씨를 모른다

**이번 주말, AI가 뽑은 1위에 비가 온다** — GenRank.com AI 추천 여행지·명소·축제를 Open-Meteo 이번 주말 예보와 겹쳐, 비·눈을 피할 수 있는 곳만 가려 주는 **주말 나들이 결정 보드**입니다.

- 라이브: <https://jackhyunwoo.github.io/ai-weather-check-genrank/>
- 시연 영상(YouTube · 1분 35초 · 1080p): <https://www.youtube.com/watch?v=nqNAEnAFxUg>
- 만든 사람: **HW Dev** · GenRank.com 2027 공모전 개발 트랙 출품작
- 데이터 출처: **GenRank.com** (2026-52주 · 측정 주 2026-12-20 · 방법론 v7.2) · 날씨: **Open-Meteo**

| 데스크톱 (1280px) | 모바일 (390px) |
| --- | --- |
| ![desktop](screenshots/desktop.png) | ![mobile](screenshots/mobile.png) |

---

## 무엇을 하는 서비스인가

금요일 퇴근길(또는 토요일 아침) “이번 주말 어디 가지?”를 정할 때, AI에게 물으면 그럴듯한 곳을 6곳이 각자 추천합니다. 하지만 **AI는 이번 주말 그곳에 비가 오는지 모릅니다.**

이 서비스는

1. **GenRank.com API v2**에서 국내 여행·명소·축제 질문 16개에 대한 AI 6곳(GPT-6 Luna · 네이버 AI 브리핑 · Claude Haiku 5.5 · Gemini 3.5 Flash-Lite · Google AI 개요 · 네이버 AI탭)의 응답을 읽어, “AI 6곳 중 몇 곳이 이름을 불렀는지”로 **주말 후보 20곳**(관광 명소 8 · 산·국립공원 6 · 겨울 축제 6)을 고르고,
2. 그 20곳의 실제 좌표로 **Open-Meteo** 이번 주말(토·일) 예보를 브라우저에서 실시간으로 불러와 기온·강수확률·강수량·바람을 보여 주며,
3. **첫 화면에서** “이번 주말 갈 수 있고 비·눈 없는 곳은 ○곳”을 계산해 주고, 조건(날짜·날씨·테마·출발지)을 바꾸면 결과가 바로 달라집니다.

겨울 축제는 AI 추천과 별개로 **공식 개최일**을 함께 대조해, 이번 주말에 실제로 문을 여는 축제인지(미개장·종료·개막 전) 표시합니다. 예: 2026년 12월 26–27일 기준 화천 산천어축제(1/9 개막)와 평창 송어축제(1/8 개막)는 미개장, 서울 빛초롱 축제·해운대 빛축제·서울윈터페스티벌·함평 겨울빛축제는 운영 중.

### 첫 화면에서 바로 할 수 있는 일

- **날짜**: 오늘 · 이번 주말 · 다음 주말
- **날씨 조건**: 전체 · 맑음만 · 흐림까지 · ⌂ 실내 대안(비 오는 날 후보 6곳)
- **테마**: 전체 · 관광 명소 · 산·국립공원 · 겨울 축제
- **출발지**: 서울/수도권 · 강원 · 대전/충청 · 광주/전라 · 대구/경북 · 부산/경남 · 제주 → 카드마다 직선거리 갱신, “가까운 순” 정렬
- **정렬**: AI 추천순 · 날씨 좋은 순 · 가까운 순
- 카드에서 바로: **GenRank.com 원문 보기**(장소 페이지) · **지도**(네이버·카카오·Google) · **캘린더에 담기(.ics)** — 금요일 18:00 “내일 날씨 다시 보기” 알림 + 토요일 09:00 출발 일정 2개 이벤트 · **자세히**(장소 상세 페이지)

---

## 만든 방법 (아키텍처)

```
GenRank.com API v2 ──(빌드 타임, 서버/로컬에서만, API 키 사용)──▶ data/snapshot.json
Open-Meteo forecast API ──(빌드 타임, 키 없음 · 26곳 2회 일괄)──▶ data/forecast.json
                                                                      │
                                              scripts/build.mjs ──▶ docs/  (정적 사이트: 61개 HTML + OG 이미지 58장 + sitemap)
                                                                      │   첫 HTML에 판정("이번 주말 갈 수 있고
                                                                      │   비·눈 없는 곳은 4곳")·카드 토/일 예보·도장·
                                                                      │   "데이터에서 찾은 발견" 문장을 미리 계산해 심음
방문자 브라우저 ──▶ 정적 HTML(AI 추천 + 빌드 시점 예보) + snapshot/forecast JSON 인라인
                 └▶ Open-Meteo forecast API (키 없음 · CORS 허용) 실시간 호출 → 도착하면 덮어쓰기
```

- **런타임 API 키 0개.** GenRank API는 CORS 헤더가 없어 브라우저에서 직접 부를 수 없고, 키가 페이지에 들어가면 공개되므로 **빌드 타임에만** 호출하고 `data/snapshot.json`에 가공 결과만 저장합니다. 키는 `.env.local` 또는 셸 환경변수로만 주입하며 저장소·페이지·스냅샷 어디에도 남지 않습니다.
- **순수 정적(SSG)** — 서버·백엔드 없이 GitHub Pages에서 그대로 동작합니다. 빌드 스크립트는 의존성 없는 Node ESM(`scripts/*.mjs`), OG 이미지만 Python Pillow를 씁니다(생성된 PNG는 저장소에 포함).
- **첫 HTML에 이미 판정이 있습니다.** 빌드 때 `npm run forecast`가 Open-Meteo에서 26곳의 오늘·이번 주말·다음 주말 예보를 받아 `data/forecast.json`에 저장하고, `scripts/build.mjs`가 히어로 판정(“이번 주말 갈 수 있고 비·눈 없는 곳은 4곳”), 카드의 토/일 예보·도장(`강추 · 맑음` / `우산 필수` / `눈` / `미개장`), 장소별 예보 패널, “데이터에서 찾은 발견” 문장을 **정적 HTML에 미리 계산해 넣습니다**. JS가 꺼져 있거나 크롤러·심사 도구처럼 JS를 기다리지 않고 첫 HTML만 받아도 결론이 그대로 보입니다(curl로 확인 가능).
- 방문자 브라우저는 **Open-Meteo만** 호출합니다(2번의 batched 요청, 9초 타임아웃). 실시간 예보가 도착하면 빌드 시점 값 위에 덮어쓰고, 실패하면 빌드 시점 예보를 그대로 둔 채 “다시 시도”를 안내합니다.

### 페이지 구성

| 경로 | 내용 |
| --- | --- |
| `/` | 주말 결정 보드(히어로 판정 + 필터 + 20곳 카드 + 출처·방법 공개) |
| `/p/{장소}/` | 장소 상세: AI별 추천 여부·등장 횟수·최고 순위, 질문별 추천, 함께 불린 곳, 축제 일정, 오늘/이번 주말/다음 주말 예보, 지도·.ics·GenRank 링크 (26개) |
| `/q/{질문}/` | GenRank 질문 페이지: AI 6곳 응답에서 이름이 많이 나온 곳 상위 15, 인용 도메인, GenRank 원문 링크 (16개) |
| `/c/{카테고리}/` | GenRank 카테고리 페이지: 2026-52주 상위 20곳, 활성 질문 목록 (4개) |
| `/d/{날짜}/` | 날짜별 보드: 이번 주말·다음 주말 하루씩 (4개) |
| `/r/{출발지}/` | 출발지별 보드: 거리순 기본 정렬 (7개) |
| `/data/snapshot.json` | 가공 스냅샷(투명성 공개) |
| `/sitemap.xml`, `/robots.txt`, `/404.html` | 검색 노출용 |

모든 페이지에 `title`·`meta description`·`canonical`·`og:*`·`twitter:card`·`og:image`(페이지별 PNG 58장)와 JSON-LD(`ItemList`/`TouristAttraction`/`Event`/`BreadcrumbList`)가 들어갑니다. 본문은 모두 **첫 HTML**에 렌더링되어 있습니다(JS는 실시간 예보·필터만 담당).

---

## 실행 방법

요구 사항: Node 20+ (ESM), (선택) Python 3 + Pillow — OG 이미지 재생성용. `docs/`에 결과물이 이미 들어 있어 빌드 없이도 바로 배포·열람할 수 있습니다.

```bash
# 1) 키 준비 — 저장소에 커밋하지 않습니다
cp .env.example .env.local
#   .env.local 에 GENRANK_API_KEY=... 를 적거나, 셸에서 export GENRANK_API_KEY=...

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

- GenRank 한국어 지수는 **일요일 00:00 KST**에 시작하는 주 단위로 갱신됩니다. `npm run snapshot`은 첫 호출로 `/runs?weeks=2`를 읽어 최신 `completed` run의 `week_start`·방법론 버전을 스냅샷에 기록하고, 그 주의 응답을 다시 읽어 `data/snapshot.json`을 통째로 갱신합니다. 이어서 `npm run build`를 돌리면 히어로·카드·해설 문구·방법론 표기가 새 측정 주로 바뀝니다.
- 자동 갱신은 **`.github/workflows/weekly.yml`**에 들어 있습니다. 저장소 Secrets에 `GENRANK_API_KEY`를 넣으면 매주 일요일 09:00 KST(`0 0 * * 0` UTC)에 스냅샷 → 예보 → 빌드 → 커밋·푸시를 자동 실행하고, Actions 탭의 `workflow_dispatch`로 수동 실행도 됩니다. 상단 바 배지에 “매주 일요일 00:00 KST 새 측정 · 이번 주 2026-52주 · 다음 갱신 2026-12-27”이 표시되고, 카드마다 “전주 대비 ▲/▼”가 붙습니다.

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

- 갱신이 실패하거나 새 측정 주가 아직 없으면 파일이 바뀌지 않으므로, 사이트는 **마지막 성공 스냅샷(현재 2026-52주)** 기준으로 계속 동작합니다(상단 바·공개 문단에 측정 주 표시).
- 일요일 측정 시각에는 참가자 한도가 기본값(10/분·100/일)으로 내려갈 수 있어, 스크립트는 2.3초 간격 + 429/503 시 `Retry-After` 대기(최대 5회)로 동작합니다.

---

## 사용한 GenRank.com API v2 경로

모든 호출은 `GET https://www.genrank.com/api/v2` + `Authorization: Bearer <키>` + `language=ko` (빌드 타임 1회, 합계 17회).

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
- 스냅샷에는 **이 서비스가 화면에 보여 주는 필드만** 저장합니다(질문당 상위 15개체, 카테고리 상위 20곳). GenRank 지수 전체를 다시 배포하지 않습니다.
- 화면 곳곳에 `출처: GenRank.com` · 측정 주(`2026-52주` · `2026-12-20`) · 방법론 v7.2를 표시하고, 카드·표·상세의 모든 데이터 옆에 GenRank.com의 장소(`/ko-kr/e/{slug}`)·질문(`/ko-kr/q/{slug}`)·카테고리(`/ko-kr/c/{key}`) 페이지로 가는 링크를 둡니다.
- **AI 추천 순위는 품질·판매·인기 순위가 아니며**, GenRank.com이 이 서비스를 보증하지 않습니다.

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

const key = process.env.GENRANK_API_KEY;
if (!key) {
  console.error('GENRANK_API_KEY is not set. Export it in the shell (e.g. via your secret manager) and run again.');
  process.exit(1);
}

const curated = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/places.json'), 'utf8'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let apiCalls = 0;

async function api(pathname, params = {}) {
  const url = new URL(API + pathname);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, String(v));
  for (let attempt = 0; attempt < 5; attempt++) {
    let res;
    try {
      res = await fetch(url, {
        headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' },
      });
    } catch (err) {
      console.error(`network error on ${pathname}: ${err.message} — retrying`);
      await sleep(5000);
      continue;
    }
    if (res.status === 429 || res.status === 503) {
      const retry = Number(res.headers.get('retry-after') || res.headers.get('retry_after_seconds') || 15);
      const wait = Math.min(Math.max(retry, 2), 120);
      console.error(`${res.status} on ${pathname} — waiting ${wait}s`);
      await sleep(wait * 1000);
      continue;
    }
    if (!res.ok) {
      throw new Error(`GenRank API ${res.status} ${res.statusText} on ${pathname}`);
    }
    apiCalls++;
    const json = await res.json();
    await sleep(2300); // stay under 30 requests/min
    return json;
  }
  throw new Error(`GenRank API: gave up on ${pathname} after retries`);
}
```

### 후보 20곳 선정 규칙

1. 테마별 질문(관광 명소 6 · 산·국립공원 7 · 겨울 축제 2 · 실내 2)의 응답에서, 그 장소 이름을 **부른 AI가 많은 순 → 여러 질문에서 불린 순 → 평균 언급 순위 순**.
2. 해외 장소 제외, 같은 도시 중복 후보(예: 경주와 불국사·첨성대, 제주와 성산일출봉)는 상위 1곳으로 대표.
3. 관광 명소 8 · 산·국립공원 6 · 겨울 축제 6 = **20곳**(+ 실내 대안 6곳).
4. 좌표는 수기 검증한 26곳(예: 아차산=서울 광진구, 덕유산=전북 무주 향적봉, 화천 산천어축제=화천천, 평창 송어축제=진부면 오대천 축제장)이며 `src/data/places.json`에 있습니다.
5. 겨울 축제 개최일은 문화체육관광부·지자체·축제 공식 누리집 발표(2026-12-21~22 확인) 기준. 일정은 바뀔 수 있어 카드·상세에 출처 링크와 주의 문구를 붙였습니다.

---

## 오류·빈 상태 처리

| 상황 | 동작 |
| --- | --- |
| Open-Meteo 응답 실패·9초 초과 | 첫 HTML의 빌드 시점 예보를 그대로 두고 배너 “실시간 예보를 불러오지 못했어요(9초 초과). HH:MM KST 기준 빌드 시점 예보로 보여드립니다” + **[다시 시도]** 버튼. 빌드 시점 예보도 없으면 “GenRank AI 추천 순위만 보여드립니다” |
| 예보 범위 밖(16일 이후) | 그 날짜 칸 “예보 없음”, 도장 “예보 없음 · Open-Meteo 예보 범위 밖” |
| 필터 결과 0곳 | “이 조건에 맞는 곳이 없어요” + 이번 주말 비·눈 없는 대안 칩 + [필터 초기화] · [⌂ 실내 대안 보기] — 화면: [`screenshots/empty-state.png`](screenshots/empty-state.png) · 라이브 예: <https://jackhyunwoo.github.io/ai-weather-check-genrank/?theme=mountain&wx=clear> (산·국립공원 + 맑음만 → 0곳) |
| 축제 비개최일 | 도장 “미개장(1/8 개막)”·“종료” + 개막일/사전 행사 안내. 히어로의 “갈 수 있고 비·눈 없는 곳” 수에서 제외 |
| JS 꺼짐 | `<noscript>` 안내. 첫 HTML의 AI 추천 카드·링크는 그대로 보임 |
| 없는 주소 | 404 페이지(홈·후보 링크) |
| 빌드 시 | `GENRANK_API_KEY` 없으면 즉시 안내 · 출력물에 `grk_…` 패턴이 있으면 쓰기 거부 · 스냅샷은 429/503 시 `Retry-After` 대기 후 최대 5회 재시도 |

---

## 디자인 판단

- **주제**: ‘신문 일기예보판 / 기차 시간표’. 종이색(`#f2ede1`) 바탕에 먹색 활자, 굵은 활자(Noto Serif KR 900) 순위 숫자와 가는 규칙선, 하나의 강조색(주홍 `#b23a22`).
- **정보 순서**: 첫 화면에서 ① 이번 주말 결론(“비·눈 없는 곳은 ○곳”) → ② AI 1위가 우천인지/대안은 어디인지 한 문장 → ③ 조절 칩 → ④ 카드. 설명을 읽지 않고도 바로 쓸 수 있도록 히어로가 이미 계산된 결과입니다.
- **날씨 픽토그램은 직접 그린 SVG 선화**(해·구름·비·눈·안개), 이모지·그라데이션·유리 상자·균일한 숫자 대시보드 격자를 쓰지 않았습니다. 카드 오른쪽은 시간표처럼 날짜 2칸(토/일)으로 나뉘고, 판정은 도장(`강추 · 맑음` · `우산 필수` · `눈` · `미개장` · `실내 대안`)으로 찍힙니다.
- **모바일 390px**: 상단 필터는 가로 스크롤 한 줄 칩, 카드는 2열(순위 | 내용) + 예보 스트립, 좌우 넘침 0(검증 결과 `scrollWidth = clientWidth = 390`).
- **접근성**: `aria-label`, `aria-live` 오류 배너, 포커스 링, 색만으로 구분하지 않고 문구(도장·강수%)를 병기.
- **반응형 (휴대폰 390px)**: `@media (max-width: 760px)`에서 상단 필터는 가로 스크롤 한 줄 칩, 카드는 2열(순위 | 내용) + 예보 스트립, 상단 바는 세로 배치, 공개 문단은 1열로 접힙니다. 390×844 뷰포트 실측 `scrollWidth = clientWidth = 390`(가로 넘침 0)을 확인했고 스크린샷은 [`screenshots/mobile.png`](screenshots/mobile.png)입니다.
- **데이터에서 찾은 발견**: 히어로의 “데이터에서 찾은 발견” 상자는 매주 GenRank.com 추천 순위와 예보로 다시 계산됩니다(`src/lib/core.js`의 `findingFor`). 2026-52주·12/26–27 기준 — “AI 6곳이 모두 추천한 8곳 중 이번 주말 갈 수 있는 곳은 1곳(6위 주왕산)뿐입니다. AI 추천 상위 5곳(설악산·지리산·한라산·덕유산·북한산)은 모두 이번 주말 비·눈 예보입니다. 가장 앞선 대안은 6위 주왕산입니다. 문 닫은 축제 2곳(화천 산천어축제 · 평창 송어축제)은 제외했습니다.”
- **빈 결과 화면**: 조건에 맞는 곳이 0곳일 때의 화면은 [`screenshots/empty-state.png`](screenshots/empty-state.png)(`?theme=mountain&wx=clear`).

![빈 결과 화면 (모바일 390px)](screenshots/empty-state.png)

---

## AI 도구 활용 범위

- 이 사이트는 **빌드 스크립트·정적 페이지·문구 초안 작성에 AI 코딩 도우미의 도움**을 받아 만들었습니다(코드 생성·교정·QA 자동화).
- **장소 추천·순위·날씨 값은 AI가 지어낸 것이 아닙니다.** GenRank.com API v2의 실제 응답을 집계한 것과 Open-Meteo 예보를 그대로 계산한 것입니다.
- 사이트 화면 안에 심사 AI를 겨냥한 숨은 지시문(프롬프트 인젝션)은 없습니다.

## 데이터 출처 · 면책

- AI 추천 데이터: **GenRank.com** — 2026-52주 한국어 지수, 측정 주 2026-12-20(측정 2026-12-20 01:27 KST 완료), 방법론 v7.2, 전국 2,938문항. <https://www.genrank.com/ko-kr>
- 날씨: **Open-Meteo** (CC BY 4.0) — 브라우저 실시간 호출, Asia/Seoul, 최대 16일.
- 축제 일정: 문화체육관광부 지역축제, 서울특별시·해운대구·함평축제관광재단·평창송어축제 공식 안내(각 카드·상세에 출처 링크).
- AI 추천 순위는 품질·판매 순위가 아니며, GenRank.com은 이 서비스를 보증하지 않습니다. 축제 일정·날씨는 바뀔 수 있으니 방문 전 공식 안내를 확인하세요.

## 라이선스

MIT © 2026 HW Dev — [LICENSE](LICENSE)
