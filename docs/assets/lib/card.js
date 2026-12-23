import {
  escapeHtml,
  consensusDots,
  mapLinks,
  genrankEntityUrl,
  genrankCategoryUrl,
  genrankQuestionUrl,
  fmtMD,
  DOW_KO,
  dowOf,
  shortDateKo,
  statusFor,
} from './core.js';

/* Theme → GenRank category, used when a place has no category_ranks entry of its own (e.g. 강릉, 북촌 한옥마을).
   Indoor places without a category rank were picked from the question “요즘 볼 만한 전시회 추천해 줘”,
   which belongs to events-cultural (문화 이벤트) — all three are listed in that category on GenRank. */
const THEME_CAT = {
  attraction: { key: 'places-travel-attractions', name: '관광 명소' },
  mountain: { key: 'places-travel-mountains', name: '산 및 등산로' },
  festival: { key: 'events-cultural', name: '문화 이벤트' },
  indoor: { key: 'events-cultural', name: '문화 이벤트' },
};

/* Hand-drawn style line pictograms (no emoji) */
export function wxIcon(kind) {
  const p = {
    clear:
      '<circle cx="12" cy="12" r="4.2"/><path d="M12 2.6v2.6M12 18.8v2.6M2.6 12h2.6M18.8 12h2.6M5.4 5.4l1.8 1.8M16.8 16.8l1.8 1.8M18.6 5.4l-1.8 1.8M7.2 16.8l-1.8 1.8"/>',
    partly:
      '<circle cx="8.5" cy="8.5" r="3"/><path d="M8.5 2.8v1.6M2.8 8.5h1.6M4.5 4.5l1.1 1.1M12.5 4.5l-1.1 1.1"/><path d="M8.5 18.5h9.3a3.1 3.1 0 0 0 .4-6.2 4.4 4.4 0 0 0-8.3-1.6 3.6 3.6 0 0 0-1.4 7.8z"/>',
    cloud: '<path d="M6.8 18.2h10.6a3.5 3.5 0 0 0 .4-7 4.9 4.9 0 0 0-9.3-1.7 3.9 3.9 0 0 0-1.7 8.7z"/>',
    fog: '<path d="M7 14.6h10.4a3.2 3.2 0 0 0 .3-6.4 4.5 4.5 0 0 0-8.6-1.5A3.6 3.6 0 0 0 7 14.6z"/><path d="M4.8 18.2h14.4M7.2 21h9.6"/>',
    rain: '<path d="M6.8 14.8h10.6a3.5 3.5 0 0 0 .4-7 4.9 4.9 0 0 0-9.3-1.7 3.9 3.9 0 0 0-1.7 8.7z"/><path d="M8.6 17.6l-1 2.9M12.2 17.6l-1 2.9M15.8 17.6l-1 2.9"/>',
    snow: '<path d="M6.8 14.4h10.6a3.5 3.5 0 0 0 .4-7 4.9 4.9 0 0 0-9.3-1.7 3.9 3.9 0 0 0-1.7 8.7z"/><path d="M9 18.4v3M7.6 19.2l2.8 1.4M10.4 19.2l-2.8 1.4M15 18.4v3M13.6 19.2l2.8 1.4M16.4 19.2l-2.8 1.4"/>',
  };
  return `<svg class="wx-ico wx-ico-${kind}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${p[kind] || p.cloud}</svg>`;
}

function modelTags(place, models) {
  return models
    .map((m) => {
      const on = place.models.includes(m.id);
      return `<span class="mt${on ? ' on' : ''}" title="${escapeHtml(m.name)}${on ? ' — 이 장소를 추천' : ' — 이 장소를 부르지 않음'}">${escapeHtml(m.short)}</span>`;
    })
    .join('');
}

function scheduleLine(place) {
  if (!place.schedule) return '';
  const s = place.schedule;
  return `<p class="card-sched"><span class="sched-k">일정</span> ${escapeHtml(s.start.replaceAll('-', '.'))} – ${escapeHtml(s.end.replaceAll('-', '.'))} · ${escapeHtml(s.venue)}</p>`;
}

