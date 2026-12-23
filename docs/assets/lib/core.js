/**
 * Shared helpers for the static build (Node) and the browser app.
 * No DOM, no Node-specific APIs — plain ES module.
 */

export const GR_WEB = 'https://www.genrank.com/ko-kr';
export const genrankEntityUrl = (slug) => `${GR_WEB}/e/${encodeURIComponent(slug)}`;
export const genrankCategoryUrl = (key) => `${GR_WEB}/c/${encodeURIComponent(key)}`;
export const genrankQuestionUrl = (slug) => `${GR_WEB}/q/${encodeURIComponent(slug)}`;

export function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
}

/* ------------------------------------------------------------------ */
/* Dates — everything is calculated in Korea Standard Time (Asia/Seoul) */
/* ------------------------------------------------------------------ */

export const DOW_KO = ['일', '월', '화', '수', '목', '금', '토'];

export function kstDateStr(now = new Date()) {
  // en-CA formats as YYYY-MM-DD
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

export function kstTimeStr(now = new Date()) {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
}

export function parseDateStr(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return { y, m, d };
}

export function addDays(dateStr, n) {
  const { y, m, d } = parseDateStr(dateStr);
  return new Date(Date.UTC(y, m - 1, d) + n * 86400000).toISOString().slice(0, 10);
}

/** 0 = Sunday … 6 = Saturday */
export function dowOf(dateStr) {
  const { y, m, d } = parseDateStr(dateStr);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

export function fmtMD(dateStr) {
  const { m, d } = parseDateStr(dateStr);
  return `${m}.${d}`;
}

export function fmtMDKo(dateStr) {
  const { m, d } = parseDateStr(dateStr);
  return `${m}월 ${d}일`;
}

export function fmtLongKo(dateStr) {
  const { y, m, d } = parseDateStr(dateStr);
  return `${y}년 ${m}월 ${d}일 (${DOW_KO[dowOf(dateStr)]})`;
}

export function shortDateKo(dateStr) {
  const { m, d } = parseDateStr(dateStr);
  return `${m}/${d}`;
}

/** GenRank week label: weeks start on Sunday; the week containing Jan 1 is week 1. */
export function weekNo(dateStr) {
  const { y } = parseDateStr(dateStr);
  const jan1 = Date.UTC(y, 0, 1);
  const week1Start = jan1 - new Date(jan1).getUTCDay() * 86400000;
  const t = Date.UTC(...Object.values(parseDateStr(dateStr)).map((v, i) => (i === 1 ? v - 1 : v)));
  return Math.floor((t - week1Start) / (7 * 86400000)) + 1;
}

export function weekLabel(dateStr) {
  const { y } = parseDateStr(dateStr);
  return `${y}-${String(weekNo(dateStr)).padStart(2, '0')}주`;
}

/**
 * Dates for a view mode.
 *  - 'today'  : today (KST)
 *  - 'weekend': the upcoming Saturday & Sunday (today itself when today is Saturday)
 *  - 'next'   : the weekend after that
 */
export function datesForMode(mode, todayStr) {
  if (mode === 'date') return [todayStr];
  if (mode === 'today') return [todayStr];
  const dow = dowOf(todayStr);
  let sat;
  if (dow === 6) sat = todayStr;
  else sat = addDays(todayStr, (6 - dow + 7) % 7);
  if (mode === 'next') sat = addDays(sat, 7);
  return [sat, addDays(sat, 1)];
}

/* ------------------------------------------------------------------ */
/* Weather (WMO weather codes from Open-Meteo)                         */
/* ------------------------------------------------------------------ */

export const WMO = {
  0: { label: '맑음', kind: 'clear' },
  1: { label: '대체로 맑음', kind: 'clear' },
  2: { label: '구름 조금', kind: 'partly' },
  3: { label: '흐림', kind: 'cloudy' },
  45: { label: '안개', kind: 'fog' },
  48: { label: '짙은 안개', kind: 'fog' },
  51: { label: '약한 이슬비', kind: 'rain' },
  53: { label: '이슬비', kind: 'rain' },
  55: { label: '진한 이슬비', kind: 'rain' },
  56: { label: '어는 이슬비', kind: 'rain' },
  57: { label: '어는 이슬비', kind: 'rain' },
  61: { label: '약한 비', kind: 'rain' },
  63: { label: '비', kind: 'rain' },
  65: { label: '강한 비', kind: 'rain' },
  66: { label: '어는 비', kind: 'rain' },
  67: { label: '강한 어는 비', kind: 'rain' },
  71: { label: '약한 눈', kind: 'snow' },
  73: { label: '눈', kind: 'snow' },
  75: { label: '강한 눈', kind: 'snow' },
  77: { label: '눈 알갱이', kind: 'snow' },
  80: { label: '약한 소나기', kind: 'rain' },
  81: { label: '소나기', kind: 'rain' },
  82: { label: '강한 소나기', kind: 'rain' },
  85: { label: '약한 눈 소나기', kind: 'snow' },
  86: { label: '강한 눈 소나기', kind: 'snow' },
  95: { label: '뇌우', kind: 'rain' },
  96: { label: '뇌우·우박', kind: 'rain' },
  99: { label: '강한 뇌우·우박', kind: 'rain' },
};

/** Turn one Open-Meteo daily row into a single classified day. */
export function classifyDay({ date, code, tmin, tmax, prob, mm, wind }) {
  const base = WMO[code] || { label: '예보 없음', kind: 'cloudy' };
  const kind = base.kind;
  let precip = kind === 'rain' || kind === 'snow';
  // A high rain chance with measurable precipitation also counts as precipitation.
  if (!precip && (prob ?? 0) >= 60 && (mm ?? 0) >= 0.5) precip = true;
  const level =
    kind === 'snow' ? 'snow' : kind === 'rain' ? 'rain' : kind === 'fog' || kind === 'cloudy' ? 'cloud' : kind === 'partly' ? 'partly' : 'clear';
  return {
    date,
    code,
    kind: precip && kind !== 'snow' && kind !== 'rain' ? 'rain' : kind,
    level,
    label: base.label,
    precip,
    tmin: tmin == null ? null : Math.round(tmin),
    tmax: tmax == null ? null : Math.round(tmax),
    prob: prob == null ? null : Math.round(prob),
    mm: mm == null ? null : Math.round(mm * 10) / 10,
    wind: wind == null ? null : Math.round(wind),
    cold: tmax != null && tmax <= -10,
    windy: wind != null && wind >= 40,
  };
}

/** Is this venue open on the given dates? (only festivals carry a schedule) */
export function openStateFor(place, dates) {
  const s = place.schedule;
  if (!s) return null;
  const flags = dates.map((d) => (d < s.start ? 'before' : d > s.end ? 'after' : 'during'));
  let state;
  if (flags.includes('during')) state = 'open';
  else if (flags.every((f) => f === 'before')) state = 'upcoming';
  else if (flags.every((f) => f === 'after')) state = 'ended';
  else state = flags[0] === 'before' ? 'upcoming' : 'ended';
  const preEvent = s.pre_event && dates.includes(s.pre_event.date) ? s.pre_event : null;
  return { state, preEvent, start: s.start, end: s.end };
}

function dayWord(d) {
  if (d.precip) return d.kind === 'snow' ? '눈' : '비';
  if (d.kind === 'clear' || d.kind === 'partly') return '맑음';
  return d.label;
}

/**
 * Verdict shown on a card.
 *  tone: clear | partly | cloud | precip | indoor | closed
 */
export function verdictFor(place, days, openInfo) {
  const indoor = place.theme === 'indoor';
  const closed = openInfo && openInfo.state !== 'open';
  const dry = days.every((d) => !d.precip);
  const allClearLike = days.every((d) => d.level === 'clear' || d.level === 'partly');
  const anySnow = days.some((d) => d.precip && d.kind === 'snow');
  const anyRain = days.some((d) => d.precip && d.kind !== 'snow');
  const precipDays = days.filter((d) => d.precip);
  const coldMin = Math.min(...days.map((d) => d.tmin ?? 99));
  const cold = days.some((d) => d.cold);
  const windy = days.some((d) => d.windy);

  const dayPart = days.length === 2
    ? days.map((d, i) => `${i === 0 ? '토' : '일'} ${dayWord(d)}`).join(' · ')
    : `${dayWord(days[0])}`;

  const extras = [];
  if (cold) extras.push(`한파 ${coldMin}°C`);
  if (windy) extras.push(`강풍 ${Math.max(...days.map((d) => d.wind ?? 0))}km/h`);
  const detail = [dayPart, ...extras].join(' · ');

  let tone, stamp;
  if (indoor) {
    tone = 'indoor';
    stamp = '실내 대안';
  } else if (closed) {
    tone = 'closed';
    stamp = openInfo.state === 'upcoming' ? '미개장' : '종료';
  } else if (!dry) {
    tone = 'precip';
    if (precipDays.length === days.length) {
      stamp = anySnow && anyRain ? '비·눈' : anySnow ? (precipDays.every((d) => d.kind === 'snow') ? '눈' : '우산 필수') : '우산 필수';
    } else {
      const idx = days.findIndex((d) => d.precip);
      const d = days[idx];
      const tag = days.length === 2 ? (idx === 0 ? '토' : '일') + ' ' : '';
      stamp = tag + (d.kind === 'snow' ? '눈' : '비');
    }
  } else if (cold || windy) {
    // Dry, open, but too cold / too windy to be outdoors comfortably → hold (보류)
    tone = 'hold';
    stamp = cold ? '한파 · 보류' : '강풍 · 보류';
  } else if (allClearLike) {
    tone = 'clear';
    stamp = '강추 · 맑음';
  } else {
    tone = 'cloud';
    stamp = '흐림 · 무난';
  }

  // weather quality score used for "날씨 좋은 순" sorting (higher is better)
  let score = dry ? 100 : 0;
  for (const d of days) {
    if (d.precip) score -= 35;
    else if (d.level === 'cloud' || d.level === 'fog') score -= 12;
    if (d.cold) score -= 8;
    if (d.windy) score -= 6;
  }

  return { tone, stamp, detail, dry, allClearLike, precip: !dry, cold, windy, score, days };
}

/* ------------------------------------------------------------------ */
/* Round 8 — 주말 실행 판정: 날씨 × 운영 상태 × 야외 적합성 (3단계)        */
/* ------------------------------------------------------------------ */

/** Can this single day be spent comfortably outdoors? (no rain/snow, not bitter cold, not a gale) */
export function dayUsable(d) {
  return !d.precip && !d.cold && !d.windy;
}

/**
 * 주말 실행 판정 — the single badge/filter shown on every card.
 *   go   : 문을 열고 모든 날(토·일) 야외 활동이 가능 (비·눈 없음 · 한파 아님 · 강풍 아님) → '갈 수 있음'
 *   hold : 문은 열지만 토·일 중 하루만 가능 (그 날 밖에 비·눈/한파/강풍)                  → '보류 · 토요일만'
 *   no   : 문 닫음(미개장·종료) 또는 어느 날도 못 나감 (비·눈 · 한파 · 강풍)               → '불가 · 비·눈'
 * 기준: 비·눈 = WMO 날씨코드 강수(또는 강수확률 60% 이상 & 0.5mm 이상), 한파 = 낮 최고기온 -10°C 이하,
 *      강풍 = 최대 풍속 40km/h 이상. (classifyDay 기준값)
 */
export function statusFor(place, days, openInfo) {
  if (place.theme === 'indoor') return { key: 'indoor', label: '실내 대안', detail: '' };
  const closed = openInfo && openInfo.state !== 'open';
  if (closed) {
    const detail = openInfo.state === 'upcoming' ? `${fmtMD(openInfo.start)} 개막` : `${fmtMD(openInfo.end)} 종료`;
    return { key: 'no', label: '불가 · 미개장', detail };
  }
  const n = days.length;
  const usable = days.map((d) => dayUsable(d));
  const dayTag = (i) => (n === 2 ? (i === 0 ? '토' : '일') : '');
  const badWord = (d) => (d.precip ? (d.kind === 'snow' ? '눈' : '비') : d.cold ? '한파' : d.windy ? '강풍' : '예보 없음');
  const goodIdx = usable.map((ok, i) => (ok ? i : -1)).filter((i) => i >= 0);
  const badIdx = usable.map((ok, i) => (!ok ? i : -1)).filter((i) => i >= 0);
  const badTxt = badIdx.map((i) => `${dayTag(i)}${dayTag(i) ? ' ' : ''}${badWord(days[i])}`).join(' · ');

  if (goodIdx.length === n) {
    return { key: 'go', label: '갈 수 있음', detail: n === 2 ? '토·일 모두 야외 적합' : '야외 적합' };
  }
  if (goodIdx.length > 0) {
    // some day is usable → hold, e.g. '보류 · 토요일만' + '일 눈'
    const names = goodIdx.map((i) => (n === 2 ? (i === 0 ? '토요일' : '일요일') : '')).join('·');
    return { key: 'hold', label: `보류 · ${names}만`, detail: badTxt };
  }
  // no day usable
  const hasPrecip = days.some((d) => d.precip);
  const hasCold = days.some((d) => d.cold);
  const hasWind = days.some((d) => d.windy);
  const missing = days.every((d) => d.level === 'missing');
  const precipWord = days.some((d) => d.precip && d.kind === 'snow')
    ? days.every((d) => d.precip && d.kind === 'snow')
      ? '눈'
      : '비·눈'
    : '비';
  const bits = [hasPrecip ? precipWord : null, hasCold ? '한파' : null, hasWind ? '강풍' : null].filter(Boolean);
  const label = `불가 · ${bits.length ? bits.join(' · ') : missing ? '예보 없음' : '기준 미달'}`;
  return { key: 'no', label, detail: badTxt };
}

/** Counts of the three verdicts for a set of outdoor places ({ go, hold, no }). */
export function statusCounts(outdoorPlaces, views) {
  const c = { go: 0, hold: 0, no: 0 };
  for (const p of outdoorPlaces) {
    const v = views.get(p.id);
    if (!v) continue;
    const s = statusFor(p, v.days, v.open);
    if (c[s.key] != null) c[s.key]++;
  }
  return c;
}

/** Great-circle distance in km */
export function haversineKm(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const toRad = (x) => (x * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  const km = R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return km < 10 ? Math.round(km * 10) / 10 : Math.round(km);
}

/* ------------------------------------------------------------------ */
/* Map links                                                           */
/* ------------------------------------------------------------------ */

export function mapLinks(place) {
  const q = encodeURIComponent(place.map_query || `${place.name} ${place.region}`);
  return {
    naver: `https://map.naver.com/p/search/${q}`,
    kakao: `https://map.kakao.com/?q=${q}`,
    google: `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lon}`,
    directions: `https://www.google.com/maps/dir/?api=1&destination=${place.lat},${place.lon}`,
  };
}

/* ------------------------------------------------------------------ */
/* .ics calendar file                                                  */
/* ------------------------------------------------------------------ */

function icsDateUtc(dateStr, hourKst, minute = 0) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d, hourKst - 9, minute, 0));
  return dt.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

function icsEscape(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/,/g, '\\,').replace(/;/g, '\\;');
}

