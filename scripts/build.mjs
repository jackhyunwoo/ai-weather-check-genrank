#!/usr/bin/env node
/**
 * Static site generator — reads data/snapshot.json and writes the whole site
 * (HTML per page, sitemap, robots, JSON-LD, assets, OG manifest).
 *
 *   npm run build            → docs/  (SITE_URL defaults to the GitHub Pages URL)
 *   SITE_URL=http://localhost:8787/ OUT_DIR=dist-preview npm run build
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  escapeHtml,
  genrankCategoryUrl,
  genrankEntityUrl,
  genrankQuestionUrl,
  mapLinks,
  fmtMD,
  fmtLongKo,
  fmtMDKo,
  datesForMode,
  addDays,
  dowOf,
  DOW_KO,
  kstDateStr,
  kstTimeStr,
  weekLabel,
  parseDateStr,
  classifyDay,
  verdictFor,
  openStateFor,
  haversineKm,
  findingFor,
  unanimousSummary,
  gradeBreakdown,
  statusFor,
  statusCounts,
  buildMultiIcs,
  buildFridayReminderIcs,
  GR_WEB,
} from '../src/lib/core.js';
import { cardHtml, wxBlockHtml } from '../src/lib/card.js';
import { STATE_MSG, weatherNoticeHtml, placeNoticeHtml, emptyStateHtml } from '../src/lib/messages.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const SITE_URL = (process.env.SITE_URL || 'https://jackhyunwoo.github.io/ai-weather-check-genrank/').replace(/\/?$/, '/');
const BASE = new URL(SITE_URL).pathname; // '/' or '/ai-weather-check-genrank/'
const OUT = path.resolve(ROOT, process.env.OUT_DIR || 'docs');

const snap = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/snapshot.json'), 'utf8'));
const { meta, site, origins, models, themes, categories, questions, places } = snap;
const themeById = new Map(themes.map((t) => [t.id, t]));
const categoryByKey = new Map(categories.map((c) => [c.key, c]));
const questionBySlug = new Map(questions.map((q) => [q.slug, q]));
const placeById = new Map(places.map((p) => [p.id, p]));
const placeBySlug = new Map(places.map((p) => [p.slug, p]));
const outdoor = places.filter((p) => p.theme !== 'indoor').sort((a, b) => a.ai_rank - b.ai_rank);
const indoor = places.filter((p) => p.theme === 'indoor').sort((a, b) => a.indoor_rank - b.indoor_rank);

const BUILD_TODAY = kstDateStr();
const thisWeekend = datesForMode('weekend', BUILD_TODAY);
const nextWeekend = datesForMode('next', BUILD_TODAY);

function dateSpanText(ds) {
  const a = parseDateStr(ds[0]);
  const b = parseDateStr(ds[1]);
  return a.m === b.m ? `${a.m}.${a.d}–${b.d}` : `${a.m}.${a.d}–${b.m}.${b.d}`;
}
const WEEKEND_SPAN = dateSpanText(thisWeekend);

const abs = (p) => SITE_URL + p;
const enc = (s) => encodeURIComponent(s);
const pPath = (id) => `p/${enc(id)}/`;
const qPath = (slug) => `q/${enc(slug)}/`;
// on-disk paths keep the raw Korean names; URLs above are percent-encoded
const pFile = (id) => `p/${id}/`;
const qFile = (slug) => `q/${slug}/`;
const cPath = (key) => `c/${enc(key)}/`;
const dPath = (date) => `d/${date}/`;
const rPath = (id) => `r/${enc(id)}/`;

const outFiles = [];
function write(relPath, content) {
  const full = path.join(OUT, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  outFiles.push(relPath);
}

/* ------------------------------------------------------------------ */
/* small formatting helpers                                            */
/* ------------------------------------------------------------------ */

const kstDateTime = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
  const time = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
  return `${date} ${time}`;
};
const measuredKst = kstDateTime(meta.measured_at).split(' ')[0];
const fetchedKst = kstDateTime(meta.fetched_at);
const WEEKLBL = weekLabel(meta.week_start);
const PREVWEEKLBL = meta.previous_week_start ? weekLabel(meta.previous_week_start) : null;
const NEXT_WEEK_START = addDays(meta.week_start, 7); // next Sunday 00:00 KST measurement

/* ------------------------------------------------------------------ */
/* build-time weather (Open-Meteo snapshot → data/forecast.json)       */
/* ------------------------------------------------------------------ */

const FORECAST_PATH = path.join(ROOT, 'data/forecast.json');
const FORECAST = fs.existsSync(FORECAST_PATH) ? JSON.parse(fs.readFileSync(FORECAST_PATH, 'utf8')) : null;
const FORECAST_TIME_KST = FORECAST?.fetched_at ? kstTimeStr(new Date(FORECAST.fetched_at)) : '';
const FORECAST_DATE_KST = FORECAST?.fetched_at ? kstDateTime(FORECAST.fetched_at) : '';
const SEOUL_ORIGIN = origins.find((o) => o.id === 'seoul') || origins[0];

function wxDaysFor(place, dates) {
  const dm = FORECAST?.byPlace?.[place.id] || {};
  return dates.map((date) => {
    const row = dm[date];
    if (!row) return { date, code: null, kind: 'missing', level: 'missing', label: '예보 없음', precip: false, tmin: null, tmax: null, prob: null, mm: null, wind: null, cold: false, windy: false };
    return classifyDay({ date, ...row });
  });
}

function staticWxView(place, dates, originObj = SEOUL_ORIGIN) {
  const days = wxDaysFor(place, dates);
  const open = openStateFor(place, dates);
  const missingAll = days.every((d) => d.level === 'missing');
  const verdict = missingAll
    ? { tone: 'closed', stamp: '예보 없음', detail: 'Open-Meteo 예보 범위 밖', dry: false, allClearLike: false, precip: false, cold: false, windy: false, score: -100, days }
    : verdictFor(place, days, open);
  return {
    days,
    verdict,
    open,
    distanceKm: haversineKm(originObj.lat, originObj.lon, place.lat, place.lon),
    originShort: originObj.short,
    mode: dates.length === 2 ? 'weekend' : 'date',
  };
}

/** Shared hero numbers for the upcoming weekend (default origin 서울/수도권). Round 8: 3단계 판정. */
function weekendHeroStatic() {
  const dates = thisWeekend;
  const views = new Map(outdoor.map((p) => [p.id, staticWxView(p, dates)]));
  const st = new Map(outdoor.map((p) => [p.id, statusFor(p, views.get(p.id).days, views.get(p.id).open)]));
  let eligible = 0;
  const closed = [];
  for (const p of outdoor) {
    const v = views.get(p.id);
    if (v.open && v.open.state !== 'open') {
      closed.push(p);
      continue;
    }
    eligible++;
  }
  const go = outdoor.filter((p) => st.get(p.id).key === 'go');
  const hold = outdoor.filter((p) => st.get(p.id).key === 'hold');
  const no = outdoor.filter((p) => st.get(p.id).key === 'no');
  const counts = { go: go.length, hold: hold.length, no: no.length };
  const sorted = outdoor.slice().sort((a, b) => a.ai_rank - b.ai_rank);
  const topPlace = sorted[0];
  const tv = views.get(topPlace.id);
  const dryBest = sorted.find((p) => st.get(p.id).key === 'go');
  const extra = { expansion: unanimousSummary(snap, views), grades: gradeBreakdown(outdoor, views) };
  return { views, st, counts, go, hold, no, eligible, dry: go.length, clear: go.filter((p) => views.get(p.id).verdict.allClearLike).length, closed, topPlace, tv, dryBest, dates, extra, finding: findingFor(outdoor, views, models.length, '이번 주말', extra) };
}
const HERO_WEEKEND = FORECAST ? weekendHeroStatic() : null;
const CONSENSUS = HERO_WEEKEND ? { expansion: HERO_WEEKEND.extra.expansion, grades: HERO_WEEKEND.extra.grades } : null;

/* ------------------------------------------------------------------ */
/* Round 7 repositioning — 「AI 만장일치의 배신」 weekly verdict report   */
/* ------------------------------------------------------------------ */

const BRAND = 'AI 만장일치의 배신';

/** 6/6 unanimity row of the 20-place board (gradeBreakdown). */
function g6Stat() {
  return (CONSENSUS?.grades || []).find((g) => g.grade === models.length) || { grade: models.length, total: 0, pass: 0, rate: 0, passNames: [] };
}
function workTagline() {
  const c = HERO_WEEKEND ? HERO_WEEKEND.counts : { go: 0, hold: 0, no: 0 };
  return `AI ${models.length}곳 추천 ${outdoor.length}곳 → 이번 주말 갈 수 있음 ${c.go} · 보류 ${c.hold} · 불가 ${c.no}`;
}
function workTitle() {
  const c = HERO_WEEKEND ? HERO_WEEKEND.counts : { go: 0, hold: 0, no: 0 };
  return `${BRAND} — 이번 주말 판정 보드: 갈 수 있는 곳 ${c.go}곳·보류 ${c.hold}곳·불가 ${c.no}곳`;
}
const rateText = (r) => (r == null ? '–' : Number.isInteger(r) ? String(r) : r.toFixed(1));
const RANK_MOVES = places.filter((p) => {
  const c = p.category_ranks?.[0];
  return c && c.previous_rank != null && c.previous_rank !== c.rank;
}).length;
const DOWN_MOVES = places.filter((p) => {
  const c = p.category_ranks?.[0];
  return c && c.previous_rank != null && c.previous_rank < c.rank;
}).length;

function themeName(id) {
  return themeById.get(id)?.name || id;
}

function jsonForScript(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c');
}

/* ------------------------------------------------------------------ */
/* shared chrome                                                       */
/* ------------------------------------------------------------------ */

const TOPBAR = `
<div class="topbar">
  <div class="wrap">
    <span><a href="${BASE}">${BRAND}</a> · <span>HW Dev</span></span>
    <span class="tb-right"><span class="tb-badge" title="GenRank 한국어 지수는 일요일 00:00 KST에 새 주로 바뀌니다">매주 일요일 00:00 KST 새 측정 · 이번 주 ${escapeHtml(WEEKLBL)} · 다음 갱신 ${escapeHtml(NEXT_WEEK_START)}</span><span class="tb-detail"> · 측정 ${escapeHtml(meta.week_start)} · 방법론 v${escapeHtml(meta.methodology_version)}</span></span>
  </div>
</div>`;

const MASTHEAD = `
<header class="masthead">
  <div class="wrap">
    <a class="brand" href="${BASE}">AI 만장일치의 <span class="brand-hl">배신</span></a>
    <div class="masthead-side">
      <div class="masthead-kicker">주말 판정 보드 · AI 추천 × 날씨 × 개장일</div>
      <p class="masthead-tag">${escapeHtml(workTagline())}</p>
    </div>
  </div>
</header>`;

const FOOTER = `
<footer class="site-foot">
  <div class="wrap">
    <span>© 2026 HW Dev · 《${BRAND}》 · GenRank.com 2027 공모전 개발 트랙 출품작</span>
    <span>데이터 출처: <a href="${escapeHtml(site.genrank_home)}" target="_blank" rel="noopener">GenRank.com</a> · 날씨: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> · <a href="${BASE}data/snapshot.json">스냅샷 JSON</a> · <a href="${escapeHtml(site.repo)}" target="_blank" rel="noopener">GitHub</a></span>
  </div>
</footer>`;

/* GenRank.com API v2 호출 코드 — 화면(첫 HTML)과 api-code.txt에 그대로 공개 */
const apiScriptSrc = fs.readFileSync(path.join(ROOT, 'scripts/fetch-snapshot.mjs'), 'utf8');
function apiCallExcerpt() {
  const lines = apiScriptSrc.split('\n');
  const a = lines.findIndex((l) => l.startsWith('const API = '));
  const b = lines.findIndex((l) => l.startsWith('const MODEL_SHORT'));
  const core = (a >= 0 && b > a ? lines.slice(a, b) : lines.slice(0, 60)).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const endpoints = [
    '// scripts/fetch-snapshot.mjs — 빌드 타임에만 실행. 합계 17회 호출(30회/분 제한 준수, 2.3초 간격).',
    '//   GET  https://www.genrank.com/api/v2/runs?language=ko&weeks=2',
    '//   GET  https://www.genrank.com/api/v2/methodology?language=ko',
    '//   GET  https://www.genrank.com/api/v2/models?language=ko',
    '//   GET  https://www.genrank.com/api/v2/categories/{key}?language=ko                      ×4',
    '//   GET  https://www.genrank.com/api/v2/categories/{key}/questions?language=ko&limit=200   ×4',
    '//   GET  https://www.genrank.com/api/v2/categories/{key}/rankings?language=ko&limit=40     ×4',
    '//   GET  https://www.genrank.com/api/v2/questions/results?language=ko&slugs=…             ×2 (질문 16개)',
    '//   Authorization: Bearer <GENRANK_API_KEY>  ← 키는 셸 환경변수로만 받고 저장소·화면에 남기지 않습니다.',
  ].join('\n');
  return `${endpoints}\n\n${core}`;
}