export function wxBlockHtml(place, wx) {
  const days = wx.days
    .map((d, i) => {
      const dow = days2dow(d.date, wx.mode);
      return `
      <div class="wxd wx-${d.level}">
        <span class="wxd-day">${dow} ${fmtMD(d.date)}</span>
        <span class="wxd-ico">${wxIcon(d.level === 'rain' ? 'rain' : d.level === 'snow' ? 'snow' : d.level)}</span>
        <span class="wxd-temp">${d.tmin == null ? '—' : `${d.tmin}°`}<i>/</i>${d.tmax == null ? '—' : `${d.tmax}°`}</span>
        <span class="wxd-rain">강수 ${d.prob ?? '—'}%${d.mm ? ` · ${d.mm}mm` : ''}</span>
        <span class="wxd-wind">바람 ${d.wind ?? '—'}km/h</span>
      </div>`;
    })
    .join('');
  const v = wx.verdict;
  const openNote =
    wx.open && wx.open.state !== 'open'
      ? `<p class="wx-open-note">${wx.open.state === 'upcoming' ? `${escapeHtml(fmtMD(wx.open.start))} 개막 — 이 날은 축제 전` : `${escapeHtml(fmtMD(wx.open.end))} 종료`}${wx.open.preEvent ? ` · ${escapeHtml(wx.open.preEvent.date.slice(5).replace('-', '/'))} ${escapeHtml(wx.open.preEvent.text)}` : ''}</p>`
      : wx.open && wx.open.preEvent
        ? `<p class="wx-open-note">축제 전 · ${escapeHtml(wx.open.preEvent.date.slice(5).replace('-', '/'))} ${escapeHtml(wx.open.preEvent.text)}</p>`
        : '';
  return `
    <div class="wx-days">${days}</div>
    <div class="wx-verdict-row">
      <span class="stamp tone-${v.tone}">${escapeHtml(v.stamp)}</span>
      <span class="wx-detail">${escapeHtml(v.detail)}</span>
    </div>
    ${openNote}
    ${wx.hideDist ? '' : `<p class="wx-dist">${escapeHtml(wx.originShort)}에서 직선 ${wx.distanceKm}km</p>`}`;
}

function days2dow(date, mode) {
  // weekend modes: first day = 토, second = 일; single-day modes use the real weekday
  return DOW_KO[dowOf(date)];
}

/**
 * @param {object} place  snapshot place
 * @param {object} ctx
 *   ctx.base       site base path (e.g. '/' or '/ai-weather-check-genrank/')
 *   ctx.models     snapshot models
 *   ctx.wx         optional computed weather view ({days, verdict, open, distanceKm, originShort, mode})
 */