const icsDtstamp = () => new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');

/** 2 VEVENTs for one place: Friday 18:00 "check tomorrow's forecast" reminder + Saturday 09:00 departure. */
function placeEventLines({ place, weekendSat, originName, siteUrl, dtstamp }) {
  const sat = weekendSat;
  const fri = addDays(sat, -1);
  const uidBase = `${place.entity_id || `p-${encodeURIComponent(place.slug)}-${place.id}`}-${sat}`.replace(/[^A-Za-z0-9-]/g, '_');
  const maps = mapLinks(place);
  const pageUrl = `${siteUrl}${siteUrl.endsWith('/') ? '' : '/'}p/${encodeURIComponent(place.id)}/`;
  const desc1 = [
    `내일(${fmtMDKo(sat)} ${DOW_KO[dowOf(sat)]}요일) ${place.name} 날씨를 다시 확인하세요.`,
    `AI 추천: GenRank.com ${place.models_count}/6곳 · 출처: GenRank.com`,
    `장소 페이지: ${pageUrl}`,
    `지도: ${maps.naver}`,
  ].join('\n');
  const desc2 = [
    `${originName} 출발 — ${place.name} (${place.region})`,
    `AI 6곳 중 ${place.models_count}곳이 추천한 곳입니다. (출처: GenRank.com, AI 추천 순위 · 품질/판매 순위 아님)`,
    `지도: ${maps.naver}`,
    `날씨: Open-Meteo 예보`,
  ].join('\n');
  return [
    'BEGIN:VEVENT',
    `UID:check-${uidBase}@ai-weather-check`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${icsDateUtc(fri, 18, 0)}`,
    `DTEND:${icsDateUtc(fri, 18, 15)}`,
    `SUMMARY:${icsEscape(`내일 날씨 다시 보기 — ${place.name}`)}`,
    `DESCRIPTION:${icsEscape(desc1)}`,
    `URL:${pageUrl}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape(`${place.name} 내일 날씨 확인`)}`,
    'END:VALARM',
    'END:VEVENT',
    'BEGIN:VEVENT',
    `UID:go-${uidBase}@ai-weather-check`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${icsDateUtc(sat, 9, 0)}`,
    `DTEND:${icsDateUtc(sat, 20, 0)}`,
    `SUMMARY:${icsEscape(`주말 나들이 — ${place.name}`)}`,
    `LOCATION:${icsEscape(`${place.name}, ${place.region}`)}`,
    `GEO:${place.lat};${place.lon}`,
    `DESCRIPTION:${icsEscape(desc2)}`,
    `URL:${pageUrl}`,
    'END:VEVENT',
  ];
}

