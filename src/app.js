/**
 * Browser entry — hydrates the static pages with the live Open-Meteo forecast,
 * filters, sorting, .ics downloads and the hero verdict.
 */
import {
  escapeHtml,
  kstDateStr,
  kstTimeStr,
  datesForMode,
  addDays,
  dowOf,
  DOW_KO,
  fmtMD,
  fmtMDKo,
  parseDateStr,
  classifyDay,
  verdictFor,
  openStateFor,
  haversineKm,
  buildIcs,
  mapLinks,
  weekLabel,
  findingFor,
} from './lib/core.js';
import { cardHtml, wxBlockHtml } from './lib/card.js';

// Build-time Open-Meteo snapshot rendered into the first HTML (see scripts/fetch-forecast.mjs).
const staticEl = document.getElementById('forecast-data');
let staticForecast = null;
if (staticEl) {
  try {
    staticForecast = JSON.parse(staticEl.textContent);
  } catch {
    staticForecast = null;
  }
}
const staticTimeLabel = staticForecast && staticForecast.fetched_at ? `${kstTimeStr(new Date(staticForecast.fetched_at))} KST` : '';

const snapEl = document.getElementById('snapshot-data');
if (snapEl) {
  const snap = JSON.parse(snapEl.textContent);
  init(snap);
}