export function cardHtml(place, ctx) {
  const { base, models, wx } = ctx;
  const maps = mapLinks(place);
  const rank = place.theme === 'indoor' ? null : place.ai_rank;
  const rankHtml = rank
    ? `<span class="rank-no">${String(rank).padStart(2, '0')}</span><span class="rank-lab">AI 추천</span>`
    : `<span class="rank-indoor">⌂</span><span class="rank-lab">실내 대안</span>`;

  const wxBody = wx
    ? wxBlockHtml(place, wx)
    : `<div class="wx-loading"><span>예보 불러오는 중…</span></div>`;
  const st = wx ? statusFor(place, wx.days, wx.open) : null;
  const statusBadge = st
    ? `<span class="vbadge vb-${st.key}" title="${escapeHtml(`${st.label}${st.detail ? ` — ${st.detail}` : ''}`)}"><b>${escapeHtml(st.label)}</b>${st.detail ? `<span class="vb-d">${escapeHtml(st.detail)}</span>` : ''}</span>`
    : '';

  const cat = place.category_ranks && place.category_ranks[0];
  const q = (place.by_question || [])[0];
  let catLine = '';
  if (cat) {
    let delta = '';
    if (cat.previous_rank != null) {
      delta = cat.previous_rank === cat.rank
        ? ' · 전주와 동일'
        : cat.previous_rank > cat.rank
          ? ` · 전주 대비 ▲${cat.previous_rank - cat.rank}`
          : ` · 전주 대비 ▼${cat.rank - cat.previous_rank}`;
    }
    catLine = `<p class="card-cat"><a href="${genrankCategoryUrl(cat.category_key)}" target="_blank" rel="noopener">GenRank.com ‘${escapeHtml(cat.category_name)}’ 카테고리 ${cat.rank}위 원문 ↗</a> · 점수 ${cat.score}${delta}${q ? ` · <a href="${genrankQuestionUrl(q.slug)}" target="_blank" rel="noopener">GenRank.com 질문 “${escapeHtml(q.text)}” 원문 ↗</a>` : ''}</p>`;
  }
  const consensusSrc = [
    q ? `<a href="${genrankQuestionUrl(q.slug)}" target="_blank" rel="noopener">GenRank.com 질문 “${escapeHtml(q.text)}” 원문 ↗</a>` : '',
    cat || THEME_CAT[place.theme]
      ? `<a href="${genrankCategoryUrl(cat ? cat.category_key : THEME_CAT[place.theme].key)}" target="_blank" rel="noopener">GenRank.com ‘${escapeHtml(cat ? cat.category_name : THEME_CAT[place.theme].name)}’ 카테고리 원문 ↗</a>`
      : '',
  ].filter(Boolean).join('');

  return `
<article class="card${wx ? ` tone-${wx.verdict.tone}` : ''}" data-id="${escapeHtml(place.id)}" data-theme="${escapeHtml(place.theme)}" data-ai-rank="${rank || ''}" data-status="${st ? st.key : ''}">
  <div class="card-rank">${rankHtml}</div>
  <div class="card-main">
    <div class="card-head">
      <h3 class="card-name"><a href="${base}p/${encodeURIComponent(place.id)}/">${escapeHtml(place.name)}</a></h3>
      ${statusBadge}
      <span class="card-region">${escapeHtml(place.region)}</span>
    </div>
    <p class="card-blurb">${escapeHtml(place.blurb)}</p>
    ${scheduleLine(place)}
    <div class="consensus">
      ${consensusDots(place.models_count, models.length)}
      <span class="consensus-text">AI ${models.length}곳 중 <b>${place.models_count}곳</b> 추천</span>
      <span class="consensus-sub">질문 ${place.questions_count}개 · 평균 언급 ${place.avg_rank}위</span>
      ${consensusSrc ? `<span class="consensus-src">${consensusSrc}</span>` : ''}
    </div>
    <div class="model-tags">${modelTags(place, models)}</div>
    <div class="card-cta" role="group" aria-label="결과에서 바로 할 일">
      <button type="button" class="btn-ics btn-primary" data-ics="${escapeHtml(place.id)}">토요일 9시 출발로 캘린더에 넣기 (.ics)</button>
      <a class="btn-ics btn-ghost" href="${maps.directions}" target="_blank" rel="noopener">지도에서 길찾기 <span class="arr">↗</span></a>
      <button type="button" class="btn-ics btn-ghost" data-share="${escapeHtml(place.id)}">친구에게 공유(링크 복사)</button>
    </div>
    <div class="card-actions">
      <a class="lnk lnk-genrank" href="${genrankEntityUrl(place.slug)}" target="_blank" rel="noopener">GenRank.com에서 보기 <span class="arr">↗</span></a>
      <span class="maps">
        <span class="maps-lab">지도</span>
        <a href="${maps.naver}" target="_blank" rel="noopener">네이버</a>
        <a href="${maps.kakao}" target="_blank" rel="noopener">카카오</a>
        <a href="${maps.google}" target="_blank" rel="noopener">Google</a>
      </span>
      <a class="lnk lnk-more" href="${base}p/${encodeURIComponent(place.id)}/">자세히 →</a>
    </div>
    ${catLine}
  </div>
  <div class="card-wx" data-wx="${escapeHtml(place.id)}">
    ${wxBody}
  </div>
</article>`;
}