function disclosureHtml() {
  return `
<section class="disclosure" id="disclosure">
  <div class="wrap">
    <h2>AI 도구 활용 범위 및 출처</h2>
    <div class="disclosure-grid">
      <div>
        <p><b>AI 도구 활용</b> — 이 사이트는 정적 페이지 생성과 데이터 정리(스크립트 작성)에 AI 코딩 도우미의 도움을 받아 만들었습니다. 장소 추천·순위·날씨는 AI가 지어낸 값이 아니라 <b>GenRank.com API v2</b>의 실제 응답과 <b>Open-Meteo</b> 예보를 그대로 계산한 결과입니다.</p>
        <p><b>GenRank.com 데이터</b> — ${escapeHtml(WEEKLBL)} 한국어 지수(측정 주 ${escapeHtml(meta.week_start)}, 측정일 ${escapeHtml(measuredKst)} KST, 방법론 v${escapeHtml(meta.methodology_version)}, 전국 ${Number(meta.run.questions_total).toLocaleString('ko-KR')}문항 중 이 서비스가 쓰는 4개 카테고리·${questions.length}개 질문). ‘AI 6곳 중 N곳’은 그 질문에 답한 AI 6곳(${models.map((m) => escapeHtml(m.short)).join(' · ')}) 중 몇 곳이 응답에 그 이름을 올렸는지입니다. <b>AI 추천 순위는 품질·판매·인기 순위가 아닙니다.</b></p>
        <p><b>후보 선정</b> — 테마별 질문 응답에서 이름을 부른 AI가 많은 순 → 여러 질문에서 불린 순 → 평균 언급 순위 순으로 관광 명소 8 · 산·국립공원 6 · 겨울 축제 6곳(합계 20곳)을 골랐습니다. 해외 장소와 같은 도시 중복 후보(예: 경주와 불국사)는 뺐습니다. 실내 대안 6곳은 ‘비 오는 날 실내 명소’와 ‘요즘 볼 만한 전시회’ 질문 기준입니다.</p>
        <ul>
          <li>겨울 축제 일정은 주최 측 공식 발표(문화체육관광부·지자체·축제 공식 누리집) 기준이며 변경될 수 있습니다. 방문 전 공식 안내를 확인하세요.</li>
          <li>날씨는 Open-Meteo 예보를 방문자의 브라우저에서 실시간으로 불러오며, 한국 시간(Asia/Seoul) 기준 최대 16일 앞까지 조회됩니다.</li>
          <li>최신 측정 주가 나오면 <code>npm run snapshot &amp;&amp; npm run build</code>로 스냅샷을 다시 읽어 갱신합니다. 이 페이지는 ${escapeHtml(WEEKLBL)}(${escapeHtml(meta.week_start)}) 기준이며, 다음 방법론 v${escapeHtml(meta.methodology_next?.version || '–')}는 ${escapeHtml(meta.methodology_next?.effective_from || '–')} 적용 예정입니다. 다음 주 갱신은 ${escapeHtml(NEXT_WEEK_START)} 00:00 KST입니다.</li>
          <li>필터 결과가 0곳이면 “이 조건에 맞는 곳이 없어요” 안내와 갈 수 있는 곳 대안 칩, [필터 초기화]·[⌂ 실내 대안 보기] 버튼이 나옵니다. <b>상태 처리 정적 데모</b>: <a href="${BASE}state/empty/">빈 결과</a> · <a href="${BASE}state/loading/">느린 응답</a> · <a href="${BASE}state/error/">API 오류</a> (라이브 앱과 같은 문구를 <code>src/lib/messages.js</code>에서 공유) · 라이브 예: <a href="${BASE}?status=go&amp;dist=60">?status=go&amp;dist=60</a> (서울 출발 60km 이내는 모두 보류라 갈 수 있음 0곳).</li>
          <li>첫 HTML은 빌드 시점 Open-Meteo 예보(${escapeHtml(FORECAST_DATE_KST)} KST)로 미리 계산된 판정을 담고, 방문자 브라우저에서 Open-Meteo 실시간 예보가 도착하면 그 값으로 덮어씁니다.</li>
          <li>GenRank.com은 이 서비스를 보증하지 않습니다. 각 장소·질문·카테고리의 GenRank 페이지로 바로 이동할 수 있습니다.</li>
        </ul>
      </div>
      <div class="srcbox">
        <h3>데이터 출처</h3>
        <div class="big">출처: GenRank.com</div>
        <dl class="kv">
          <dt>측정 주</dt><dd>${escapeHtml(WEEKLBL)} · ${escapeHtml(meta.week_start)} (측정일 ${escapeHtml(measuredKst)} KST)</dd>
          <dt>방법론</dt><dd>v${escapeHtml(meta.methodology_version)}${meta.methodology_next ? ` (다음 v${escapeHtml(meta.methodology_next.version)} · ${escapeHtml(meta.methodology_next.effective_from)})` : ''}</dd>
          <dt>질문</dt><dd>${questions.length}개 × AI ${models.length}곳</dd>
          <dt>후보</dt><dd>${places.length}곳 (야외 ${outdoor.length} · 실내 ${indoor.length})</dd>
          <dt>스냅샷</dt><dd>${escapeHtml(fetchedKst)} KST · API ${meta.api_calls}회 · <a href="${BASE}data/snapshot.json">snapshot.json</a></dd>
          <dt>날씨</dt><dd>Open-Meteo · 빌드 시점 예보(첫 HTML) + 브라우저 실시간 갱신</dd>
          <dt>상태 처리</dt><dd><a href="${BASE}state/empty/">빈 결과</a> · <a href="${BASE}state/loading/">느린 응답</a> · <a href="${BASE}state/error/">API 오류</a> (정적 데모 3장, 라이브와 같은 문구)</dd>
          <dt>휴대폰 390px</dt><dd>실측 가로 넘침 0(<code>scrollWidth = clientWidth = 390</code>) · <a href="${BASE}mobile/">화면 모음 3장</a> · <a href="${BASE}screenshots/mobile.png">스크린샷</a></dd>
          <dt>다음 갱신</dt><dd>${escapeHtml(NEXT_WEEK_START)} 00:00 KST (매주 일요일)</dd>
          <dt>전주 대비</dt><dd>${meta.previous_week_start ? `${escapeHtml(meta.previous_week_start)} → ${escapeHtml(meta.week_start)}: 카테고리 순위 변동 ${RANK_MOVES}곳(상승 ${RANK_MOVES - DOWN_MOVES} · 하락 ${DOWN_MOVES})` : '–'}</dd>
        </dl>
        <p style="margin:10px 0 0"><a href="${escapeHtml(site.genrank_home)}" target="_blank" rel="noopener">GenRank.com 한국어 지수 ↗</a></p>
      </div>
    </div>
    <div class="proof-grid">
      <figure class="proof-fig mobile-proof" id="mobile-proof">
        <a href="${BASE}mobile/"><img src="${BASE}screenshots/mobile.png" width="390" height="844" loading="lazy" alt="휴대폰 390×844 화면 — AI 합의 검증 주간 리포트 홈 첫 화면"></a>
        <figcaption><b>휴대폰 390×844 실제 화면(홈)</b> · 가로 넘침 0(<code>scrollWidth = clientWidth = 390</code>) · <a href="${BASE}mobile/">휴대폰 화면 모음 3장(홈·장소·빈 결과) →</a></figcaption>
      </figure>
      <figure class="proof-fig state-proof">
        <a href="${BASE}state/empty/"><img src="${BASE}screenshots/state-empty.png" loading="lazy" alt="상태 처리 데모 — 빈 결과 화면: 이 조건에 맞는 곳이 없어요"></a>
        <figcaption><b>상태 처리 3종 정적 데모</b> — <a href="${BASE}state/empty/">빈 결과</a> · <a href="${BASE}state/loading/">느린 응답</a> · <a href="${BASE}state/error/">API 오류</a> (라이브 앱과 같은 <code>src/lib/messages.js</code> 문구)</figcaption>
      </figure>
    </div>
    <div class="api-code-block" id="api-code">
      <h3>GenRank.com API v2 호출 코드 <small>scripts/fetch-snapshot.mjs 발췌</small></h3>
      <p>화면에 보이는 AI 추천 순위·질문·인용 출처는 모두 이 스크립트가 <b>GenRank.com API v2</b>에서 받아 <code>data/snapshot.json</code>에 저장한 값입니다. 빌드 타임에만 호출하며, 배포 페이지와 방문자 브라우저는 GenRank.com API를 부르지 않습니다(런타임 API 키 0개).</p>
      <pre class="api-code"><code>${escapeHtml(apiCallExcerpt())}</code></pre>
      <p class="api-code-links">전문 보기: <a href="${BASE}api-code.txt">api-code.txt</a> (scripts/fetch-snapshot.mjs 파일 그대로) · <a href="${escapeHtml(site.repo)}/blob/main/scripts/fetch-snapshot.mjs" target="_blank" rel="noopener">GitHub의 scripts/fetch-snapshot.mjs</a> · <a href="${BASE}data/snapshot.json">data/snapshot.json</a></p>
    </div>
  </div>
</section>`;
}