/**
 * Single-place 2-event calendar: Friday evening "check tomorrow's forecast" reminder
 * and Saturday's departure. Dates follow the selected weekend (or the next Saturday for "오늘").
 */
export function buildIcs({ place, weekendSat, originName, siteUrl }) {
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HW Dev//AI 만장일치의 배신//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    ...placeEventLines({ place, weekendSat, originName, siteUrl, dtstamp: icsDtstamp() }),
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/**
 * Hero CTA — one .ics with every passable place for the weekend (each gets the Friday 18:00
 * reminder + Saturday 09:00 departure events).
 */
export function buildMultiIcs({ places, weekendSat, originName, siteUrl }) {
  const dtstamp = icsDtstamp();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HW Dev//AI 만장일치의 배신//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape(`이번 주말 갈 곳 ${places.length}곳 — AI 만장일치의 배신`)}`,
  ];
  for (const place of places) lines.push(...placeEventLines({ place, weekendSat, originName, siteUrl, dtstamp }));
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

/** Weekly Friday 18:00 KST reminder to come back and check the weekend forecast again. */
export function buildFridayReminderIcs({ firstFriday, siteUrl, count = 8 }) {
  const dtstamp = icsDtstamp();
  const desc = [
    '금요일 퇴근길 18:00 — 이번 주말(토·일) AI 6곳 추천 후보 20곳의 날씨가 새 예보로 바뀌었는지 다시 확인하세요.',
    'GenRank.com 한국어 지수는 매주 일요일 00:00 KST에 새 측정 주로 갱신됩니다.',
    `사이트: ${siteUrl}`,
  ].join('\n');
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HW Dev//AI 만장일치의 배신//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsEscape('금요일 18:00 주말 다시 보기 — AI 만장일치의 배신')}`,
    'BEGIN:VEVENT',
    'UID:weekly-friday-reminder@ai-weather-check',
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${icsDateUtc(firstFriday, 18, 0)}`,
    `DTEND:${icsDateUtc(firstFriday, 18, 15)}`,
    `RRULE:FREQ=WEEKLY;COUNT=${count}`,
    `SUMMARY:${icsEscape('이번 주말 다시 보기 — AI 만장일치의 배신')}`,
    `DESCRIPTION:${icsEscape(desc)}`,
    `URL:${siteUrl}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT15M',
    'ACTION:DISPLAY',
    `DESCRIPTION:${icsEscape('이번 주말 AI 추천 1위 날씨 확인')}`,
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
  ];
  return lines.join('\r\n') + '\r\n';
}