function init(snap) {
  const body = document.body;
  const page = body.dataset.page || 'home';
  const base = body.dataset.base || '/';
  const siteUrl = body.dataset.siteUrl || '';
  const models = snap.models;
  const placeById = new Map(snap.places.map((p) => [p.id, p]));
  const origins = snap.origins || [];

  const todayStr = kstDateStr();
  const params = new URLSearchParams(location.search);

  const state = {
    mode: body.dataset.defaultMode || 'weekend',
    date: body.dataset.date || null,
    origin: body.dataset.defaultOrigin || 'seoul',
    theme: body.dataset.defaultTheme || 'all',
    wx: 'all',
    sort: body.dataset.defaultSort || 'ai',
  };
  if (page === 'home' || page === 'origin') {
    if (params.get('mode') === 'today' || params.get('mode') === 'next' || params.get('mode') === 'weekend') state.mode = params.get('mode');
    if (params.get('origin') && origins.some((o) => o.id === params.get('origin'))) state.origin = params.get('origin');
    if (params.get('theme')) state.theme = params.get('theme');
    if (params.get('wx')) state.wx = params.get('wx');
    if (params.get('sort')) state.sort = params.get('sort');
    if (state.theme === 'indoor') { state.wx = 'indoor'; state.theme = 'all'; }
  }

  const weather = { status: 'idle', error: null, byPlace: new Map(), fetchedAt: null, fetchedTimezone: 'Asia/Seoul', isStatic: false, refreshing: false, liveFailed: false };
  // Start from the build-time forecast so the verdict is already on screen; the live fetch overwrites it when it arrives.
  if (staticForecast && staticForecast.byPlace && Object.keys(staticForecast.byPlace).length) {
    weather.byPlace = new Map(Object.entries(staticForecast.byPlace));
    weather.status = 'ready';
    weather.isStatic = true;
    weather.fetchedAt = staticForecast.fetched_at ? new Date(staticForecast.fetched_at) : null;
  }

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  function currentDates() {
    if (state.mode === 'date') return [state.date];
    return datesForMode(state.mode, todayStr);
  }

  function saturdayOf(dates) {
    const first = dates[0];
    if (dowOf(first) === 6) return first;
    if (dowOf(first) === 0) return addDays(first, -1);
    return datesForMode('weekend', first)[0];
  }

  function origin() {
    return origins.find((o) => o.id === state.origin) || origins[0];
  }

  /* ---------------------------------------------------------------- */
  /* Weather fetch                                                     */
  /* ---------------------------------------------------------------- */

  function diffDays(a, b) {
    const pa = parseDateStr(a);
    const pb = parseDateStr(b);
    return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86400000);
  }

  async function loadWeather() {
    weather.error = null;
    weather.liveFailed = false;
    if (weather.byPlace.size === 0) weather.status = 'loading';
    else weather.refreshing = true;
    renderWeatherNotice();
    const datesNeeded = new Set();
    for (const m of ['today', 'weekend', 'next']) for (const d of datesForMode(m, todayStr)) datesNeeded.add(d);
    if (state.mode === 'date' && state.date) datesNeeded.add(state.date);
    const earliest = [...datesNeeded].sort()[0];
    const latest = [...datesNeeded].sort().slice(-1)[0];
    const past = Math.min(92, Math.max(0, diffDays(todayStr, earliest)));
    const forecastDays = Math.min(16, Math.max(1, diffDays(latest, todayStr) + 1));

    const places = snap.places;
    const BATCH = 13;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    try {
      const batches = [];
      for (let i = 0; i < places.length; i += BATCH) batches.push(places.slice(i, i + BATCH));
      const results = await Promise.all(
        batches.map(async (batch) => {
          const url = new URL('https://api.open-meteo.com/v1/forecast');
          url.searchParams.set('latitude', batch.map((p) => p.lat).join(','));
          url.searchParams.set('longitude', batch.map((p) => p.lon).join(','));
          url.searchParams.set('daily', 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max');
          url.searchParams.set('timezone', 'Asia/Seoul');
          url.searchParams.set('forecast_days', String(forecastDays));
          if (past > 0) url.searchParams.set('past_days', String(past));
          const res = await fetch(url, { signal: controller.signal });
          if (!res.ok) throw new Error(`Open-Meteo ${res.status}`);
          const json = await res.json();
          return { batch, json };
        })
      );
      clearTimeout(timer);
      const map = new Map();
      for (const { batch, json } of results) {
        const arr = Array.isArray(json) ? json : [json];
        arr.forEach((entry, i) => {
          const place = batch[i];
          if (!place || !entry?.daily) return;
          const d = entry.daily;
          const dayMap = {};
          (d.time || []).forEach((dateStr, idx) => {
            dayMap[dateStr] = {
              code: d.weather_code?.[idx] ?? null,
              tmin: d.temperature_2m_min?.[idx] ?? null,
              tmax: d.temperature_2m_max?.[idx] ?? null,
              prob: d.precipitation_probability_max?.[idx] ?? null,
              mm: d.precipitation_sum?.[idx] ?? null,
              wind: d.wind_speed_10m_max?.[idx] ?? null,
            };
          });
          map.set(place.id, dayMap);
        });
      }
      weather.byPlace = map;
      weather.status = 'ready';
      weather.isStatic = false;
      weather.refreshing = false;
      weather.fetchedAt = new Date();
    } catch (err) {
      clearTimeout(timer);
      weather.refreshing = false;
      weather.error = err && err.name === 'AbortError' ? 'timeout' : String(err.message || err);
      if (weather.byPlace.size > 0) {
        // Keep showing the build-time forecast instead of an error screen.
        weather.status = 'ready';
        weather.isStatic = true;
        weather.liveFailed = true;
      } else {
        weather.status = 'error';
      }
    }
    renderWeatherNotice();
    renderAll();
  }

  /* ---------------------------------------------------------------- */
  /* Weather view per place                                            */
  /* ---------------------------------------------------------------- */

  function wxViewFor(place, dates, withOrigin = true) {
    const dayMap = weather.byPlace.get(place.id);
    const missing = [];
    const days = dates.map((date) => {
      const row = dayMap?.[date];
      if (!row) {
        missing.push(date);
        return { date, kind: 'missing', level: 'missing', label: '예보 없음', precip: false, tmin: null, tmax: null, prob: null, mm: null, wind: null };
      }
      return classifyDay({ date, ...row });
    });
    const open = openStateFor(place, dates);
    let verdict;
    if (missing.length === dates.length) {
      verdict = { tone: 'closed', stamp: '예보 없음', detail: 'Open-Meteo 예보 범위 밖', dry: false, allClearLike: false, precip: false, cold: false, windy: false, score: -100, days };
    } else {
      verdict = verdictFor(place, days, open);
    }
    const o = origin();
    const distanceKm = haversineKm(o.lat, o.lon, place.lat, place.lon);
    return { days, verdict, open, distanceKm, originShort: o.short, mode: state.mode };
  }

  /* ---------------------------------------------------------------- */
  /* Filters / sort                                                    */
  /* ---------------------------------------------------------------- */

  function allowedByWx(place, view) {
    if (state.wx === 'indoor') return place.theme === 'indoor';
    if (state.wx === 'clear') return view.verdict.dry && view.verdict.allClearLike && !(view.open && view.open.state !== 'open');
    if (state.wx === 'dry') return view.verdict.dry && !(view.open && view.open.state !== 'open');
    return true;
  }

  function boardPlaces() {
    const dates = currentDates();
    let list = snap.places.slice();
    if (state.wx === 'indoor') {
      list = list.filter((p) => p.theme === 'indoor');
    } else {
      list = list.filter((p) => p.theme !== 'indoor');
      if (state.theme !== 'all') list = list.filter((p) => p.theme === state.theme);
    }
    const withView = list.map((p) => ({ p, view: weather.status === 'ready' ? wxViewFor(p, dates) : null }));
    let filtered = withView.filter(({ p, view }) => (view ? allowedByWx(p, view) : true));

    const rank = (p) => (p.theme === 'indoor' ? 100 + (p.indoor_rank || 50) : p.ai_rank || 50);
    filtered.sort((a, b) => {
      if (state.sort === 'weather' && a.view && b.view) {
        return b.view.verdict.score - a.view.verdict.score || rank(a.p) - rank(b.p);
      }
      if (state.sort === 'distance' && a.view && b.view) {
        return a.view.distanceKm - b.view.distanceKm || rank(a.p) - rank(b.p);
      }
      return rank(a.p) - rank(b.p);
    });
    return filtered;
  }

  /* ---------------------------------------------------------------- */
  /* Rendering — board pages                                           */
  /* ---------------------------------------------------------------- */

  function renderAll() {
    if (page === 'home' || page === 'origin' || page === 'date') {
      renderControls();
      renderHero();
      renderBoard();
    } else if (page === 'place') {
      renderPlacePage();
    }
  }

  function modeLabel(mode) {
    const d = datesForMode(mode, todayStr);
    if (mode === 'today') return `${fmtMD(d[0])} ${DOW_KO[dowOf(d[0])]}`;
    const a = parseDateStr(d[0]);
    const b = parseDateStr(d[1]);
    return a.m === b.m ? `${a.m}.${a.d}–${b.d}` : `${a.m}.${a.d}–${b.m}.${b.d}`;
  }

  function rangeLabel() {
    const dates = currentDates();
    if (dates.length === 1) {
      if (state.mode === 'today') return `오늘 · ${fmtMDKo(dates[0])} (${DOW_KO[dowOf(dates[0])]})`;
      return `${fmtMDKo(dates[0])} (${DOW_KO[dowOf(dates[0])]})`;
    }
    const a = parseDateStr(dates[0]);
    const b = parseDateStr(dates[1]);
    const head = state.mode === 'next' ? '다음 주말' : '이번 주말';
    return `${head} · ${a.m}월 ${a.d}일(${DOW_KO[dowOf(dates[0])]})–${b.d}일(${DOW_KO[dowOf(dates[1])]})`;
  }

  function renderControls() {
    $$('[data-mode]').forEach((btn) => {
      if (btn.tagName === 'BUTTON') btn.classList.toggle('on', btn.dataset.mode === state.mode);
    });
    $$('[data-mode-label]').forEach((el) => {
      if (el.dataset.modeLabel) el.textContent = modeLabel(el.dataset.modeLabel);
    });
    const sel = $('#origin-select');
    if (sel) {
      if (sel.options.length !== origins.length) {
        sel.innerHTML = origins.map((o) => `<option value="${escapeHtml(o.id)}">${escapeHtml(o.name)}</option>`).join('');
      }
      sel.value = state.origin;
    }
    $$('[data-theme-btn]').forEach((btn) => btn.classList.toggle('on', btn.dataset.themeBtn === state.theme && state.wx !== 'indoor'));
    $$('[data-wx-btn]').forEach((btn) => btn.classList.toggle('on', btn.dataset.wxBtn === state.wx));
    $$('[data-sort-btn]').forEach((btn) => btn.classList.toggle('on', btn.dataset.sortBtn === state.sort));

    // counts
    const dates = currentDates();
    let clearN = 0, dryN = 0, outdoorN = 0, indoorN = 0;
    if (weather.status === 'ready') {
      for (const p of snap.places) {
        if (p.theme === 'indoor') { indoorN++; continue; }
        outdoorN++;
        const v = wxViewFor(p, dates).verdict;
        const open = openStateFor(p, dates);
        const closed = open && open.state !== 'open';
        if (v.dry && !closed) dryN++;
        if (v.dry && v.allClearLike && !closed) clearN++;
      }
    }
    const setCount = (sel, n) => $$(sel).forEach((el) => (el.textContent = weather.status === 'ready' ? String(n) : '–'));
    setCount('[data-count="clear"]', clearN);
    setCount('[data-count="dry"]', dryN);
    setCount('[data-count="all"]', outdoorN);
    setCount('[data-count="indoor"]', indoorN);
    setCount('[data-count="theme-all"]', outdoorN);
    ['attraction', 'mountain', 'festival'].forEach((t) => {
      setCount(`[data-count="theme-${t}"]`, snap.places.filter((p) => p.theme === t).length);
    });
    setCount('[data-count="theme-indoor"]', indoorN);

    // sync URL
    if (page === 'home' || page === 'origin') {
      const q = new URLSearchParams();
      if (state.mode !== 'weekend') q.set('mode', state.mode);
      if (state.origin !== (body.dataset.defaultOrigin || 'seoul')) q.set('origin', state.origin);
      if (state.theme !== 'all') q.set('theme', state.theme);
      if (state.wx !== 'all') q.set('wx', state.wx);
      if (state.sort !== 'ai') q.set('sort', state.sort);
      const qs = q.toString();
      history.replaceState(null, '', qs ? `?${qs}` : location.pathname);
    }
  }

  function renderHero() {
    const countEl = $('#hero-count');
    if (!countEl) return;
    const dates = currentDates();
    const rangeEl = $('#hero-kicker-text');
    if (rangeEl) rangeEl.textContent = rangeLabel();
    const totalEl = $('#hero-total');
    const outdoor = snap.places.filter((p) => p.theme !== 'indoor');
    if (totalEl) totalEl.textContent = String(outdoor.length);

    const findEl = $('#hero-finding');
    if (weather.status === 'loading' || weather.status === 'idle') {
      if (findEl) findEl.hidden = true;
      countEl.textContent = '…';
      $('#hero-line').innerHTML = '이번 주말 <span class="nw">비·눈</span> 없는 곳은';
      $('#hero-sub').textContent = 'Open-Meteo 예보를 불러와 AI 추천 20곳을 가려내는 중입니다.';
      $('#hero-meta').textContent = 'GenRank.com 2026-52주 · 방법론 v7.2 · 날씨 Open-Meteo';
      return;
    }
    if (weather.status === 'error') {
      if (findEl) findEl.hidden = true;
      countEl.textContent = '–';
      $('#hero-line').textContent = '날씨를 불러오지 못했습니다';
      $('#hero-sub').textContent = 'AI 추천 순위와 장소 정보는 그대로 볼 수 있습니다. 잠시 뒤 [다시 시도]를 눌러 주세요.';
      $('#hero-meta').textContent = 'GenRank.com 2026-52주 · 방법론 v7.2 · Open-Meteo 응답 실패';
      return;
    }

    const views = new Map(outdoor.map((p) => [p.id, wxViewFor(p, dates)]));
    let eligible = 0, dry = 0, clear = 0;
    const closed = [];
    for (const p of outdoor) {
      const v = views.get(p.id);
      const isClosed = v.open && v.open.state !== 'open';
      if (isClosed) { closed.push(p); continue; }
      eligible++;
      if (v.verdict.dry) dry++;
      if (v.verdict.dry && v.verdict.allClearLike) clear++;
    }
    const headword = state.mode === 'today' ? '오늘' : state.mode === 'next' ? '다음 주말' : state.mode === 'date' ? fmtMDKo(dates[0]) : '이번 주말';
    $('#hero-line').innerHTML = closed.length ? `${headword} 갈 수 있고 <span class="nw">비·눈</span> 없는 곳은` : `${headword} <span class="nw">비·눈</span> 없는 곳은`;
    countEl.textContent = String(dry);

    const topPlace = outdoor.slice().sort((a, b) => a.ai_rank - b.ai_rank)[0];
    const tv = views.get(topPlace.id);
    const dryBest = outdoor
      .filter((p) => views.get(p.id).verdict.dry && !(views.get(p.id).open && views.get(p.id).open.state !== 'open'))
      .sort((a, b) => a.ai_rank - b.ai_rank)[0];

    const part = (v) => escapeHtml(v.verdict.detail);
    let sub;
    if (dry === 0) {
      sub = `AI 추천 1위 <b>${escapeHtml(topPlace.name)}</b>은 ${part(tv)}. ${headword} 문 여는 ${eligible}곳 모두 비·눈 예보가 있습니다 — 아래 <b>실내 대안</b>을 보세요.`;
    } else if (dry === eligible) {
      sub = `${headword} 문 여는 ${eligible}곳 모두 비·눈 예보가 없습니다. AI 추천 1위 <b>${escapeHtml(topPlace.name)}</b>은 ${part(tv)}.`;
    } else {
      const best = dryBest ? `이 중 가장 앞선 곳은 <b>${dryBest.ai_rank}위 ${escapeHtml(dryBest.name)}</b>(${part(views.get(dryBest.id))})입니다.` : '';
      sub = `AI 추천 1위 <b>${escapeHtml(topPlace.name)}</b>은 ${part(tv)}. ${best}`;
    }
    $('#hero-sub').innerHTML = sub;

    const closedNote = closed.length ? ` · 문 닫은 곳 ${closed.length}곳(${closed.map((p) => escapeHtml(p.name)).join(', ')})` : '';
    const t = weather.fetchedAt ? kstTimeStr(weather.fetchedAt) : '';
    const wxNote = weather.isStatic
      ? `날씨 Open-Meteo 빌드 시점 예보(${t} KST 기준 · 브라우저에서 실시간 갱신)`
      : `날씨 Open-Meteo (${t} KST 불러옴)`;
    $('#hero-meta').textContent = `${headword} 기준 문 여는 곳 ${eligible}곳${closedNote} · ${wxNote} · AI 추천 출처 GenRank.com (${weekLabel(snap.meta.week_start)} · 방법론 v${snap.meta.methodology_version})`;

    if (findEl) {
      const head = state.mode === 'today' ? '오늘' : state.mode === 'next' ? '다음 주말' : state.mode === 'date' ? fmtMDKo(dates[0]) : '이번 주말';
      findEl.innerHTML = `<b class="finding-lab">데이터에서 찾은 발견</b> ${findingFor(outdoor, views, models.length, head)}<span class="finding-src">근거: GenRank.com ${weekLabel(snap.meta.week_start)} AI ${models.length}곳 추천 순위 × Open-Meteo ${dates.map((d) => fmtMD(d)).join('–')} 예보</span>`;
      findEl.hidden = false;
    }
  }


  function renderBoard() {
    const board = $('#board');
    if (!board) return;
    const dates = currentDates();
    const list = boardPlaces();
    const countEl = $('#board-count');
    const isReady = weather.status === 'ready';
    if (countEl) {
      const total = state.wx === 'indoor' ? snap.places.filter((p) => p.theme === 'indoor').length : snap.places.filter((p) => p.theme !== 'indoor').length;
      const sortName = state.sort === 'weather' ? '날씨 좋은 순' : state.sort === 'distance' ? '가까운 순' : 'AI 추천순';
      countEl.innerHTML = isReady
        ? `<b>${list.length}</b>곳 표시 중 · 전체 ${total}곳 · ${sortName}`
        : `전체 ${total}곳 · 예보 불러오는 중`;
    }
    if (list.length === 0 && isReady) {
      board.innerHTML = emptyHtml();
      bindEmpty();
      return;
    }
    board.innerHTML = list
      .map(({ p, view }) => cardHtml(p, { base, models, wx: view ? { ...view, mode: state.mode } : null }))
      .join('');
  }

  function emptyHtml() {
    const dates = currentDates();
    const dryAlts = snap.places
      .filter((p) => p.theme !== 'indoor')
      .map((p) => ({ p, v: wxViewFor(p, dates) }))
      .filter(({ p, v }) => v.verdict.dry && !(v.open && v.open.state !== 'open'))
      .sort((a, b) => a.p.ai_rank - b.p.ai_rank)
      .slice(0, 4);
    const altLinks = dryAlts.map(({ p }) => `<a class="chip" href="${base}p/${encodeURIComponent(p.id)}/">${escapeHtml(p.name)}</a>`).join('');
    return `
    <div class="empty" id="empty-state">
      <h3>이 조건에 맞는 곳이 없어요</h3>
      <p>${state.wx === 'clear' ? '주말 내내 맑은 곳만 고르면 후보가 없습니다.' : '선택한 조건을 모두 만족하는 곳이 없습니다.'} ${dryAlts.length ? '대신 이번 주말 비·눈이 없는 곳은 이렇습니다.' : ''}</p>
      <div class="chips">${altLinks}</div>
      <div class="empty-actions">
        <button type="button" class="btn-ics" data-empty-reset="1">필터 초기화</button>
        <button type="button" class="btn-ics" data-empty-indoor="1">⌂ 실내 대안 보기</button>
      </div>
    </div>`;
  }

  function bindEmpty() {
    const reset = $('#empty-state [data-empty-reset]');
    if (reset) reset.addEventListener('click', () => { state.wx = 'all'; state.theme = 'all'; renderAll(); });
    const indoor = $('#empty-state [data-empty-indoor]');
    if (indoor) indoor.addEventListener('click', () => { state.wx = 'indoor'; renderAll(); window.scrollTo({ top: document.querySelector('.controls')?.offsetTop || 0 }); });
  }

  function renderWeatherNotice() {
    const box = $('#wx-notice');
    if (!box) return;
    if (weather.liveFailed) {
      box.innerHTML = `<div class="notice err"><span>실시간 예보를 불러오지 못했어요 (${weather.error === 'timeout' ? '9초 초과' : '응답 오류'}). ${escapeHtml(staticTimeLabel)} 기준 빌드 시점 예보로 보여드립니다.</span><button type="button" class="btn-ics" id="wx-retry">다시 시도</button></div>`;
      const btn = $('#wx-retry');
      if (btn) btn.addEventListener('click', loadWeather);
    } else if (weather.status === 'error') {
      box.innerHTML = `<div class="notice err"><span>날씨 예보를 불러오지 못했어요 (${weather.error === 'timeout' ? '9초 초과' : '응답 오류'}). GenRank AI 추천 순위만 보여드립니다.</span><button type="button" class="btn-ics" id="wx-retry">다시 시도</button></div>`;
      const btn = $('#wx-retry');
      if (btn) btn.addEventListener('click', loadWeather);
    } else if (weather.status === 'loading') {
      box.innerHTML = `<div class="notice"><span>Open-Meteo에서 이번 주말 예보를 불러오는 중입니다…</span></div>`;
    } else if (weather.refreshing) {
      box.innerHTML = `<div class="notice"><span>Open-Meteo 실시간 예보로 갱신 중… 지금은 빌드 시점(${escapeHtml(staticTimeLabel)}) 예보를 보여드리고 있습니다.</span></div>`;
    } else {
      box.innerHTML = '';
    }
  }

  /* ---------------------------------------------------------------- */
  /* Place page weather panel                                          */
  /* ---------------------------------------------------------------- */

  function renderPlacePage() {
    const host = $('#place-wx');
    if (!host) return;
    const place = placeById.get(body.dataset.place);
    if (!place) return;
    if (weather.status !== 'ready') {
      host.innerHTML =
        weather.status === 'error'
          ? `<div class="notice err"><span>날씨 예보를 불러오지 못했어요.</span><button type="button" class="btn-ics" id="wx-retry">다시 시도</button></div>`
          : `<div class="wx-loading"><span>예보 불러오는 중…</span></div>`;
      const btn = $('#wx-retry');
      if (btn) btn.addEventListener('click', loadWeather);
      return;
    }
    const blocks = [
      { label: '오늘', dates: datesForMode('today', todayStr) },
      { label: '이번 주말', dates: datesForMode('weekend', todayStr) },
      { label: '다음 주말', dates: datesForMode('next', todayStr) },
    ];
    host.innerHTML = blocks
      .map((b) => {
        const v = wxViewFor(place, b.dates);
        const openNote = v.open
          ? v.open.state === 'open'
            ? `<span class="chip">축제 기간 중</span>`
            : `<span class="chip">${escapeHtml(fmtMD(v.open.start))} 개막 · 이 날은 축제 전</span>`
          : '';
        return `
        <div class="wx-panel-row">
          <h4>${b.label} <small>${b.dates.map((d) => `${fmtMD(d)} ${DOW_KO[dowOf(d)]}`).join(' · ')}</small></h4>
          ${wxBlockHtml(place, { ...v, mode: 'block', hideDist: true })}
          ${openNote}
        </div>`;
      })
      .join('');
  }

  /* ---------------------------------------------------------------- */
  /* Events                                                            */
  /* ---------------------------------------------------------------- */

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest ? ev.target.closest('[data-mode],[data-wx-btn],[data-theme-btn],[data-sort-btn],[data-ics]') : null;
    if (!t) return;
    if (t.dataset.mode && t.tagName === 'BUTTON') { state.mode = t.dataset.mode; renderAll(); return; }
    if (t.dataset.wxBtn) {
      state.wx = t.dataset.wxBtn;
      if (state.wx !== 'indoor' && state.theme === 'indoor') state.theme = 'all';
      renderAll();
      return;
    }
    if (t.dataset.themeBtn) {
      state.theme = t.dataset.themeBtn;
      if (state.wx === 'indoor') state.wx = 'all';
      renderAll();
      return;
    }
    if (t.dataset.sortBtn) { state.sort = t.dataset.sortBtn; renderAll(); return; }
    if (t.dataset.ics) downloadIcs(t.dataset.ics, t);
  });

  document.addEventListener('change', (ev) => {
    if (ev.target && ev.target.id === 'origin-select') {
      state.origin = ev.target.value;
      renderAll();
    }
  });

  function downloadIcs(placeId, btn) {
    const place = placeById.get(placeId);
    if (!place) return;
    const dates = currentDates();
    const sat = state.mode === 'date' ? saturdayOf(dates) : saturdayOf(dates);
    const ics = buildIcs({ place, weekendSat: sat, originName: origin().name, siteUrl });
    const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${place.id.replace(/\s+/g, '-')}-${sat}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    if (btn) {
      const prev = btn.textContent;
      btn.textContent = '저장됨 · 금요일 알림 포함';
      setTimeout(() => (btn.textContent = prev), 2200);
    }
  }

  /* ---------------------------------------------------------------- */
  /* Start                                                             */
  /* ---------------------------------------------------------------- */

  if (page === 'home' || page === 'origin' || page === 'date' || page === 'place') {
    renderAll();
    loadWeather();
  }
}