function shell({ title, description, pathName, ogImage, jsonLd = [], bodyAttrs = '', content, disclosure = false, data = null, script = false }) {
  const url = abs(pathName);
  const ld = jsonLd.map((o) => `<script type="application/ld+json">${jsonForScript(o)}</script>`).join('\n');
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<meta name="description" content="${escapeHtml(description)}">
<link rel="canonical" href="${escapeHtml(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="${BRAND}">
<meta property="og:title" content="${escapeHtml(title)}">
<meta property="og:description" content="${escapeHtml(description)}">
<meta property="og:image" content="${escapeHtml(encodeURI(abs(ogImage)))}">
<meta property="og:url" content="${escapeHtml(url)}">
<meta property="og:locale" content="ko_KR">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${escapeHtml(title)}">
<meta name="twitter:description" content="${escapeHtml(description)}">
<meta name="twitter:image" content="${escapeHtml(encodeURI(abs(ogImage)))}">
<meta name="theme-color" content="#f2ede1">
<link rel="icon" type="image/svg+xml" href="${BASE}favicon.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto+Serif+KR:wght@500;700;900&family=Noto+Sans+KR:wght@400;500;700&family=IBM+Plex+Mono:wght@400;600&display=swap">
<link rel="stylesheet" href="${BASE}assets/styles.css">
${ld}
</head>
<body ${bodyAttrs}>
${TOPBAR}
${MASTHEAD}
<main>
${content}
</main>
${disclosure ? disclosureHtml() : ''}
${FOOTER}
${data ? `<script type="application/json" id="snapshot-data">${jsonForScript(data)}</script>` : ''}
${script && FORECAST ? `<script type="application/json" id="forecast-data">${jsonForScript(FORECAST)}</script>` : ''}
${script ? `<script type="module" src="${BASE}assets/app.js"></script>` : ''}
</body>
</html>`;
}

function crumbs(items) {
  return `<nav class="crumbs" aria-label="breadcrumb">${items
    .map((it, i) => (i === items.length - 1 ? `<span>${escapeHtml(it.name)}</span>` : `<a href="${it.href}">${escapeHtml(it.name)}</a>`))
    .join('<span class="sep">/</span>')}</nav>`;
}

/* ------------------------------------------------------------------ */
/* home / origin / date boards                                         */
/* ------------------------------------------------------------------ */

function modeLabels() {
  const t = datesForMode('today', BUILD_TODAY)[0];
  const w = thisWeekend;
  const n = nextWeekend;
  const f = (d) => `${parseDateStr(d).m}.${parseDateStr(d).d}`;
  const span = (ds) => {
    const a = parseDateStr(ds[0]);
    const b = parseDateStr(ds[1]);
    return a.m === b.m ? `${a.m}.${a.d}–${b.d}` : `${a.m}.${a.d}–${b.m}.${b.d}`;
  };
  return {
    today: `${f(t)} ${DOW_KO[dowOf(t)]}`,
    weekend: span(w),
    next: span(n),
  };
}

function gradeCounts() {
  const counts = new Map();
  for (const p of outdoor) counts.set(p.models_count, (counts.get(p.models_count) || 0) + 1);
  return [...counts.entries()].sort((a, b) => b[0] - a[0]);
}

function controlsHtml(defaultWx = 'all', defaultTheme = 'all', defaultSort = 'ai', defaultOrigin = 'seoul', defaultGrade = 'all', defaultStatus = 'all', defaultDist = 'all') {
  const labels = modeLabels();
  const c = HERO_WEEKEND ? HERO_WEEKEND.counts : { go: 0, hold: 0, no: 0 };
  const gradeRow = gradeCounts()
    .map(([g, n]) => {
      const label = g === models.length ? `${g}/${models.length} 만장일치` : `${g}/${models.length}`;
      return `<button type="button" class="seg${defaultGrade === String(g) ? ' on' : ''}" data-grade-btn="${g}">${label} <span class="n" data-count="grade-${g}">${n}</span></button>`;
    })
    .join('\n      ');
  return `
<section class="controls" id="controls" aria-label="필터">
  <div class="wrap">
    <div class="ctrl-row" role="group" aria-label="날짜와 정렬">
      <span class="ctrl-group"><span class="ctrl-lab">날짜</span>
      <button type="button" class="seg" data-mode="today">오늘 <small data-mode-label="today">${labels.today}</small></button>
      <button type="button" class="seg on" data-mode="weekend">이번 주말 <small data-mode-label="weekend">${labels.weekend}</small></button>
      <button type="button" class="seg" data-mode="next">다음 주말 <small data-mode-label="next">${labels.next}</small></button></span>
      <span class="ctrl-spacer"></span>
      <span class="ctrl-group ctrl-sort"><span class="sortlab">정렬</span>
      <button type="button" class="seg${defaultSort === 'ai' ? ' on' : ''}" data-sort-btn="ai">AI 추천순</button>
      <button type="button" class="seg${defaultSort === 'weather' ? ' on' : ''}" data-sort-btn="weather">날씨 좋은 순</button>
      <button type="button" class="seg${defaultSort === 'distance' ? ' on' : ''}" data-sort-btn="distance">가까운 순</button></span>
    </div>
    <div class="ctrl-row ctrl-row-status" role="group" aria-label="주말 판정">
      <span class="ctrl-group"><span class="ctrl-lab">주말 판정</span>
      <button type="button" class="seg${defaultStatus === 'all' ? ' on' : ''}" data-status-btn="all">전체 <span class="n" data-count="status-all">${outdoor.length}</span></button>
      <button type="button" class="seg st-go${defaultStatus === 'go' ? ' on' : ''}" data-status-btn="go"><i class="sd sd-go" aria-hidden="true"></i>갈 수 있음 <span class="n" data-count="status-go">${c.go}</span></button>
      <button type="button" class="seg st-hold${defaultStatus === 'hold' ? ' on' : ''}" data-status-btn="hold"><i class="sd sd-hold" aria-hidden="true"></i>보류 <span class="n" data-count="status-hold">${c.hold}</span></button>
      <button type="button" class="seg st-no${defaultStatus === 'no' ? ' on' : ''}" data-status-btn="no"><i class="sd sd-no" aria-hidden="true"></i>불가 <span class="n" data-count="status-no">${c.no}</span></button></span>
      <span class="ctrl-spacer"></span>
      <span class="ctrl-group"><label class="ctrl-lab" for="origin-select">출발지</label>
      <select id="origin-select" class="ctrl-select" aria-label="출발지">${origins.map((o) => `<option value="${escapeHtml(o.id)}"${o.id === defaultOrigin ? ' selected' : ''}>${escapeHtml(o.name)}</option>`).join('')}</select></span>
    </div>
    <input type="checkbox" id="ctrl-more-toggle" class="ctrl-toggle" aria-controls="ctrl-more-body">
    <label for="ctrl-more-toggle" class="ctrl-more-btn" id="ctrl-more-btn"><span class="cm-closed">+ 날씨 · 테마 · 합의 등급 · 이동 거리 필터 더보기</span><span class="cm-open">− 필터 접기</span></label>
    <div class="ctrl-more-body" id="ctrl-more-body">
    <div class="ctrl-row" role="group" aria-label="날씨 조건과 이동 거리">
      <span class="ctrl-group"><span class="ctrl-lab">날씨</span>
      <button type="button" class="seg${defaultWx === 'all' ? ' on' : ''}" data-wx-btn="all">전체 <span class="n" data-count="all">${outdoor.length}</span></button>
      <button type="button" class="seg${defaultWx === 'clear' ? ' on' : ''}" data-wx-btn="clear">맑음만 <span class="n" data-count="clear">${HERO_WEEKEND ? HERO_WEEKEND.clear : '–'}</span></button>
      <button type="button" class="seg${defaultWx === 'dry' ? ' on' : ''}" data-wx-btn="dry">흐림까지 <span class="n" data-count="dry">${HERO_WEEKEND ? HERO_WEEKEND.dry : '–'}</span></button>
      <button type="button" class="seg${defaultWx === 'indoor' ? ' on' : ''}" data-wx-btn="indoor">⌂ 실내 대안 <span class="n" data-count="indoor">${indoor.length}</span></button></span>
      <span class="ctrl-spacer"></span>
      <span class="ctrl-group"><span class="ctrl-lab">이동(직선)</span>
      <button type="button" class="seg${defaultDist === 'all' ? ' on' : ''}" data-dist-btn="all">전체</button>
      <button type="button" class="seg${defaultDist === '60' ? ' on' : ''}" data-dist-btn="60">60km 이내</button>
      <button type="button" class="seg${defaultDist === '150' ? ' on' : ''}" data-dist-btn="150">150km 이내</button></span>
    </div>
    <div class="ctrl-row" role="group" aria-label="테마와 합의 등급">
      <span class="ctrl-group"><span class="ctrl-lab">테마</span>
      <button type="button" class="seg${defaultTheme === 'all' ? ' on' : ''}" data-theme-btn="all">전체 <span class="n" data-count="theme-all">${outdoor.length}</span></button>
      <button type="button" class="seg${defaultTheme === 'attraction' ? ' on' : ''}" data-theme-btn="attraction">관광 명소 <span class="n" data-count="theme-attraction">${places.filter((p) => p.theme === 'attraction').length}</span></button>
      <button type="button" class="seg${defaultTheme === 'mountain' ? ' on' : ''}" data-theme-btn="mountain">산·국립공원 <span class="n" data-count="theme-mountain">${places.filter((p) => p.theme === 'mountain').length}</span></button>
      <button type="button" class="seg${defaultTheme === 'festival' ? ' on' : ''}" data-theme-btn="festival">겨울 축제 <span class="n" data-count="theme-festival">${places.filter((p) => p.theme === 'festival').length}</span></button></span>
      <span class="ctrl-spacer"></span>
      <span class="ctrl-group"><span class="ctrl-lab">합의 등급</span>
      <button type="button" class="seg${defaultGrade === 'all' ? ' on' : ''}" data-grade-btn="all">전체 <span class="n" data-count="grade-all">${outdoor.length}</span></button>
      ${gradeRow}</span>
    </div>
    <div class="ctrl-row ctrl-only-mobile" role="group" aria-label="정렬">
      <span class="ctrl-group"><span class="sortlab">정렬</span>
      <button type="button" class="seg${defaultSort === 'ai' ? ' on' : ''}" data-sort-btn="ai">AI 추천순</button>
      <button type="button" class="seg${defaultSort === 'weather' ? ' on' : ''}" data-sort-btn="weather">날씨 좋은 순</button>
      <button type="button" class="seg${defaultSort === 'distance' ? ' on' : ''}" data-sort-btn="distance">가까운 순</button></span>
    </div>
    </div>
  </div>
</section>`;
}

function statusStripHtml() {
  if (!HERO_WEEKEND) return '';
  const c = HERO_WEEKEND.counts;
  const cell = (key, label, desc) =>
    `<a class="status-cell st-${key}" href="?status=${key}" data-status-link="${key}" title="${escapeHtml(desc)}"><b id="st-${key}-count">${c[key]}</b><span class="st-lab">${label}</span><small>${desc}</small></a>`;
  return `
    <div class="status-strip" id="status-strip" role="group" aria-label="이번 주말 실행 판정 요약 — 누르면 아래 보드가 걸러집니다">${cell('go', '갈 수 있음', '문 열고 토·일 모두 야외 적합')}${cell('hold', '보류', '토·일 중 하루만 가능')}${cell('no', '불가', '비·눈·한파 · 미개장')}</div>`;
}

function heroStaticParts() {
  if (!HERO_WEEKEND) return null;
  const { counts, eligible, closed, topPlace, tv, dryBest, views } = HERO_WEEKEND;
  const headword = '이번 주말';
  const lineHtml = `${headword} 갈 수 있는 곳은`;
  const part = (v) => escapeHtml(v.verdict.detail);
  let sub;
  if (counts.go === 0) {
    sub = `AI 추천 1위 <b>${escapeHtml(topPlace.name)}</b>은 ${part(tv)}. ${headword} 문 여는 ${eligible}곳 중 갈 수 있는 곳이 없습니다 — 보류 ${counts.hold}곳·불가 ${counts.no}곳. 아래 <b>보류</b>나 <b>실내 대안</b>을 보세요.`;
  } else if (counts.go === eligible) {
    sub = `${headword} 문 여는 ${eligible}곳 모두 갈 수 있습니다. AI 추천 1위 <b>${escapeHtml(topPlace.name)}</b>은 ${part(tv)}.`;
  } else {
    const best = dryBest ? `이 중 가장 앞선 곳은 <b>${dryBest.ai_rank}위 ${escapeHtml(dryBest.name)}</b>(${part(views.get(dryBest.id))})입니다.` : '';
    sub = `AI 추천 1위 <b>${escapeHtml(topPlace.name)}</b>은 ${part(tv)}. ${best}`;
  }
  const closedNote = closed.length ? ` · 문 닫은 곳 ${closed.length}곳(${closed.map((p) => escapeHtml(p.name)).join(', ')})` : '';
  const wxNote = `날씨 Open-Meteo 빌드 시점 예보(${FORECAST_TIME_KST} KST · 실시간 갱신)`;
  const ruleNote = `갈 수 있음 = 문 열고 토·일 야외 적합 · 보류 = 하루만 · 불가 = 비·눈·한파·미개장`;
  const metaHtml = `${headword} 문 여는 곳 ${eligible}곳${closedNote} · ${escapeHtml(ruleNote)} · ${escapeHtml(wxNote)} · AI 추천 출처 <a href="${escapeHtml(site.genrank_home)}" target="_blank" rel="noopener">GenRank.com ${escapeHtml(WEEKLBL)} ↗</a> (방법론 v${escapeHtml(meta.methodology_version)})`;
  const srcHtml = `근거: <a href="${escapeHtml(site.genrank_home)}" target="_blank" rel="noopener">GenRank.com ${escapeHtml(WEEKLBL)} ↗</a> AI ${models.length}곳 추천 순위 × <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> ${thisWeekend.map((d) => fmtMD(d)).join('–')} 예보`;
  return { count: counts.go, counts, lineHtml, sub, metaHtml, srcHtml, finding: HERO_WEEKEND.finding };
}

function heroActionsHtml() {
  if (!HERO_WEEKEND) return '';
  const dry = HERO_WEEKEND.dry;
  const sat = thisWeekend[0];
  const icsAll =
    dry > 0
      ? `<a class="btn-ics btn-primary" id="hero-ics-all" href="${BASE}data/weekend-${sat}.ics" download="ai-weather-weekend-${sat}.ics">갈 수 있는 ${dry}곳 한 번에 .ics로 받기</a>`
      : `<a class="btn-ics btn-primary" id="hero-ics-all" hidden href="${BASE}data/weekend-${sat}.ics">갈 곳 0곳</a>`;
  return `
    <div class="hero-actions" id="hero-actions">
      ${icsAll}
      <a class="btn-ics" id="hero-friday-ics" href="${BASE}data/friday-reminder.ics" download="friday-reminder.ics">금요일 18:00 알림 받기 (.ics)</a>
      <button type="button" class="btn-ics btn-ghost" id="hero-share" data-share-report="1">공유하기 (링크 복사)</button>
      <a class="btn-ics btn-ghost" id="hero-jump-report" href="#report">↓ AI 합의 검증 리포트</a>
      <span class="hero-actions-note">캘린더 앱에서 열림 · 금요일 18:00 재확인 + 토요일 09:00 출발</span>
    </div>
    <p class="hero-return" id="hero-return"><b>다시 올 날</b> ${escapeHtml(NEXT_WEEK_START)} 00:00 KST 새 측정 주로 재계산 · 매주 금요일 18:00 다시 열기 · 전주(${escapeHtml(PREVWEEKLBL || '–')}) 대비 순위 변동 ${RANK_MOVES}곳(▲${RANK_MOVES - DOWN_MOVES} ▼${DOWN_MOVES})</p>`;
}

/** "데이터에서 찾은 발견" — 앞 4문장은 히어로에, 나머지(합의 적중률·확대 검증)는 접힘으로. */
function findingParts(text) {
  const parts = String(text || '').split(/(?<=\.)\s+/).filter(Boolean);
  return { lead: parts.slice(0, 2).join(' '), rest: parts.slice(2).join(' ') };
}
function findingRestSummary() {
  const g6 = g6Stat();
  const ex = CONSENSUS?.expansion;
  const bits = [];
  if (g6 && g6.total) bits.push(`합의 적중률 ${rateText(g6.rate)}%`);
  if (ex && ex.rate != null) bits.push(`확대 검증 ${ex.rate}%`);
  return `이어서 보기 — ${bits.join(' · ') || '계산 근거'}`;
}

function heroHtml({ asH1 = true } = {}) {
  const tag = asH1 ? 'h1' : 'p';
  const range = `금요일 퇴근길 · 이번 주말 ${WEEKEND_SPAN} · ${WEEKLBL}`;
  const h = heroStaticParts();
  const count = h ? h.count : '…';
  const lineHtml = h ? h.lineHtml : STATE_MSG.heroLoadingLine;
  const subHtml = h ? h.sub : escapeHtml(STATE_MSG.heroLoadingSub(outdoor.length));
  const metaHtml = h
    ? h.metaHtml
    : `AI 추천 출처 <a href="${escapeHtml(site.genrank_home)}" target="_blank" rel="noopener">GenRank.com ${escapeHtml(WEEKLBL)} ↗</a> (방법론 v${escapeHtml(meta.methodology_version)}) · 날씨: Open-Meteo · 기준 시간: 한국 시간(KST)`;
  const fp = h ? findingParts(h.finding) : { lead: '', rest: '' };
  const findingBlock = h
    ? `<div class="hero-finding" id="hero-finding"><b class="finding-lab">데이터에서 찾은 발견</b> <span id="finding-lead">${fp.lead}</span>${fp.rest ? `<details class="finding-rest" id="finding-rest-d"><summary id="finding-rest-sum">${escapeHtml(findingRestSummary())}</summary><span id="finding-rest">${fp.rest}</span></details>` : ''}<span class="finding-src">${h.srcHtml}</span></div>`
    : `<div class="hero-finding" id="hero-finding" hidden></div>`;
  return `
<section class="hero">
  <div class="wrap">
    <div class="hero-kicker"><span class="k-dot"></span><span id="hero-kicker-text">${escapeHtml(range)}</span></div>
    <${tag} class="hero-title">AI ${models.length}곳이 뽑은 <span id="hero-total">${outdoor.length}</span>곳 중,<br><span id="hero-line">${lineHtml}</span> <em id="hero-count">${count}</em><span class="unit">곳</span></${tag}>
    ${statusStripHtml()}
    <p class="hero-sub" id="hero-sub">${subHtml}</p>
    ${findingBlock}
    <p class="hero-meta" id="hero-meta">${metaHtml}</p>
    ${heroActionsHtml()}
  </div>
</section>`;
}

/* ------------------------------------------------------------------ */
/* Round 7/8 — weekly verdict report sections (below the board)          */
/* ------------------------------------------------------------------ */

/** Why a 6/6-unanimous place fails (or passes) this weekend. */
function fateReason(v) {
  const closed = !!(v.open && v.open.state !== 'open');
  const coldMin = Math.min(...v.days.map((d) => d.tmin ?? 99));
  const dayPrecip = v.days
    .map((d, i) => (d.precip ? `${v.days.length === 2 ? (i === 0 ? '토' : '일') + ' ' : ''}${d.kind === 'snow' ? '눈' : '비'}` : null))
    .filter(Boolean);
  const hasSnow = v.days.some((d) => d.precip && d.kind === 'snow');
  const hasRain = v.days.some((d) => d.precip && d.kind !== 'snow');
  if (closed) {
    return { ok: false, kind: 'closed', label: v.open.state === 'upcoming' ? `미개장 (${fmtMD(v.open.start)} 개막)` : '종료' };
  }
  if (v.verdict.precip) {
    let p;
    if (dayPrecip.length === v.days.length) {
      p = `${hasSnow && hasRain ? '비·눈' : hasSnow ? '눈' : '비'} (${dayPrecip.join(' · ')})`;
    } else {
      p = dayPrecip.join(' · ');
    }
    const bits = [p];
    if (v.verdict.cold) bits.push(`한파 ${coldMin}°C`);
    return { ok: false, kind: 'precip', label: bits.join(' · ') };
  }
  if (v.verdict.cold) return { ok: false, kind: 'cold', label: `한파 ${coldMin}°C` };
  if (v.verdict.windy) return { ok: false, kind: 'wind', label: `강풍 ${Math.max(...v.days.map((d) => d.wind ?? 0))}km/h` };
  return { ok: true, kind: 'pass', label: `가능 (${v.verdict.stamp})` };
}

function reportSectionsHtml() {
  if (!HERO_WEEKEND || !CONSENSUS) return '';
  const views = HERO_WEEKEND.views;
  const grades = CONSENSUS.grades;
  const g6 = g6Stat();
  const M = models.length;
  const datesTxt = WEEKEND_SPAN;
  const totalN = grades.reduce((s, g) => s + g.total, 0);
  const totalPass = grades.reduce((s, g) => s + g.pass, 0);
  const totalRate = totalN ? Math.round((totalPass / totalN) * 1000) / 10 : 0;
  const uni = outdoor.filter((p) => p.models_count === M).sort((a, b) => a.ai_rank - b.ai_rank);
  const uniMountain = uni.filter((p) => p.theme === 'mountain').length;
  const uniFest = uni.filter((p) => p.theme === 'festival').length;
  const uniOther = uni.length - uniMountain - uniFest;

  /* 1) 이번 주 합의 등급별 적중률 — bar chart from gradeBreakdown() */
  const rateRows = grades
    .map((g) => {
      const tier = g.grade === M ? '만장일치' : g.grade >= M - 1 ? '다수' : '소수';
      const passNames = g.passNames.length ? g.passNames.map((n) => escapeHtml(n)).join(' · ') : '';
      return `      <div class="rate-row${g.grade === M ? ' is-uni' : ''}">
        <div class="rate-grade"><b>${g.grade}/${M}</b><span>${tier}</span></div>
        <div class="rate-bar" aria-hidden="true"><span class="rate-fill" style="width:${g.rate}%"></span></div>
        <div class="rate-val"><b>${rateText(g.rate)}%</b><span>${g.pass}/${g.total}곳${passNames ? ` · ${passNames}` : ''}</span></div>
      </div>`;
    })
    .join('\n');
  const totalPassNames = grades.filter((g) => g.pass > 0).flatMap((g) => g.passNames).map((n) => escapeHtml(n)).join(' · ');
  const totalRow = `      <div class="rate-row rate-total">
        <div class="rate-grade"><b>합계</b><span>${totalN}곳</span></div>
        <div class="rate-bar" aria-hidden="true"><span class="rate-fill" style="width:${totalRate}%"></span></div>
        <div class="rate-val"><b>${rateText(totalRate)}%</b><span>${totalPass}/${totalN}곳 · ${totalPassNames}</span></div>
      </div>`;
  const chartLabel = `합의 등급별 적중률: ${grades.map((g) => `${g.grade}/${M} ${g.total}곳 중 ${g.pass}곳 ${rateText(g.rate)}%`).join(', ')}`;
  const g4 = grades.find((g) => g.grade === M - 2 && g.pass > 0);
  const nearGroups = grades.filter((g) => g.grade < M && g.grade >= M - 2);
  const nearTotal = nearGroups.reduce((s, g) => s + g.total, 0);
  const nearPass = nearGroups.reduce((s, g) => s + g.pass, 0);
  const nearRate = nearTotal ? Math.round((nearPass / nearTotal) * 1000) / 10 : null;
  const nearCmp = nearRate == null ? '' : g6.rate < nearRate ? '낮았습니다' : g6.rate > nearRate ? '높았습니다' : '같았습니다';
  const ruleTxt = '이번 주말(토·일) 문을 열고 토·일 모두 비·눈이 없으며 한파(낮 최고 -10°C 이하)·강풍(40km/h 이상)이 아닌 곳';

  /* 2) AI가 만장일치로 꼽은 8곳의 운명 */
  const fate = uni.map((p) => {
    const v = views.get(p.id);
    return { p, v, reason: fateReason(v) };
  });
  const passCnt = fate.filter((f) => f.reason.ok).length;
  const closedCnt = fate.filter((f) => f.reason.kind === 'closed').length;
  const badWeatherCnt = fate.filter((f) => !f.reason.ok && f.reason.kind !== 'closed').length;
  const fateRows = fate
    .map(
      ({ p, v, reason }) => `      <tr>
        <td class="num">${p.ai_rank}위</td>
        <td><a href="${BASE}${pPath(p.id)}">${escapeHtml(p.name)}</a><span class="rc"> ${escapeHtml(themeName(p.theme))}</span></td>
        <td><span class="stamp tone-${v.verdict.tone}">${escapeHtml(v.verdict.stamp)}</span> <span class="wx-detail">${escapeHtml(v.verdict.detail)}</span></td>
        <td><span class="fate-reason ${reason.ok ? 'reason-pass' : 'reason-fail'}">${escapeHtml(reason.label)}</span></td>
        <td><a href="${genrankEntityUrl(p.slug)}" target="_blank" rel="noopener">GenRank.com 원문 ↗</a></td>
      </tr>`
    )
    .join('\n');

  /* 3) 두 가지 함정 — 축제 함정 · 한파 함정 */
  const closedFest = fate.filter((f) => f.reason.kind === 'closed');
  const coldMount = fate.filter((f) => !f.reason.ok && f.reason.kind !== 'closed' && f.p.theme === 'mountain');
  const top = uni[0];
  const topV = top ? views.get(top.id) : null;
  const topDays = topV ? topV.days.map((d, i) => `${i === 0 ? '토' : '일'} ${d.tmin}°C`).join(' · ') : '';
  const festLine = closedFest
    .map((f) => `${f.p.ai_rank}위 ${escapeHtml(f.p.name)}(${escapeHtml(fmtMD(f.p.schedule.start))} 개막, ${escapeHtml(f.p.schedule.start.replaceAll('-', '.'))}–${escapeHtml(f.p.schedule.end.replaceAll('-', '.'))})`)
    .join(' · ');
  const coldRest = coldMount.slice(1).map((f) => `${escapeHtml(f.p.name)} ${Math.min(...f.v.days.map((d) => d.tmin ?? 99))}°C`).join(' · ');

  return `
<div class="wrap"><p class="report-mode-note" id="report-mode-note" hidden></p></div>
<section class="section report-intro" id="report">
  <div class="wrap">
    <h2>AI 합의 검증 리포트 <small>보드 아래 근거 · 20곳 보드 기준 · 이번 주말 ${escapeHtml(datesTxt)}</small></h2>
    <p class="report-lead">위 판정 보드가 근거로 삼은 계산입니다. AI ${M}곳의 추천이 얼마나 겹쳤는지(합의 등급)로 나눠, 각 등급의 후보가 이번 주말 실제로 갈 수 있는 곳(${ruleTxt})인지 세었습니다. <b>${M}/${M} 만장일치 ${g6.total}곳 중 갈 수 있음 ${g6.pass}곳(${rateText(g6.rate)}%)</b>${nearRate != null ? `, ${M - 2}~${M - 1}/${M} ${nearTotal}곳 중 ${nearPass}곳(${rateText(nearRate)}%)보다 ${nearCmp}` : ''}. 이어서 만장일치 ${uni.length}곳의 운명, 두 가지 함정(축제·한파), 보드 밖 190곳까지 넓힌 확대 검증을 봅니다. 이 리포트 섹션은 이번 주말(${escapeHtml(datesTxt)}) 기준 정적 계산이며, 날짜를 바꾸면 위 히어로·판정 보드만 그 날짜 기준으로 다시 계산됩니다.</p>
  </div>
</section>

<section class="section report-section" id="report-grades">
  <div class="wrap">
    <h2 id="report-grades-title">이번 주 합의 등급별 적중률 <small>20곳 보드 기준 · 이번 주말 ${escapeHtml(datesTxt)}</small></h2>
    <p class="report-lead">AI ${M}곳 중 몇 곳이 같은 곳을 추천했는지(합의 등급)로 보드 야외 ${totalN}곳을 나눴습니다. ‘갈 수 있는 곳’은 ${ruleTxt}입니다. <b>만장일치(${M}/${M}) 그룹은 ${g6.pass}/${g6.total}곳(${rateText(g6.rate)}%)</b>${nearRate != null ? `로 ${M - 2}~${M - 1}/${M} 그룹 ${nearPass}/${nearTotal}곳(${rateText(nearRate)}%)보다 ${nearCmp}` : ''} — AI ${M}곳이 다 같은 곳을 골라도 주말 날씨와 개장일은 맞히지 못했다는 뜻입니다.</p>
    <div class="rate-chart" role="table" aria-label="${escapeHtml(chartLabel)}">
${rateRows}
${totalRow}
    </div>
    <p class="tbl-note">‘갈 수 있는 곳’ = ${ruleTxt}. 확률이 아니라 ${escapeHtml(WEEKLBL)} 표본 ${totalN}곳의 비율입니다. ${M}/${M} 만장일치 ${uni.length}곳은 산 ${uniMountain}곳 + 겨울 축제 ${uniFest}곳${uniOther ? ` + 기타 ${uniOther}곳` : ''}이었고, ${g4 ? `${g4.grade}/${M} 그룹에서 통과한 ${g4.pass}곳은 ${g4.passNames.map((n) => escapeHtml(n)).join(' · ')}이었습니다. ` : ''}계산: <code>src/lib/core.js</code> <code>gradeBreakdown()</code> · 빌드와 브라우저 앱이 같은 스냅샷(<a href="${BASE}data/snapshot.json">data/snapshot.json</a>)으로 매주 다시 셉니다.</p>
  </div>
</section>

<section class="section report-section" id="report-fate">
  <div class="wrap">
    <h2 id="report-fate-title">AI가 만장일치로 꼽은 ${uni.length}곳의 운명 <small>${M}/${M} 만장일치 · 20곳 보드 기준 · 이번 주말 ${escapeHtml(datesTxt)}</small></h2>
    <p class="report-lead">${M}/${M} 만장일치 ${uni.length}곳을 이번 주말(${escapeHtml(datesTxt)}) Open-Meteo 예보와 공식 개장일로 하나씩 판정했습니다. <b>갈 수 있는 곳 ${passCnt}곳</b>, 갈 수 없는 곳 ${uni.length - passCnt}곳 — 비·눈·한파 ${badWeatherCnt}곳 + 개막 전 축제 ${closedCnt}곳입니다.</p>
    <div class="stat-row">
      <div class="stat"><div class="stat-v">${uni.length}곳</div><div class="stat-k">AI ${M}곳 만장일치</div></div>
      <div class="stat"><div class="stat-v">${passCnt}곳</div><div class="stat-k">이번 주말 갈 수 있음 (${rateText(g6.rate)}%)</div></div>
      <div class="stat"><div class="stat-v">${uni.length - passCnt}곳</div><div class="stat-k">갈 수 없음 — 비·눈·한파 ${badWeatherCnt} · 미개장 ${closedCnt}</div></div>
    </div>
    <div class="table-wrap"><table class="tbl fate-tbl">
      <thead><tr><th class="num">AI 순위</th><th>장소</th><th>이번 주말 판정 ${escapeHtml(datesTxt)}</th><th>왜</th><th>원문</th></tr></thead>
      <tbody>
${fateRows}
      </tbody>
    </table></div>
    <p class="tbl-note">‘갈 수 있는 곳’ = ${ruleTxt}. 한파 = 낮 최고기온 -10°C 이하 · 강풍 = 최대 풍속 40km/h 이상 (점수 → 계산 <code>src/lib/core.js</code> <code>statusFor()</code>). 판정 근거: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> ${escapeHtml(datesTxt)} 예보 × 축제 공식 개최일. 장소 이름을 누르면 상세 페이지에서 AI별 추천 근거와 GenRank.com 원문을 볼 수 있습니다.</p>
  </div>
</section>

<section class="section report-section" id="report-traps">
  <div class="wrap">
    <h2 id="report-traps-title">두 가지 함정 <small>축제 함정 · 한파 함정</small></h2>
    <div class="trap-grid">
      <article class="trap-card" id="trap-festival">
        <span class="trap-k">함정 1 · 축제 함정</span>
        <h3>AI는 겨울 축제를 뽑았지만, 이번 주말엔 문을 닫았습니다</h3>
        <p>AI ${M}곳이 만장일치로 뽑은 축제 ${closedFest.length}곳 — ${festLine || '—'} — 은 공식 개최일 기준으로 이번 주말(${escapeHtml(datesTxt)})이 축제 기간 전입니다. AI는 ‘겨울 축제’를 추천했을 뿐, 이번 주말에 문을 여는지는 확인하지 않았습니다. 개막일·장소는 주최 측 공식 발표 기준이며, 장소 페이지에 출처 링크가 있습니다.</p>
        <p class="trap-ev">공식 일정: ${closedFest.map((f) => `<a href="${BASE}${pPath(f.p.id)}">${escapeHtml(f.p.name)}</a> ${escapeHtml(f.p.schedule.start.replaceAll('-', '.'))}–${escapeHtml(f.p.schedule.end.replaceAll('-', '.'))} · ${escapeHtml(f.p.schedule.venue || '')}`).join(' · ')}</p>
      </article>
      <article class="trap-card" id="trap-cold">
        <span class="trap-k">함정 2 · 한파 함정</span>
        <h3>${M}/${M} 만장일치 1위 ${top ? escapeHtml(top.name) : ''}, ${escapeHtml(topDays)}에 ${topV ? escapeHtml(topV.verdict.stamp) : ''}</h3>
        <p>AI ${M}곳이 만장일치로 1위를 준 ${top ? escapeHtml(top.name) : ''}은 이번 주말 최저 ${escapeHtml(topDays)} 예보입니다. ${M}/${M} 만장일치 산 ${coldMount.length}곳(${coldMount.map((f) => escapeHtml(f.p.name)).join('·')})이 모두 한파와 비·눈 — ${coldRest}. 기준: 낮 최고기온 -10°C 이하를 한파로 셉니다.</p>
        <p class="trap-ev">근거: <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> ${escapeHtml(datesTxt)} 일별 예보(최저기온·날씨 코드) × 공식 개장일</p>
      </article>
    </div>
  </div>
</section>`;
}

function boardHtml(defaultOrigin = 'seoul', sortName = 'AI 추천순') {
  const o = origins.find((x) => x.id === defaultOrigin) || SEOUL_ORIGIN;
  const cards = outdoor.map((p) => cardHtml(p, { base: BASE, models, wx: FORECAST ? staticWxView(p, thisWeekend, o) : null })).join('\n');
  const countHtml = FORECAST ? `<b>${outdoor.length}</b>곳 표시 중 · 전체 ${outdoor.length}곳 · ${sortName}` : `전체 ${outdoor.length}곳 · 예보 불러오는 중`;
  return `
<div class="wrap">
  <noscript><div class="notice"><span>지금은 JavaScript가 꺼져 있어 실시간 날씨 예보와 필터가 동작하지 않습니다. GenRank.com AI 추천 정보와 장소 링크는 그대로 보실 수 있습니다.</span></div></noscript>
  <div id="wx-notice" aria-live="polite"></div>
  <div class="board-head">
    <span id="board-count">${countHtml}</span>
    <span>출처: GenRank.com (${escapeHtml(WEEKLBL)} · v${escapeHtml(meta.methodology_version)}) · 날씨: Open-Meteo</span>
  </div>
  <div class="board" id="board">
${cards}
  </div>
</div>`;
}

function homeStructuredData() {
  return [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: site.name,
      url: abs(''),
      inLanguage: 'ko-KR',
      description: `GenRank.com ${WEEKLBL} AI ${models.length}곳 추천 ${outdoor.length}곳을 날씨·개장일·야외 적합성으로 판정한 이번 주말 보드 — 갈 수 있음 ${HERO_WEEKEND ? HERO_WEEKEND.counts.go : '–'} · 보류 ${HERO_WEEKEND ? HERO_WEEKEND.counts.hold : '–'} · 불가 ${HERO_WEEKEND ? HERO_WEEKEND.counts.no : '–'}. 합의 등급별 적중률(6/6 만장일치 ${g6Stat().rate}%)과 20곳 판정 카드. 출처: GenRank.com`,
      author: { '@type': 'Person', name: site.author },
    },
    {
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      name: `AI ${models.length}곳이 뽑은 국내 주말 후보 ${outdoor.length}곳`,
      numberOfItems: outdoor.length,
      itemListElement: outdoor.map((p) => ({
        '@type': 'ListItem',
        position: p.ai_rank,
        name: p.name,
        url: abs(pPath(p.id)),
      })),
    },
  ];
}

/* ------------------------------------------------------------------ */
/* pages                                                               */
/* ------------------------------------------------------------------ */

const ogItems = [];
function ogItem(file, kicker, title, sub) {
  ogItems.push({ file, kicker, title, sub });
  return `og/${file}.png`;
}


function homeIndexHtml() {
  const dates = [...new Set([...thisWeekend, ...nextWeekend])];
  return `
<section class="section index-section">
  <div class="wrap">
    <h2>이 리포트의 다른 페이지 <small>모두 정적 페이지로 열립니다</small></h2>
    <div class="index-cols">
      <div>
        <h3>카테고리 <small>GenRank.com</small></h3>
        <ul>${categories.map((c) => `<li><a href="${BASE}${cPath(c.key)}">${escapeHtml(c.name)}</a> <span class="ix-num">상위 ${c.top.length}곳</span></li>`).join('')}</ul>
      </div>
      <div>
        <h3>질문 <small>${questions.length}개</small></h3>
        <ul>${questions.map((q) => `<li><a href="${BASE}${qPath(q.slug)}">${escapeHtml(q.text)}</a></li>`).join('')}</ul>
      </div>
      <div>
        <h3>날짜</h3>
        <ul>${dates.map((d) => `<li><a href="${BASE}${dPath(d)}">${escapeHtml(fmtLongKo(d))}</a></li>`).join('')}</ul>
        <h3>출발지</h3>
        <ul>${origins.map((o) => `<li><a href="${BASE}${rPath(o.id)}">${escapeHtml(o.name)}에서 출발</a></li>`).join('')}</ul>
      </div>
    </div>
    <div class="chips index-proof-links">
      <a class="chip" href="${BASE}mobile/">휴대폰 화면 모음 3장 (390×844)</a>
      <a class="chip" href="${BASE}state/empty/">상태 처리 데모: 빈 결과</a>
      <a class="chip" href="${BASE}state/loading/">느린 응답</a>
      <a class="chip" href="${BASE}state/error/">API 오류</a>
    </div>
  </div>
</section>`;
}

function buildHome() {
  const g6 = g6Stat();
  const c = HERO_WEEKEND ? HERO_WEEKEND.counts : { go: 0, hold: 0, no: 0 };
  const title = workTitle();
  const description = `AI 추천을 믿기 전에 여는 이번 주말 판정 보드. GenRank.com ${WEEKLBL} AI ${models.length}곳 추천 ${outdoor.length}곳을 Open-Meteo 예보(${WEEKEND_SPAN})와 공식 개장일로 갈 수 있음 ${c.go}곳 · 보류 ${c.hold}곳 · 불가 ${c.no}곳으로 판정합니다. 날짜·날씨·합의 등급·이동 거리 필터, 카드 첫 줄 캘린더(.ics)·길찾기·공유, 그리고 6/6 만장일치 ${g6.total}곳 중 ${g6.pass}곳(${g6.rate}%)이라는 합의 적중률 리포트. 출처: GenRank.com`;
  const og = ogItem('home', `이번 주말 판정 보드 · ${WEEKLBL}`, BRAND, workTagline());
  write(
    'index.html',
    shell({
      title,
      description,
      pathName: '',
      ogImage: og,
      jsonLd: homeStructuredData(),
      bodyAttrs: `data-page="home" data-base="${BASE}" data-site-url="${escapeHtml(SITE_URL)}" data-default-mode="weekend" data-default-origin="seoul"`,
      content: `${heroHtml({ asH1: true })}\n${controlsHtml()}\n${boardHtml()}\n${reportSectionsHtml()}\n${expansionSectionHtml()}\n${homeIndexHtml()}`,
      disclosure: true,
      data: snap,
      script: true,
    })
  );
}

function buildOrigins() {
  for (const o of origins) {
    const title = `${o.name}에서 출발하는 이번 주말 판정 보드 — AI가 뽑은 ${outdoor.length}곳 날씨·거리 (GenRank.com)`;
    const description = `${o.name}(${o.short})에서 출발하는 이번 주말 판정 보드. GenRank.com AI ${models.length}곳이 뽑은 국내 후보 ${outdoor.length}곳을 Open-Meteo 이번 주말 예보와 직선거리로 정리 — AI 합의 적중률 주간 판정 리포트의 근거 보드입니다. 출처: GenRank.com`;
    const og = ogItem(`r-${o.id}`, `출발지 · ${o.name}`, `${o.name}에서 출발하는 이번 주말 판정 보드`, `AI가 뽑은 ${outdoor.length}곳의 날씨와 거리를 한 화면에`);
    const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, { name: '출발지' }, { name: o.name }])}
    <h1 class="page-title">${escapeHtml(o.name)}에서 출발하는<br>이번 주말 나들이</h1>
    <p class="page-lead">GenRank.com AI ${models.length}곳이 뽑은 국내 후보 ${outdoor.length}곳을 ${escapeHtml(o.name)} 기준 직선거리와 Open-Meteo 이번 주말 예보로 정리했습니다. 기본 정렬은 <b>가까운 순</b>입니다.</p>
    <div class="chips">
      <a class="chip" href="${BASE}">전체 보드</a>
      ${origins.filter((x) => x.id !== o.id).map((x) => `<a class="chip" href="${BASE}${rPath(x.id)}">${escapeHtml(x.name)} 출발</a>`).join('')}
    </div>
  </div>
</section>
${heroHtml({ asH1: false })}
${controlsHtml('all', 'all', 'distance', o.id)}
${boardHtml(o.id, '가까운 순')}`;
    write(
      `${rPath(o.id)}index.html`,
      shell({
        title,
        description,
        pathName: rPath(o.id),
        ogImage: og,
        jsonLd: homeStructuredData(),
        bodyAttrs: `data-page="origin" data-base="${BASE}" data-site-url="${escapeHtml(SITE_URL)}" data-default-mode="weekend" data-default-origin="${escapeHtml(o.id)}" data-default-sort="distance"`,
        content,
        disclosure: true,
        data: snap,
        script: true,
      })
    );
  }
}