/* ------------------------------------------------------------------ */
/* Small display helpers                                               */
/* ------------------------------------------------------------------ */

export function consensusDots(count, total = 6) {
  let out = '';
  for (let i = 0; i < total; i++) out += `<i class="dot${i < count ? ' on' : ''}"></i>`;
  return `<span class="dots" aria-hidden="true">${out}</span>`;
}

export function modelBadge(model) {
  return model ? model.short : '';
}

export function fmtScore(score) {
  return Number(score).toFixed(2);
}

/* ------------------------------------------------------------------ */
/* Consensus expansion (H5) — every question's top_entities          */
/* ------------------------------------------------------------------ */

/**
 * Pool all 16 questions' top_entities (15 per question) and find consensus sets
 * beyond the 20 board candidates. Pure data — no weather here.
 */
export function entityConsensus(snap) {
  const modelsTotal = snap.models.length;
  const map = new Map();
  let rows = 0;
  for (const q of snap.questions || []) {
    for (const e of q.top_entities || []) {
      rows++;
      let o = map.get(e.slug);
      if (!o) {
        o = { slug: e.slug, name: e.name, questions: [], maxModels: 0 };
        map.set(e.slug, o);
      }
      const ok = q.models_ok || modelsTotal;
      o.questions.push({ slug: q.slug, text: q.text, models_count: e.models_count ?? 0, models_ok: ok });
      o.maxModels = Math.max(o.maxModels, e.models_count ?? 0);
    }
  }
  const entities = [...map.values()];
  for (const e of entities) {
    e.unanimousQs = e.questions.filter((qq) => qq.models_count >= qq.models_ok);
    e.best = e.questions.slice().sort((a, b) => b.models_count - a.models_count)[0] || null;
  }
  const unanimous = entities.filter((e) => e.unanimousQs.length > 0);
  const broad = entities.filter((e) => e.questions.length >= 4).sort((a, b) => b.questions.length - a.questions.length || a.name.localeCompare(b.name, 'ko'));
  const perQuestion = (snap.questions || []).map((q) => ({
    slug: q.slug,
    text: q.text,
    count: (q.top_entities || []).filter((e) => (e.models_count ?? 0) >= (q.models_ok || modelsTotal)).length,
  }));
  return { modelsTotal, questionCount: (snap.questions || []).length, rows, distinct: entities.length, unanimous, broad, perQuestion };
}

