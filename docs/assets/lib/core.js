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

/**
 * Build a 2-event calendar: Friday evening "check tomorrow's forecast" reminder
 * and Saturday's departure. Dates follow the selected weekend (or the next Saturday for "오늘").
 */
export function buildIcs({ place, weekendSat, originName, siteUrl }) {
  const sat = weekendSat;
  const fri = addDays(sat, -1);
  const dtstamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  const uidBase = `${place.slug}-${sat}`.replace(/[^A-Za-z0-9-]/g, '_');
  const maps = mapLinks(place);
  const desc1 = [
    `내일(${fmtMDKo(sat)} ${DOW_KO[dowOf(sat)]}요일) ${place.name} 날씨를 다시 확인하세요.`,
    `AI 추천: GenRank.com ${place.models_count}/6곳 · 출처: GenRank.com`,
    `장소 페이지: ${siteUrl}${siteUrl.endsWith('/') ? '' : '/'}p/${encodeURIComponent(place.id)}/`,
    `지도: ${maps.naver}`,
  ].join('\n');
  const desc2 = [
    `${originName} 출발 — ${place.name} (${place.region})`,
    `AI 6곳 중 ${place.models_count}곳이 추천한 곳입니다. (출처: GenRank.com, AI 추천 순위 · 품질/판매 순위 아님)`,
    `지도: ${maps.naver}`,
    `날씨: Open-Meteo 예보`,
  ].join('\n');

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//HW Dev//AI는 날씨를 모른다//KO',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:check-${uidBase}@ai-weather-check`,
    `DTSTAMP:${dtstamp}`,
    `DTSTART:${icsDateUtc(fri, 18, 0)}`,
    `DTEND:${icsDateUtc(fri, 18, 15)}`,
    `SUMMARY:${icsEscape(`내일 날씨 다시 보기 — ${place.name}`)}`,
    `DESCRIPTION:${icsEscape(desc1)}`,
    `URL:${siteUrl}${siteUrl.endsWith('/') ? '' : '/'}p/${encodeURIComponent(place.id)}/`,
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
    `URL:${siteUrl}${siteUrl.endsWith('/') ? '' : '/'}p/${encodeURIComponent(place.id)}/`,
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

/**
 * "데이터에서 찾은 발견" — computed from GenRank.com rankings × the weather view.
 * Returned as plain sentences (HTML-escaped), used in the hero (static + live).
 *
 * @param {Array} outdoor  outdoor places (theme !== 'indoor') with ai_rank
 * @param {Map}   views    place.id → weather view ({ verdict, open, ... })
 * @param {number} modelsTotal  number of AI services (6)
 * @param {string} headword  '이번 주말' | '다음 주말' | '오늘' | 'M월 D일'
 */
export function findingFor(outdoor, views, modelsTotal, headword = '이번 주말') {
  const sorted = outdoor.slice().sort((a, b) => a.ai_rank - b.ai_rank);
  const isClosed = (p) => {
    const v = views.get(p.id);
    return !!(v && v.open && v.open.state !== 'open');
  };
  const passable = (p) => {
    const v = views.get(p.id);
    return !!(v && v.verdict.dry && !isClosed(p));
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
    if (allPrecip) sentences.push(`AI 추천 상위 ${TOP}곳(${top.map((p) => escapeHtml(p.name)).join('·')})은 모두 ${headword} 비·눈 예보입니다.`);
    else sentences.push(`AI 추천 상위 ${TOP}곳 중 ${headword} 갈 수 있는 곳은 없습니다.`);
  } else {
    sentences.push(`AI 추천 상위 ${TOP}곳 중 ${headword} 갈 수 있는 곳은 ${topOk.length}곳입니다.`);
  }
  if (best) sentences.push(`가장 앞선 대안은 ${best.ai_rank}위 ${escapeHtml(best.name)}입니다.`);
  else sentences.push(`후보 ${sorted.length}곳 모두 비·눈 예보이거나 문을 닫았습니다 — 실내 대안을 보세요.`);
  if (closed.length) sentences.push(`문 닫은 축제 ${closed.length}곳(${closed.map((p) => escapeHtml(p.name)).join(' · ')})은 제외했습니다.`);

  return sentences.join(' ');
}