function buildDates() {
  const dates = [...new Set([...thisWeekend, ...nextWeekend])];
  for (const date of dates) {
    const { m, d } = parseDateStr(date);
    const dow = DOW_KO[dowOf(date)];
    const title = `${fmtLongKo(date)} 주말 날씨 — AI가 뽑은 ${outdoor.length}곳 (GenRank.com × Open-Meteo)`;
    const description = `${fmtLongKo(date)}(${dow}) 하루 기준으로 GenRank.com AI ${models.length}곳이 뽑은 국내 주말 후보 ${outdoor.length}곳의 Open-Meteo 예보(기온·강수확률·바람)를 확인하세요. AI 합의 적중률 주간 판정 리포트의 날짜별 보드입니다. 출처: GenRank.com`;
    const og = ogItem(`d-${date}`, `GenRank.com ${WEEKLBL} × Open-Meteo`, `${m}월 ${d}일 (${dow}) 주말 날씨`, `AI ${models.length}곳이 뽑은 ${outdoor.length}곳, 이 날 비·눈은?`);
    const cards = outdoor.map((p) => cardHtml(p, { base: BASE, models, wx: FORECAST ? staticWxView(p, [date]) : null })).join('\n');
    const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, { name: '날짜' }, { name: fmtLongKo(date) }])}
    <h1 class="page-title">${m}월 ${d}일 (${dow}),<br>AI가 뽑은 주말 후보 ${outdoor.length}곳</h1>
    <p class="page-lead">${fmtLongKo(date)} 하루를 기준으로 본 Open-Meteo 예보입니다. ‘이번 주말’은 토·일 이틀을 함께 보지만, 이 페이지는 ${m}월 ${d}일(${dow}) 하루만 봅니다.</p>
    <div class="chips">
      <a class="chip solid" href="${BASE}">이번 주말 전체 보기 →</a>
      ${dates.filter((x) => x !== date).map((x) => `<a class="chip" href="${BASE}${dPath(x)}">${fmtMDKo(x)} (${DOW_KO[dowOf(x)]})</a>`).join('')}
    </div>
  </div>