/**
 * Unanimous entities joined with the board places that have verified coordinates + weather views.
 * Entities outside the 26 board places are listed but never given a weather verdict.
 */
export function unanimousSummary(snap, views) {
  const ex = entityConsensus(snap);
  const placeBySlug = new Map((snap.places || []).map((p) => [p.slug, p]));
  const unanimousRows = ex.unanimous.map((e) => {
    const place = placeBySlug.get(e.slug) || null;
    const v = place ? views.get(place.id) : null;
    let status = null;
    if (place && v) {
      const st = statusFor(place, v.days, v.open);
      const closed = !!(v.open && v.open.state !== 'open');
      const pass = st.key === 'go';
      status = { placeId: place.id, ai_rank: place.ai_rank ?? null, pass, closed, verdict: v.verdict, open: v.open, key: st.key, label: st.label };
    }
    return { ...e, place, status };
  });
  const checked = unanimousRows.filter((r) => r.status);
  const pass = checked.filter((r) => r.status.pass);
  return { ...ex, unanimousRows, checked: checked.length, pass: pass.length, rate: checked.length ? Math.round((pass.length / checked.length) * 1000) / 10 : null };
}

/** Board candidates grouped by how many of the AI services recommended them (6/6, 5/6, …). */
export function gradeBreakdown(outdoor, views) {
  const grades = new Map();
  for (const p of outdoor) {
    const g = p.models_count;
    if (!grades.has(g)) grades.set(g, { grade: g, total: 0, pass: 0, passNames: [], names: [] });
    const row = grades.get(g);
    row.total++;
    const v = views.get(p.id);
    const closed = !!(v && v.open && v.open.state !== 'open');
    if (v && statusFor(p, v.days, v.open).key === 'go') {
      row.pass++;
      row.passNames.push(p.name);
    }
    row.names.push(p.name);
  }
  return [...grades.values()]
    .sort((a, b) => b.grade - a.grade)
    .map((r) => ({ ...r, rate: r.total ? Math.round((r.pass / r.total) * 1000) / 10 : 0 }));
}