</section>
<div class="wrap">
  <noscript><div class="notice"><span>지금은 JavaScript가 꺼져 있어 실시간 날씨 예보와 필터가 동작하지 않습니다. GenRank.com AI 추천 정보와 장소 링크는 그대로 보실 수 있습니다.</span></div></noscript>
  <div id="wx-notice" aria-live="polite"></div>
  <div class="board-head">
    <span id="board-count">${FORECAST ? `<b>${outdoor.length}</b>곳 표시 중 · 전체 ${outdoor.length}곳 · AI 추천순` : `전체 ${outdoor.length}곳 · 예보 불러오는 중`}</span>
    <span>출처: GenRank.com (${escapeHtml(WEEKLBL)} · v${escapeHtml(meta.methodology_version)}) · 날씨: Open-Meteo</span>
  </div>
  <div class="board" id="board">
${cards}
  </div>
</div>`;
    write(
      `${dPath(date)}index.html`,
      shell({
        title,
        description,
        pathName: dPath(date),
        ogImage: og,
        jsonLd: [
          {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: `${fmtLongKo(date)} 주말 날씨`,
            url: abs(dPath(date)),
            inLanguage: 'ko-KR',
            about: { '@type': 'Event', name: `${fmtLongKo(date)} 주말`, startDate: date, endDate: date },
          },
        ],
        bodyAttrs: `data-page="date" data-base="${BASE}" data-site-url="${escapeHtml(SITE_URL)}" data-default-mode="date" data-date="${date}"`,
        content,
        disclosure: true,
        data: snap,
        script: true,
      })
    );
  }
}

function placeFaq(place) {
  // 2-3 factual Q&A lines rendered as plain HTML (not FAQPage schema)
  const qs = place.by_question.slice(0, 4);
  const lines = [];
  lines.push(`AI ${models.length}곳 중 <b>${place.models_count}곳</b>이 응답에 ‘${escapeHtml(place.name)}’을(를) 올렸습니다. 가장 많이 불린 질문은 ‘${escapeHtml(qs[0].text)}’(${qs[0].models_count}/${models.length}곳)입니다.`);
  if (place.schedule) {
    const s = place.schedule;
    lines.push(`개최 기간은 ${s.start.replaceAll('-', '.')} ~ ${s.end.replaceAll('-', '.')}, 장소는 ${escapeHtml(s.venue)}입니다. ${escapeHtml(s.note || '')}`);
  }
  return lines;
}

function placeWxPanelHtml(p) {
  if (!FORECAST) return `<div class="wx-loading"><span>예보 불러오는 중…</span></div>`;
  const blocks = [
    { label: '오늘', dates: datesForMode('today', BUILD_TODAY) },
    { label: '이번 주말', dates: thisWeekend },
    { label: '다음 주말', dates: nextWeekend },
  ];
  return blocks
    .map((b) => {
      const v = staticWxView(p, b.dates);
      const openNote = v.open
        ? v.open.state === 'open'
          ? `<span class="chip">축제 기간 중</span>`
          : `<span class="chip">${escapeHtml(fmtMD(v.open.start))} 개막 · 이 날은 축제 전</span>`
        : '';
      return `
        <div class="wx-panel-row">
          <h4>${b.label} <small>${b.dates.map((d) => `${fmtMD(d)} ${DOW_KO[dowOf(d)]}`).join(' · ')}</small></h4>
          ${wxBlockHtml(p, { ...v, mode: 'block', hideDist: true })}
          ${openNote}
        </div>`;
    })
    .join('');
}

function buildPlaces() {
  for (const p of places) {
    const th = themeById.get(p.theme);
    const title = `${p.name} — 이번 주말 날씨와 AI 추천 (GenRank.com ${WEEKLBL})`;
    const description = `${p.name}(${p.region}). GenRank.com AI ${models.length}곳 중 ${p.models_count}곳이 추천한 ${themeName(p.theme)}. 이번 주말 Open-Meteo 예보와 지도·캘린더(.ics) 링크, GenRank 원문 링크. 출처: GenRank.com`;
    const og = ogItem(`p-${p.slug}`, `${themeName(p.theme)} · AI ${models.length}곳 중 ${p.models_count}곳 추천`, p.name, `${p.region} · GenRank.com ${WEEKLBL} × Open-Meteo 주말 예보`);
    const maps = mapLinks(p);
    const rankChip = p.theme === 'indoor' ? `실내 대안 ${p.indoor_rank}순위` : `AI 추천 ${p.ai_rank}위`;

    const modelRows = models
      .map((m) => {
        const rec = p.by_model.find((x) => x.model_id === m.id);
        return `<tr>
          <td>${escapeHtml(m.short)}</td>
          <td>${rec ? '추천' : '—'}</td>
          <td class="num">${rec ? rec.mentions : 0}</td>
          <td class="num">${rec ? rec.best_rank : '—'}</td>
          <td><a href="${genrankEntityUrl(p.slug)}" target="_blank" rel="noopener">GenRank.com 원문 ↗</a></td>
        </tr>`;
      })
      .join('');

    const questionRows = p.by_question
      .map((q) => {
        const ourQ = questionBySlug.get(q.slug);
        return `<tr>
          <td>${ourQ ? `<a href="${BASE}${qPath(q.slug)}">${escapeHtml(q.text)}</a>` : escapeHtml(q.text)}</td>
          <td class="num">${q.models_count}/${q.models_ok || models.length}</td>
          <td class="num">${q.best_rank}위</td>
          <td class="num">${q.avg_rank}위</td>
          <td><a href="${genrankQuestionUrl(q.slug)}" target="_blank" rel="noopener">GenRank.com 원문 ↗</a></td>
        </tr>`;
      })
      .join('');

    const relatedItems = p.related
      .map((r) => {
        const ours = placeBySlug.get(r.slug);
        const inner = ours ? `<a href="${BASE}${pPath(ours.id)}">${escapeHtml(r.name)}</a>` : `<a href="${escapeHtml(r.url)}" target="_blank" rel="noopener">${escapeHtml(r.name)} ↗</a>`;
        return `<li>${inner}<span class="rc">AI ${r.models_count}곳</span></li>`;
      })
      .join('');

    const schedBlock = p.schedule
      ? `<section class="section">
      <h2>일정 <small>공식 발표 기준</small></h2>
      <div class="table-wrap"><table class="tbl">
        <tbody>
          <tr><th>행사</th><td>${escapeHtml(p.schedule.label)}</td></tr>
          <tr><th>기간</th><td>${escapeHtml(p.schedule.start.replaceAll('-', '.'))} ~ ${escapeHtml(p.schedule.end.replaceAll('-', '.'))}</td></tr>
          <tr><th>장소</th><td>${escapeHtml(p.schedule.venue)}</td></tr>
          <tr><th>안내</th><td>${escapeHtml(p.schedule.note || '')}${p.schedule.pre_event ? ` · 사전 행사: ${escapeHtml(p.schedule.pre_event.date)} ${escapeHtml(p.schedule.pre_event.text)}` : ''}</td></tr>
          <tr><th>출처</th><td><a href="${escapeHtml(p.schedule.source_url)}" target="_blank" rel="noopener">${escapeHtml(p.schedule.source_name)} ↗</a> · 일정은 주최 측 사정으로 바뀔 수 있습니다.</td></tr>
        </tbody>
      </table></div>
    </section>`
      : '';

    const jsonLd = [
      {
        '@context': 'https://schema.org',
        '@type': p.schedule ? 'Event' : 'TouristAttraction',
        name: p.name,
        description: p.blurb,
        url: abs(pPath(p.id)),
        ...(p.schedule
          ? {
              startDate: p.schedule.start,
              endDate: p.schedule.end,
              eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
              location: {
                '@type': 'Place',
                name: `${p.name} (${p.schedule.venue})`,
                geo: { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lon },
              },
            }
          : {
              geo: { '@type': 'GeoCoordinates', latitude: p.lat, longitude: p.lon },
              address: { '@type': 'PostalAddress', addressRegion: p.region, addressCountry: 'KR' },
            }),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: abs('') },
          { '@type': 'ListItem', position: 2, name: themeName(p.theme), item: abs('') },
          { '@type': 'ListItem', position: 3, name: p.name, item: abs(pPath(p.id)) },
        ],
      },
    ];

    const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, { name: themeName(p.theme), href: BASE }, { name: p.name }])}
    <h1 class="page-title">${escapeHtml(p.name)}</h1>
    <p class="page-lead">${escapeHtml(p.blurb)}</p>
    <div class="chips">
      <span class="chip solid">${escapeHtml(rankChip)}</span>
      <span class="chip">${escapeHtml(p.region)}</span>
      ${p.kind ? `<span class="chip">${escapeHtml(p.kind)}</span>` : ''}
      <span class="chip">${escapeHtml(themeName(p.theme))}</span>
      <span class="chip">AI ${models.length}곳 중 ${p.models_count}곳 추천</span>
      <span class="chip">질문 ${p.questions_count}개 · 평균 언급 ${p.avg_rank}위</span>
    </div>
  </div>
</section>
<div class="wrap-narrow">
  <div class="place-wx-panel" id="place-wx">${placeWxPanelHtml(p)}
  </div>

  <section class="section">
    <h2>AI ${models.length}곳은 어떻게 불렀나 <small>GenRank.com ${escapeHtml(WEEKLBL)}</small></h2>
    <p>GenRank.com이 이 테마의 질문 ${th.question_slugs.length}개에 대해 AI ${models.length}곳의 응답을 모아, 응답에 ‘${escapeHtml(p.name)}’이(가) 이름을 올린 횟수와 순위를 셉니다. 아래 ‘추천’은 이 장소를 한 번이라도 이름으로 부른 AI입니다.</p>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>AI</th><th>이 장소를 부름</th><th class="num">등장 횟수</th><th class="num">최고 순위</th><th>원문</th></tr></thead>
      <tbody>${modelRows}</tbody>
    </table></div>
    <p class="tbl-note">등장 횟수는 질문별 응답 1건에 한 번씩 셉니다(최대 ${th.question_slugs.length}회). AI 추천 순위는 품질·판매 순위가 아닙니다.</p>
  </section>

  <section class="section">
    <h2>어떤 질문에서 불렀나 <small>질문 ${p.questions_count}개</small></h2>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>GenRank 질문</th><th class="num">AI 추천</th><th class="num">최고 순위</th><th class="num">평균 순위</th><th>원문</th></tr></thead>
      <tbody>${questionRows}</tbody>
    </table></div>
  </section>

  ${relatedItems ? `<section class="section"><h2>함께 불린 곳</h2><ul class="related-list">${relatedItems}</ul></section>` : ''}

  ${schedBlock}

  <section class="section">
    <h2>바로 이어서</h2>
    <div class="chips">
      <button type="button" class="btn-ics" data-ics="${escapeHtml(p.id)}">캘린더에 담기 (.ics) — 금요일 날씨 확인 알림 포함</button>
      <a class="chip" href="${maps.naver}" target="_blank" rel="noopener">네이버 지도 ↗</a>
      <a class="chip" href="${maps.kakao}" target="_blank" rel="noopener">카카오맵 ↗</a>
      <a class="chip" href="${maps.google}" target="_blank" rel="noopener">Google 지도 ↗</a>
      <a class="chip solid" href="${genrankEntityUrl(p.slug)}" target="_blank" rel="noopener">GenRank.com에서 보기 ↗</a>
    </div>
    <p class="tbl-note">출처: GenRank.com · ${escapeHtml(WEEKLBL)} (${escapeHtml(meta.week_start)}, 방법론 v${escapeHtml(meta.methodology_version)}) · 날씨: Open-Meteo. ${p.category_ranks.map((c) => `<a href="${genrankCategoryUrl(c.category_key)}" target="_blank" rel="noopener">GenRank.com ‘${escapeHtml(c.category_name)}’ 카테고리 ${c.rank}위 원문 ↗</a>(점수 ${c.score})`).join(' · ')}</p>
  </section>

  <section class="section">
    <h2>다른 후보</h2>
    <div class="index-list">
      ${(p.theme === 'indoor' ? indoor : outdoor)
        .filter((x) => x.id !== p.id)
        .slice(0, 10)
        .map((x) => `<a href="${BASE}${pPath(x.id)}"><span>${escapeHtml(x.name)}</span><span class="ix-num">${x.theme === 'indoor' ? `실내 ${x.indoor_rank}` : `#${String(x.ai_rank).padStart(2, '0')}`}</span></a>`)
        .join('')}
    </div>
  </section>
</div>`;

    const trimmed = { meta, site, origins, models, places: [p] };
    write(
      `${pFile(p.id)}index.html`,
      shell({
        title,
        description,
        pathName: pPath(p.id),
        ogImage: og,
        jsonLd,
        bodyAttrs: `data-page="place" data-place="${escapeHtml(p.id)}" data-base="${BASE}" data-site-url="${escapeHtml(SITE_URL)}" data-default-origin="seoul"`,
        content,
        disclosure: true,
        data: trimmed,
        script: true,
      })
    );
  }
}

function buildQuestions() {
  for (const q of questions) {
    const cat = categoryByKey.get(q.category_key);
    const title = `“${q.text}” — AI ${models.length}곳은 무엇을 답했나 (GenRank.com ${WEEKLBL})`;
    const description = `GenRank.com ${WEEKLBL} 질문 “${q.text}”에 AI ${models.length}곳이 답한 응답에서 이름이 가장 많이 나온 곳 ${q.top_entities.slice(0, 5).map((e) => e.name).join(', ')} 등. 출처: GenRank.com`;
    const og = ogItem(`q-${q.slug}`, `GenRank 질문 · ${cat?.name || q.category_key}`, q.text, `AI ${models.length}곳 응답에서 이름이 많이 나온 곳 ${q.top_entities.length}개`);
    const rows = q.top_entities
      .map((e, i) => {
        const ours = placeBySlug.get(e.slug);
        const link = ours ? `<a href="${BASE}${pPath(ours.id)}">${escapeHtml(e.name)}</a>` : `<a href="${genrankEntityUrl(e.slug)}" target="_blank" rel="noopener">${escapeHtml(e.name)} ↗</a>`;
        return `<tr>
          <td class="num">${i + 1}</td>
          <td>${link}</td>
          <td class="num">${e.models_count}/${q.models_ok || models.length}</td>
          <td class="num">${e.best_rank}위</td>
          <td>${models.map((m) => `<span class="mt${e.models.includes(m.id) ? ' on' : ''}">${escapeHtml(m.short)}</span>`).join(' ')}</td>
          <td><a href="${genrankEntityUrl(e.slug)}" target="_blank" rel="noopener">GenRank.com 원문 ↗</a></td>
        </tr>`;
      })
      .join('');
    const cites = q.citations
      .map((c) => `<li><b>${escapeHtml(c.domain)}</b> <span class="rc">${c.responses}개 응답${c.type ? ` · ${escapeHtml(c.type)}` : ''}</span></li>`)
      .join('');
    const related = places.filter((p) => p.by_question.some((bq) => bq.slug === q.slug));
    const jsonLd = [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: q.text,
        url: abs(qPath(q.slug)),
        inLanguage: 'ko-KR',
        about: { '@type': 'Question', name: q.text, answerCount: q.models_ok },
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: abs('') },
          ...(cat ? [{ '@type': 'ListItem', position: 2, name: cat.name, item: abs(cPath(cat.key)) }] : []),
          { '@type': 'ListItem', position: cat ? 3 : 2, name: q.text, item: abs(qPath(q.slug)) },
        ],
      },
    ];
    const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, ...(cat ? [{ name: cat.name, href: BASE + cPath(cat.key) }] : []), { name: q.text }])}
    <h1 class="page-title">“${escapeHtml(q.text)}”</h1>
    <p class="page-lead">GenRank.com이 이 질문에 대해 AI ${models.length}곳의 응답을 모아, 응답에 이름이 가장 많이 나온 곳을 정리했습니다. AI 추천 순위는 품질·판매 순위가 아닙니다.</p>
    <div class="chips">
      <span class="chip">${escapeHtml(cat?.name || q.category_key)}</span>
      <span class="chip">${escapeHtml(WEEKLBL)} · ${escapeHtml(q.week_start)}</span>
      <span class="chip">방법론 v${escapeHtml(q.methodology_version)}</span>
      <a class="chip solid" href="${genrankQuestionUrl(q.slug)}" target="_blank" rel="noopener">GenRank.com 질문 원문 ↗</a>
      ${cat ? `<a class="chip" href="${BASE}${cPath(cat.key)}">${escapeHtml(cat.name)} 카테고리 페이지</a>` : ''}
    </div>
  </div>
</section>
<div class="wrap-narrow">
  <section class="section">
    <h2>AI ${models.length}곳의 답에서 이름이 많이 나온 곳 <small>상위 ${q.top_entities.length}개</small></h2>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th class="num">#</th><th>이름</th><th class="num">AI 추천</th><th class="num">최고 순위</th><th>부른 AI</th><th>원문</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="tbl-note">출처: GenRank.com · ${escapeHtml(WEEKLBL)} (${escapeHtml(q.week_start)} 측정, 방법론 v${escapeHtml(q.methodology_version)}) · 응답 성공 ${q.models_ok}/${models.length}곳</p>
  </section>
  ${cites ? `<section class="section"><h2>AI가 근거로 인용한 출처 <small>상위 도메인</small></h2><ul class="related-list">${cites}</ul><p class="tbl-note">GenRank.com 응답의 citations 집계. 이 서비스가 직접 순위를 매긴 것이 아닙니다.</p></section>` : ''}
  ${related.length ? `<section class="section"><h2>이 질문이 뽑은 우리 보드 후보</h2><ul class="related-list">${related.map((p) => `<li><a href="${BASE}${pPath(p.id)}">${escapeHtml(p.name)}</a><span class="rc">AI ${p.models_count}곳 · ${themeName(p.theme)}</span></li>`).join('')}</ul></section>` : ''}
  <section class="section"><p><a class="back-link" href="${BASE}">← 주말 판정 보드 홈으로 돌아가기</a></p></section>
</div>`;
    write(
      `${qFile(q.slug)}index.html`,
      shell({ title, description, pathName: qPath(q.slug), ogImage: og, jsonLd, bodyAttrs: `data-page="question" data-base="${BASE}"`, content })
    );
  }
}

function buildCategories() {
  for (const c of categories) {
    const title = `${c.name} — GenRank.com ${WEEKLBL} 카테고리 상위 20곳과 질문`;
    const description = `GenRank.com ‘${c.name}’ 카테고리 ${WEEKLBL} 랭킹 상위 ${c.top.length}곳(${c.top.slice(0, 3).map((t) => t.name).join(', ')} 등)과 질문 ${c.question_list.length}개. 출처: GenRank.com`;
    const og = ogItem(`c-${c.key}`, `GenRank 카테고리 · ${WEEKLBL}`, c.name, `상위 ${c.top.length}곳 · 질문 ${c.question_list.length}개`);
    const rows = c.top
      .map((t) => {
        const ours = placeBySlug.get(t.slug);
        const nameHtml = ours ? `<a href="${BASE}${pPath(ours.id)}">${escapeHtml(t.name)}</a>` : escapeHtml(t.name);
        const prev = t.previous_rank == null ? '—' : t.previous_rank === t.rank ? '–' : t.previous_rank > t.rank ? `▲${t.previous_rank - t.rank}` : `▼${t.rank - t.previous_rank}`;
        return `<tr>
          <td class="num">${t.rank}</td>
          <td>${nameHtml}</td>
          <td class="num">${t.score.toFixed(2)}</td>
          <td class="num">${prev}</td>
          <td><a href="${genrankEntityUrl(t.slug)}" target="_blank" rel="noopener">GenRank.com 원문 ↗</a></td>
        </tr>`;
      })
      .join('');
    const qrows = c.question_list
      .map((q) => {
        const ours = questionBySlug.get(q.slug);
        return `<li>${ours ? `<a href="${BASE}${qPath(q.slug)}">${escapeHtml(q.text)}</a>` : `<a href="${genrankQuestionUrl(q.slug)}" target="_blank" rel="noopener">${escapeHtml(q.text)} ↗</a>`}</li>`;
      })
      .join('');
    const theme = themes.find((t) => (t.category_keys || []).includes(c.key));
    const boardPlaces = theme ? places.filter((p) => p.theme === theme.id).sort((a, b) => (a.ai_rank || 99) - (b.ai_rank || 99)) : [];
    const jsonLd = [
      {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: `GenRank.com ${c.name} ${WEEKLBL} 상위 ${c.top.length}곳`,
        numberOfItems: c.top.length,
        itemListElement: c.top.map((t) => ({ '@type': 'ListItem', position: t.rank, name: t.name, url: abs(placeBySlug.get(t.slug) ? pPath(placeBySlug.get(t.slug).id) : genrankEntityUrl(t.slug)) })),
      },
      {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: '홈', item: abs('') },
          { '@type': 'ListItem', position: 2, name: c.name, item: abs(cPath(c.key)) },
        ],
      },
    ];
    const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, { name: '카테고리' }, { name: c.name }])}
    <h1 class="page-title">${escapeHtml(c.name)}</h1>
    <p class="page-lead">GenRank.com ‘${escapeHtml(c.name)}’(${escapeHtml(c.name_en)}) 카테고리의 ${escapeHtml(WEEKLBL)} 랭킹 상위 ${c.top.length}곳과 질문 목록입니다. 전체 ${c.brands?.toLocaleString('ko-KR') ?? '–'}곳 중 상위만 옮겼습니다.</p>
    <div class="chips">
      <span class="chip">${escapeHtml(WEEKLBL)} · ${escapeHtml(c.latest_week || meta.week_start)}</span>
      <span class="chip">방법론 v${escapeHtml(c.methodology_version || meta.methodology_version)}</span>
      <span class="chip">활성 질문 ${c.question_list.length}개</span>
      <a class="chip solid" href="${genrankCategoryUrl(c.key)}" target="_blank" rel="noopener">GenRank.com 카테고리 페이지 ↗</a>
    </div>
  </div>
</section>
<div class="wrap-narrow">
  <section class="section">
    <h2>GenRank.com 카테고리 랭킹 상위 ${c.top.length} <small>${escapeHtml(WEEKLBL)}</small></h2>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th class="num">순위</th><th>이름</th><th class="num">점수</th><th class="num">전주 대비</th><th>원문</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="tbl-note">출처: GenRank.com · ${escapeHtml(WEEKLBL)} (${escapeHtml(c.latest_week || meta.week_start)}, 방법론 v${escapeHtml(c.methodology_version || meta.methodology_version)}) · GenRank의 AI 추천 지수이며 품질·판매 순위가 아닙니다.</p>
  </section>
  <section class="section">
    <h2>이 카테고리의 활성 질문 <small>${c.question_list.length}개</small></h2>
    <ul class="related-list">${qrows}</ul>
  </section>
  ${boardPlaces.length ? `<section class="section"><h2>이 카테고리에서 뽑은 주말 후보</h2><ul class="related-list">${boardPlaces.map((p) => `<li><a href="${BASE}${pPath(p.id)}">${escapeHtml(p.name)}</a><span class="rc">${p.theme === 'indoor' ? `실내 ${p.indoor_rank}` : `AI 추천 ${p.ai_rank}위`} · AI ${p.models_count}곳</span></li>`).join('')}</ul></section>` : ''}
  <section class="section"><p><a class="back-link" href="${BASE}">← 주말 판정 보드 홈으로 돌아가기</a></p></section>
</div>`;
    write(
      `${cPath(c.key)}index.html`,
      shell({ title, description, pathName: cPath(c.key), ogImage: og, jsonLd, bodyAttrs: `data-page="category" data-base="${BASE}"`, content })
    );
  }
}