/**
 * "데이터에서 찾은 발견" — computed from GenRank.com rankings × the weather view.
 * Returned as plain sentences (HTML-escaped), used in the hero (static + live).
 *
 * @param {Array} outdoor  outdoor places (theme !== 'indoor') with ai_rank
 * @param {Map}   views    place.id → weather view ({ verdict, open, ... })
 * @param {number} modelsTotal  number of AI services (6)
 * @param {string} headword  '이번 주말' | '다음 주말' | '오늘' | 'M월 D일'
 * @param {object} extra   optional { expansion: unanimousSummary(), grades: gradeBreakdown() }
 */
export function findingFor(outdoor, views, modelsTotal, headword = '이번 주말', extra = null) {
  const sorted = outdoor.slice().sort((a, b) => a.ai_rank - b.ai_rank);
  const isClosed = (p) => {
    const v = views.get(p.id);
    return !!(v && v.open && v.open.state !== 'open');
  };
  const passable = (p) => {
    const v = views.get(p.id);
    return !!(v && statusFor(p, v.days, v.open).key === 'go');
  };
  const detail = (p) => (views.get(p.id) ? views.get(p.id).verdict.detail : '');
  const TOP = Math.min(5, sorted.length);
  const top = sorted.slice(0, TOP);
  const topOk = top.filter(passable);
  const unanimous = sorted.filter((p) => p.models_count === modelsTotal);
  const uniOk = unanimous.filter(passable);
  const best = sorted.find(passable);
  const closed = sorted.filter(isClosed);
  const sentences = [];

  if (unanimous.length) {
    const names = uniOk.length <= 2 && uniOk.length > 0 ? `(${uniOk.map((p) => `${p.ai_rank}위 ${escapeHtml(p.name)}`).join(' · ')})` : '';
    const tail = uniOk.length === 0 ? '한 곳도 없습니다' : `${uniOk.length}곳${names}${uniOk.length <= 1 ? '뿐' : ''}입니다`;
    sentences.push(`AI ${modelsTotal}곳이 모두 추천한 ${unanimous.length}곳 중 ${headword} 갈 수 있는 곳은 ${tail}.`);
  }
  if (topOk.length === 0) {
    const allPrecip = top.every((p) => {
      const v = views.get(p.id);
      return v && v.verdict.precip;
    });
    if (allPrecip) sentences.push(`AI 추천 상위 ${TOP}곳(${top.map((p) => escapeHtml(p.name)).join('·')})은 모두 ${headword}에 비나 눈이 오는 날이 있습니다.`);
    else sentences.push(`AI 추천 상위 ${TOP}곳 중 ${headword} 갈 수 있는 곳은 없습니다.`);
  } else {
    sentences.push(`AI 추천 상위 ${TOP}곳 중 ${headword} 갈 수 있는 곳은 ${topOk.length}곳입니다.`);
  }
  if (best) sentences.push(`가장 앞선 대안은 ${best.ai_rank}위 ${escapeHtml(best.name)}입니다.`);
  else sentences.push(`후보 ${sorted.length}곳 모두 비·눈 예보이거나 문을 닫았습니다 — 실내 대안을 보세요.`);
  if (closed.length) sentences.push(`문 닫은 축제 ${closed.length}곳(${closed.map((p) => escapeHtml(p.name)).join(' · ')})은 제외했습니다.`);

  if (extra && extra.expansion && extra.expansion.unanimous && extra.expansion.unanimous.length) {
    const ex = extra.expansion;
    const g6 = (extra.grades || []).find((g) => g.grade === modelsTotal);
    const near = (extra.grades || []).filter((g) => g.grade < modelsTotal && g.grade >= Math.max(1, modelsTotal - 2));
    const nearTotal = near.reduce((s, g) => s + g.total, 0);
    const nearPass = near.reduce((s, g) => s + g.pass, 0);
    if (g6 && g6.total && nearTotal) {
      const nr = Math.round((nearPass / nearTotal) * 1000) / 10;
      sentences.push(`보드 ${sorted.length}곳을 추천 수로 나누면 ${modelsTotal}/${modelsTotal} 만장일치 ${g6.total}곳의 적중률은 ${g6.rate}%(${g6.pass}곳)로, ${modelsTotal - 2}~${modelsTotal - 1}/${modelsTotal} ${nearTotal}곳(${nr}%·${nearPass}곳)보다 낮았습니다.`);
    }
    if (ex.checked) {
      const passText = ex.pass === 0 ? `모두 ${headword} 갈 수 없습니다(적중률 0%)` : `${ex.pass}곳만 ${headword} 갈 수 있습니다(적중률 ${ex.rate}%)`;
      sentences.push(`질문 ${ex.questionCount}개 응답 상위 개체 ${ex.rows}개(중복 제거 ${ex.distinct}곳)로 넓히면 AI ${modelsTotal}곳이 한 질문에서 만장일치로 부른 ${ex.unanimous.length}곳 중 날씨·개장일을 확인한 ${ex.checked}곳은 ${passText}.`);
    }
  }

  return sentences.join(' ');
}