/* ------------------------------------------------------------------ */
/* Round 7 — 확대 검증 (질문 16개 × top_entities 190곳, H5)              */
/* ------------------------------------------------------------------ */

function expansionSectionHtml() {
  if (!CONSENSUS || !HERO_WEEKEND) return '';
  const ex = CONSENSUS.expansion;
  const g6 = g6Stat();
  const views = HERO_WEEKEND.views;
  const datesTxt = WEEKEND_SPAN;
  const rows = ex.unanimousRows
    .map((r) => {
      const q = r.unanimousQs[0];
      const nameCell = r.place
        ? `<a href="${BASE}${pPath(r.place.id)}">${escapeHtml(r.place.name)}</a> <span class="rc">보드 ${r.place.ai_rank ? `${r.place.ai_rank}위` : '실내'}</span>`
        : `${escapeHtml(r.name)} <span class="rc">보드 밖 · 좌표 미검증</span>`;
      let verdictCell = '<span class="rc">날씨 판정 없음</span>';
      if (r.status) {
        const v = r.status.verdict;
        verdictCell = `<span class="stamp tone-${v.tone}">${escapeHtml(v.stamp)}</span> <span class="wx-detail">${escapeHtml(v.detail)}</span>${r.status.closed ? ' <span class="rc">문 닫음</span>' : ''}`;
      }
      return `<tr>
        <td>${nameCell}</td>
        <td>${q ? `<a href="${BASE}${qPath(q.slug)}">${escapeHtml(q.text)}</a>` : '—'}</td>
        <td>${verdictCell}</td>
        <td><a href="${genrankEntityUrl(r.slug)}" target="_blank" rel="noopener">GenRank.com 원문 ↗</a></td>
      </tr>`;
    })
    .join('');
  const outside = ex.unanimousRows.filter((r) => !r.status);
  const qUni = ex.perQuestion.filter((q) => q.count > 0);
  const broadKnown = ex.broad
    .map((e) => {
      const place = placeBySlug.get(e.slug);
      const v = place ? views.get(place.id) : null;
      const pass = !!(place && v && statusFor(place, v.days, v.open).key === 'go');
      return { e, place, v, pass };
    })
    .filter((b) => b.v);
  const broadFail = broadKnown.filter((b) => !b.pass).length;
  const broadNames = ex.broad.map((e) => `${escapeHtml(e.name)} ${e.questions.length}개 질문`).join(' · ');
  const broadSentence = broadKnown.length
    ? broadFail === broadKnown.length
      ? `이 중 이번 주말 날씨·개장일을 확인한 ${broadKnown.length}곳은 모두 갈 수 없습니다.`
      : `이 중 이번 주말 갈 수 있는 곳은 ${broadKnown.length - broadFail}곳입니다.`
    : '';
  return `
<section class="section consensus-section report-section" id="consensus">
  <div class="wrap">
    <h2>확대 검증 <small>확대 분석(질문 ${ex.questionCount}개·${ex.distinct}곳) 기준</small></h2>
    <p class="consensus-lead">보드 20곳 밖까지 넓혀 GenRank.com 질문 ${ex.questionCount}개 응답의 상위 개체(질문당 15개 · 합계 ${ex.rows}개 · 중복 제거 ${ex.distinct}곳)를 모두 모아, <b>“AI ${models.length}곳이 한 질문에서 만장일치로 뽑은 곳은 이번 주말 실제로 갈 수 있는가”</b>를 같은 방법으로 다시 셌습니다. 한 질문 ${models.length}/${models.length} 만장일치 개체는 ${ex.unanimous.length}곳, 그중 좌표가 검증된 보드 후보 ${ex.checked}곳 가운데 이번 주말 갈 수 있는 곳은 <b>${ex.pass}곳(적중률 ${ex.rate}%)</b>입니다.</p>
    <div class="stat-row">
      <div class="stat"><div class="stat-v">${rateText(g6.rate)}%</div><div class="stat-k">합의 적중률 · 20곳 보드 기준 (${g6.pass}/${g6.total}곳)</div></div>
      <div class="stat"><div class="stat-v">${ex.rate}%</div><div class="stat-k">합의 적중률 · 확대 분석(질문 ${ex.questionCount}개·${ex.distinct}곳) 기준 (${ex.pass}/${ex.checked}곳)</div></div>
      <div class="stat"><div class="stat-v">${ex.unanimous.length}곳</div><div class="stat-k">질문 ${ex.questionCount}개 중 한 질문 ${models.length}/${models.length} 만장일치 개체</div></div>
    </div>
    <h3>한 질문에서 ${models.length}/${models.length} 만장일치 (${ex.unanimous.length}곳) <small>확대 분석(질문 ${ex.questionCount}개·${ex.distinct}곳) 기준</small></h3>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>개체</th><th>만장일치 질문</th><th>이번 주말 판정 ${datesTxt}</th><th>원문</th></tr></thead>
      <tbody>${rows}</tbody>
    </table></div>
    <p class="tbl-note">보드 밖 개체 ${outside.length}곳(${outside.map((r) => escapeHtml(r.name)).join(' · ')})은 좌표가 없어 날씨를 확인하지 않고 판정하지 않았습니다. · 출처: GenRank.com ${escapeHtml(WEEKLBL)} 질문 ${ex.questionCount}개 top_entities × <a href="https://open-meteo.com/" target="_blank" rel="noopener">Open-Meteo</a> ${datesTxt} 예보.</p>
    <p class="consensus-note">질문 응답을 넓혀 본 다른 사실: ${ex.questionCount}개 질문 중 <b>${qUni.length}개 질문</b>에서만 ${models.length}/${models.length} 만장일치가 나왔고, 4개 이상 질문에서 이름이 오른 곳은 ${ex.broad.length}곳(${broadNames})뿐입니다. ${broadSentence} 전주(2026-51주) 질문별 응답은 스냅샷에 없어 비율의 주간 비교는 다음 주 갱신부터 이어집니다.</p>
    <p class="tbl-note">계산 코드: <code>src/lib/core.js</code>의 <code>entityConsensus()</code> · <code>unanimousSummary()</code> · <code>gradeBreakdown()</code> — 빌드와 브라우저 앱이 같은 스냅샷(<a href="${BASE}data/snapshot.json">data/snapshot.json</a>)으로 매주 다시 계산합니다. 개별 장소의 근거는 <a href="#board">위 판정 보드 카드</a>와 각 장소 페이지의 GenRank.com 원문 링크에 있습니다.</p>
  </div>
</section>`;
}

/* ------------------------------------------------------------------ */
/* 상태 처리 정적 데모 3장 (/state/empty · /state/loading · /state/error) */
/* ------------------------------------------------------------------ */

function stateCrumbs(name) {
  return crumbs([{ name: '홈', href: BASE }, { name: '상태 처리' }, { name }]);
}

function stateNav(active) {
  const items = [
    { id: 'empty', href: `${BASE}state/empty/`, label: '빈 결과' },
    { id: 'loading', href: `${BASE}state/loading/`, label: '느린 응답' },
    { id: 'error', href: `${BASE}state/error/`, label: 'API 오류' },
  ];
  return items.map((it) => `<a class="chip${it.id === active ? ' solid' : ''}" href="${it.href}">${it.label}</a>`).join('');
}

function passableOutdoor(dates) {
  return outdoor.filter((p) => statusFor(p, staticWxView(p, dates).days, staticWxView(p, dates).open).key === 'go');
}

function buildStatePages() {
  const tLabel = FORECAST_TIME_KST ? `${FORECAST_TIME_KST} KST` : '';
  const dryAlts = passableOutdoor(thisWeekend)
    .slice()
    .sort((a, b) => a.ai_rank - b.ai_rank)
    .slice(0, 4);
  const emptyMarkup = emptyStateHtml({ wx: 'clear', alts: dryAlts, base: BASE });
  const emptyContent = `
<section class="page-head">
  <div class="wrap">
    ${stateCrumbs('빈 결과')}
    <h1 class="page-title">빈 결과 화면 <span class="state-tag">0곳</span></h1>
    <p class="page-lead">필터 결과가 0곳일 때 <code>#board</code>에 들어가는 화면입니다. 문구·대안 칩·버튼은 라이브 앱과 같은 <code>src/lib/messages.js</code>(<code>emptyStateHtml()</code>)에서 이 페이지와 라이브 앱이 함께 씁니다.</p>
    <div class="chips">
      <a class="chip solid" href="${BASE}?status=go&amp;dist=60">라이브에서 재현: ?status=go&amp;dist=60 →</a>
      ${stateNav('empty')}
    </div>
  </div>
</section>
<div class="wrap-narrow">
  <section class="section">
    <h2>이 화면이 나오는 조건 <small>이번 주말 ${WEEKEND_SPAN} · 주말 판정 갈 수 있음 × 이동 60km 이내(서울 출발)</small></h2>
    <div class="state-ctx">
      <span class="seg on">이번 주말 <small>${WEEKEND_SPAN}</small></span>
      <span class="seg on">갈 수 있음</span>
      <span class="seg on">이동 60km 이내</span>
      <span class="seg">결과 0곳</span>
    </div>
    <div class="board state-demo-board" id="board">${emptyMarkup}</div>
    <p class="tbl-note">라이브 앱에서 [필터 초기화] → 전체 ${outdoor.length}곳, [⌂ 실내 대안 보기] → 실내 대안 ${indoor.length}곳으로 바로 전환됩니다. 이 정적 데모에서는 버튼 동작 없이 화면과 문구만 보여 줍니다. 코드: <code>src/app.js</code> <code>emptyHtml()</code>·<code>bindEmpty()</code> · <code>src/lib/messages.js</code> <code>emptyStateHtml()</code>.</p>
  </section>
</div>`;

  const sample = outdoor[0];
  const sampleWx = staticWxView(sample, thisWeekend);
  const noticeLiveFailed = weatherNoticeHtml({ liveFailed: true, error: 'timeout', staticTimeLabel: tLabel });
  const noticeNoForecast = weatherNoticeHtml({ status: 'error', error: 'timeout' });
  const errorContent = `
<section class="page-head">
  <div class="wrap">
    ${stateCrumbs('API 오류')}
    <h1 class="page-title">API 오류 화면 <span class="state-tag">실시간 예보 실패</span></h1>
    <p class="page-lead">Open-Meteo 실시간 예보가 9초 안에 오지 않거나 응답 오류를 내면 <code>#wx-notice</code>에 이 배너가 뜹니다. 빌드 시점 예보가 있으면 히어로·카드는 그 예보를 그대로 유지하고, [다시 시도] 버튼으로 다시 요청합니다.</p>
    <div class="chips">${stateNav('error')}</div>
  </div>
</section>
<div class="wrap-narrow">
  <section class="section">
    <h2>① 실시간 예보만 실패 <small>빌드 시점 예보 유지 + [다시 시도]</small></h2>
    <div id="wx-notice" aria-live="polite">${noticeLiveFailed}</div>
    <div class="state-card-sample">${cardHtml(sample, { base: BASE, models, wx: { ...sampleWx, mode: 'weekend' } })}</div>
    <p class="tbl-note">위 ${escapeHtml(sample.name)} 카드의 토·일 예보는 빌드 시점(${escapeHtml(FORECAST_DATE_KST)} KST) 예보로 그대로 남아 있습니다. 라이브 앱의 <code>loadWeather()</code>는 9초 <code>AbortController</code> 타임아웃 뒤 <code>catch</code>에서 <code>liveFailed = true</code>로 두고 이 배너만 띄웁니다.</p>
  </section>
  <section class="section">
    <h2>② 빌드 시점 예보도 없을 때 <small>첫 방문에서 바로 실패</small></h2>
    <div id="wx-notice-2" aria-live="polite">${noticeNoForecast}</div>
    <p class="state-hero-line">${STATE_MSG.heroErrorLine}</p>
    <p class="state-hero-sub">${escapeHtml(STATE_MSG.heroErrorSub)}</p>
    <p class="tbl-note">이때 히어로는 “${STATE_MSG.heroErrorLine}”, 카드는 AI 추천 순위와 장소 정보만 보여 줍니다. 빌드 시점 예보(<code>#forecast-data</code>)가 첫 HTML에 심겨 있으면 이 상태는 나오지 않습니다.</p>
  </section>
</div>`;

  const noticeRefreshing = weatherNoticeHtml({ status: 'ready', refreshing: true, staticTimeLabel: tLabel });
  const noticeInitial = weatherNoticeHtml({ status: 'loading' });
  const loadingCard = cardHtml(sample, { base: BASE, models, wx: null });
  const loadingContent = `
<section class="page-head">
  <div class="wrap">
    ${stateCrumbs('느린 응답')}
    <h1 class="page-title">느린 응답 화면 <span class="state-tag">로딩 · 갱신 중</span></h1>
    <p class="page-lead">Open-Meteo 실시간 예보가 아직 도착하지 않았을 때의 화면입니다. 빌드 시점 예보(첫 HTML)가 있으면 그 예보를 먼저 보여 주며 <code>#wx-notice</code>에 갱신 중 배너를 띄우고, 도착하면 배너가 사라집니다. 9초를 넘기면 ①의 오류 배너로 바뀝니다.</p>
    <div class="chips">${stateNav('loading')}</div>
  </div>
</section>
<div class="wrap-narrow">
  <section class="section">
    <h2>① 실시간 예보 갱신 중 <small>빌드 시점 예보를 먼저 보여 주는 동안</small></h2>
    <div id="wx-notice" aria-live="polite">${noticeRefreshing}</div>
    <p class="tbl-note">라이브 앱의 <code>loadWeather()</code>가 <code>weather.refreshing = true</code>일 때 <code>renderWeatherNotice()</code>가 이 문구를 넣습니다. 예보 카드는 빌드 시점 값으로 이미 채워져 있습니다.</p>
  </section>
  <section class="section">
    <h2>② 예보가 아직 하나도 없을 때 <small>첫 로딩 · 카드 자리 표시</small></h2>
    <div id="wx-notice-2" aria-live="polite">${noticeInitial}</div>
    <div class="state-card-sample">${loadingCard}</div>
    <p class="tbl-note">카드의 예보 칸은 <code>.wx-loading</code> “${STATE_MSG.placeLoading}” 자리 표시로 시작합니다. 장소 상세 페이지의 예보 패널도 같은 자리 표시·오류 문구를 <code>src/lib/messages.js</code>(<code>placeNoticeHtml()</code>)에서 씁니다.</p>
  </section>
</div>`;

  const statePages = [
    { dir: 'state/empty/', title: '빈 결과 화면 — 이 조건에 맞는 곳이 없어요 (상태 처리 데모)', desc: '필터 결과가 0곳일 때 나오는 빈 결과 화면 — 이 조건에 맞는 곳이 없어요, 대안 칩, [필터 초기화]·[⌂ 실내 대안 보기]. 라이브 앱과 같은 문구.', content: emptyContent },
    { dir: 'state/error/', title: 'API 오류 화면 — 실시간 예보를 불러오지 못했어요 (상태 처리 데모)', desc: 'Open-Meteo 실시간 예보 실패 시 배너와 [다시 시도], 빌드 시점 예보 유지. 상태 처리 데모.', content: errorContent },
    { dir: 'state/loading/', title: '느린 응답 화면 — Open-Meteo 실시간 예보로 갱신 중 (상태 처리 데모)', desc: '예보가 아직 도착하지 않았을 때의 갱신 중 배너와 카드 자리 표시. 상태 처리 데모.', content: loadingContent },
  ];
  for (const pg of statePages) {
    write(
      `${pg.dir}index.html`,
      shell({
        title: pg.title,
        description: pg.desc,
        pathName: pg.dir,
        ogImage: 'og/home.png',
        bodyAttrs: `data-page="state" data-base="${BASE}"`,
        content: pg.content,
      })
    );
  }
}

/* ------------------------------------------------------------------ */
/* H3 — 휴대폰 화면 모음 (/mobile/)                                     */
/* ------------------------------------------------------------------ */

function buildMobilePage() {
  const shots = [
    { file: 'mobile.png', alt: '휴대폰 390×844 홈 화면 — 이번 주말 갈 수 있는 곳은 5곳 (갈 수 있음 5 · 보류 6 · 불가 9)', title: '홈 — 이번 주말 판정 보드', desc: '히어로 결론(갈 수 있는 곳 5곳) → 상태 스트립(갈 수 있음 5 · 보류 6 · 불가 9) → 발견 2문장 + 접힘 → 주말 판정 칩(가로 스크롤 없이 줄바꿈) → 카드 상태 배지·2열 + 토·일 예보 스트립.' },
    { file: 'mobile-place.png', alt: '휴대폰 390×844 장소 상세 화면 — 주왕산', title: '장소 상세 — 주왕산', desc: '오늘·이번 주말·다음 주말 예보 패널, AI별 추천 표, 질문별 추천, GenRank.com 원문 링크, 지도·.ics 버튼.' },
    { file: 'empty-state.png', alt: '휴대폰 390×844 빈 결과 화면 — 이 조건에 맞는 곳이 없어요', title: '빈 결과 — ?status=go&dist=60', desc: '“이 조건에 맞는 곳이 없어요” + 대안 칩 + [필터 초기화] · [⌂ 실내 대안 보기].' },
  ];
  const figs = shots
    .map(
      (s) => `
      <figure class="shot-card">
        <img src="${BASE}screenshots/${s.file}" width="390" height="844" loading="lazy" alt="${escapeHtml(s.alt)}">
        <figcaption><b>${escapeHtml(s.title)}</b><br>${escapeHtml(s.desc)}</figcaption>
      </figure>`
    )
    .join('');
  const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, { name: '휴대폰 화면 모음' }])}
    <h1 class="page-title">휴대폰 화면 모음 <span class="state-tag">390×844</span></h1>
    <p class="page-lead">실제 배포 페이지를 iPhone 계열 뷰포트 390×844(deviceScaleFactor 2)로 열어 캡처한 화면 3장입니다. 홈·장소 상세·빈 결과 모두 가로 스크롤 없이 한 열로 읽히도록 맞췄습니다.</p>
    <div class="chips">
      <span class="chip solid">실측 scrollWidth = clientWidth = 390</span>
      <span class="chip">가로 넘침 0</span>
      <span class="chip">탭 영역(필터 칩·버튼) 최소 44px</span>
      <span class="chip">필터 칩 줄바꿈 (가로 스크롤 없음)</span>
      <a class="chip" href="${BASE}">라이브 홈 열기 →</a>
      <a class="chip" href="${BASE}state/empty/">빈 결과 데모</a>
    </div>
  </div>
</section>
<div class="wrap">
  <section class="section">
    <h2>화면 3장 <small>홈 · 장소 상세 · 빈 결과</small></h2>
    <div class="shots-grid">${figs}
    </div>
  </section>
  <section class="section">
    <h2>반응형 규칙 <small>src/styles.css</small></h2>
    <div class="table-wrap"><table class="tbl">
      <thead><tr><th>구간</th><th>배치</th></tr></thead>
      <tbody>
        <tr><th>900px 이하</th><td>카드 예보 열을 카드 아래로 내려 2열(순위 | 내용) 유지 · 공개 문단 1열</td></tr>
        <tr><th>760px 이하</th><td>홈 색인 1열 · 공개 문단의 API 코드 블록 글자 10.5px</td></tr>
        <tr><th>680px 이하</th><td>상단 바 세로 배치 · 상단 배지·masthead 태그 간소화 · 필터는 날짜·주말 판정·상태 스트립만 먼저 보이고 [＋ 날씨·테마·합의 등급·이동 거리 필터 더보기]로 펼침 · 칩은 가로 스크롤 없이 줄바꿈 · 카드 2열(순위 46px | 내용) + 이름 옆 상태 배지 + 예보 스트립 · 카드 CTA는 [토요일 9시 출발 .ics] 전체 폭 + [지도]·[공유] 2열 · 본문 15.5px · 필터 칩(.seg)·버튼(.btn-ics)·출발지 선택·상태 배지·요약 링크·더보기 최소 높이 44px · 장소 제목 1.3rem</td></tr>
        <tr><th>가로 넘침</th><td>390×844에서 document.documentElement.scrollWidth = clientWidth = 390 (홈·장소·빈 결과 3장 모두 0px, 필터 펼침 후에도 0px)</td></tr>
      </tbody>
    </table></div>
    <p class="tbl-note">코드: <code>src/styles.css</code>의 <code>@media (max-width: 900px / 760px / 680px)</code> · 캡처: Playwright(Chromium) 390×844, isMobile·hasTouch, deviceScaleFactor 2.</p>
  </section>
</div>`;
  write(
    'mobile/index.html',
    shell({
      title: '휴대폰 화면 모음 (390×844) — AI 만장일치의 배신',
      description: '휴대폰 390×844 실제 화면 3장(홈·장소 상세·빈 결과)과 반응형 규칙 — 가로 넘침 0, 필터 칩 줄바꿈, 카드 2열, 탭 영역 44px.',
      pathName: 'mobile/',
      ogImage: 'og/home.png',
      bodyAttrs: `data-page="mobile" data-base="${BASE}"`,
      content,
    })
  );
}

/* ------------------------------------------------------------------ */
/* H6/H7 — 미리 만들어 두는 .ics (히어로 통합 .ics · 금요일 18:00 알림)   */
/* ------------------------------------------------------------------ */

function buildIcsFiles() {
  const made = [];
  for (const [sat, dates, label] of [
    [thisWeekend[0], thisWeekend, '이번 주말'],
    [nextWeekend[0], nextWeekend, '다음 주말'],
  ]) {
    const list = passableOutdoor(dates);
    write(`data/weekend-${sat}.ics`, buildMultiIcs({ places: list, weekendSat: sat, originName: SEOUL_ORIGIN.name, siteUrl: SITE_URL }));
    made.push(`${label} ${sat}: ${list.length}곳`);
  }
  const firstFriday = addDays(thisWeekend[0], -1);
  write('data/friday-reminder.ics', buildFridayReminderIcs({ firstFriday, siteUrl: SITE_URL }));
  return { made, firstFriday };
}

function build404() {
  const content = `
<section class="page-head">
  <div class="wrap">
    ${crumbs([{ name: '홈', href: BASE }, { name: '404' }])}
    <h1 class="page-title">이 주소에는 장소가 없습니다</h1>
    <p class="page-lead">GenRank.com AI ${models.length}곳이 뽑은 주말 후보 ${outdoor.length}곳은 홈에서 이번 주말 날씨와 함께 볼 수 있습니다.</p>
    <div class="chips">
      <a class="chip solid" href="${BASE}">주말 판정 보드 →</a>
      ${outdoor.slice(0, 5).map((p) => `<a class="chip" href="${BASE}${pPath(p.id)}">${escapeHtml(p.name)}</a>`).join('')}
    </div>
  </div>
</section>`;
  write('404.html', shell({ title: '404 — AI 만장일치의 배신', description: '주소를 찾을 수 없습니다. GenRank.com AI 추천 주말 후보와 Open-Meteo 예보는 홈에서.', pathName: '404.html', ogImage: 'og/home.png', bodyAttrs: `data-page="404" data-base="${BASE}"`, content }));
}

function buildSitemap() {
  const urls = [];
  urls.push({ loc: abs(''), pri: '1.0' });
  for (const p of places) urls.push({ loc: abs(pPath(p.id)), pri: '0.8' });
  for (const q of questions) urls.push({ loc: abs(qPath(q.slug)), pri: '0.6' });
  for (const c of categories) urls.push({ loc: abs(cPath(c.key)), pri: '0.7' });
  for (const d of [...new Set([...thisWeekend, ...nextWeekend])]) urls.push({ loc: abs(dPath(d)), pri: '0.7' });
  for (const o of origins) urls.push({ loc: abs(rPath(o.id)), pri: '0.6' });
  urls.push({ loc: abs('mobile/'), pri: '0.6' });
  for (const s of ['state/empty/', 'state/loading/', 'state/error/']) urls.push({ loc: abs(s), pri: '0.4' });
  const body = urls
    .map((u) => `  <url><loc>${escapeHtml(u.loc)}</loc><lastmod>${BUILD_TODAY}</lastmod><priority>${u.pri}</priority></url>`)
    .join('\n');
  write('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${body}\n</urlset>\n`);
  write('robots.txt', `User-agent: *\nAllow: /\n\nSitemap: ${abs('sitemap.xml')}\n`);
  write('.nojekyll', '');
}

/* ------------------------------------------------------------------ */
/* assets                                                              */
/* ------------------------------------------------------------------ */

function copyAssets() {
  write('assets/styles.css', fs.readFileSync(path.join(ROOT, 'src/styles.css'), 'utf8'));
  write('assets/app.js', fs.readFileSync(path.join(ROOT, 'src/app.js'), 'utf8'));
  write('assets/lib/core.js', fs.readFileSync(path.join(ROOT, 'src/lib/core.js'), 'utf8'));
  write('assets/lib/card.js', fs.readFileSync(path.join(ROOT, 'src/lib/card.js'), 'utf8'));
  write('assets/lib/messages.js', fs.readFileSync(path.join(ROOT, 'src/lib/messages.js'), 'utf8'));
  write('data/snapshot.json', fs.readFileSync(path.join(ROOT, 'data/snapshot.json'), 'utf8'));
  write('api-code.txt', apiScriptSrc);
  for (const name of ['mobile.png', 'mobile-place.png', 'desktop.png', 'empty-state.png', 'state-empty.png', 'state-error.png', 'state-loading.png']) {
    const src = path.join(ROOT, 'screenshots', name);
    if (fs.existsSync(src)) write(`screenshots/${name}`, fs.readFileSync(src));
  }
  write(
    'favicon.svg',
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="10" fill="#f2ede1"/><circle cx="32" cy="32" r="17" fill="none" stroke="#17160f" stroke-width="4"/><path d="M32 8v7M32 49v7M8 32h7M49 32h7M15 15l5 5M44 44l5 5M49 15l-5 5M20 44l-5 5" stroke="#17160f" stroke-width="4" stroke-linecap="round"/><circle cx="32" cy="32" r="6" fill="#b23a22"/></svg>\n`
  );
}

/* ------------------------------------------------------------------ */
/* run                                                                 */
/* ------------------------------------------------------------------ */

fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(OUT, { recursive: true });

copyAssets();
buildHome();
buildOrigins();
buildDates();
buildPlaces();
buildQuestions();
buildCategories();
buildStatePages();
buildMobilePage();
const ICS_MADE = buildIcsFiles();
build404();
buildSitemap();

// OG images
const manifestPath = path.join(OUT, '.og-manifest.json');
fs.writeFileSync(manifestPath, JSON.stringify(ogItems, null, 1));
try {
  execFileSync('python3', [path.join(ROOT, 'scripts/make-og.py'), manifestPath, path.join(OUT, 'og')], { stdio: 'inherit' });
  fs.rmSync(manifestPath, { force: true });
} catch (err) {
  console.error('OG image generation skipped:', err.message);
  write('og/placeholder.txt', 'og generation failed');
}

console.log(`built ${outFiles.length} files → ${path.relative(ROOT, OUT)}/ (SITE_URL=${SITE_URL}, BASE=${BASE})`);
console.log('  pages: home 1 · origins ' + origins.length + ' · dates ' + [...new Set([...thisWeekend, ...nextWeekend])].length + ' · places ' + places.length + ' · questions ' + questions.length + ' · categories ' + categories.length + ' · state 3 · mobile 1');
console.log('  og images: ' + ogItems.length);
console.log('  ics: ' + ICS_MADE.made.join(' · ') + ' · friday reminder from ' + ICS_MADE.firstFriday);
