/**
 * 상태 처리 문구 — 빌드(scripts/build.mjs, 정적 데모 페이지)와 브라우저(src/app.js)가
 * 같은 문자열을 쓰도록 한곳에 모읍니다.
 *
 *  - 빈 결과(0곳): emptyStateHtml()
 *  - 느린 응답(로딩·갱신 중): weatherNoticeHtml({ status:'loading' | refreshing })
 *  - API 오류(실시간 실패·예보 자체 없음): weatherNoticeHtml({ liveFailed | status:'error' })
 * No DOM, no Node-specific APIs — plain ES module.
 */
import { escapeHtml } from './core.js';

export const STATE_MSG = {
  emptyTitle: '이 조건에 맞는 곳이 없어요',
  emptyLeadClear: '주말 내내 맑은 곳만 고르면 후보가 없습니다.',
  emptyLeadGeneric: '선택한 조건을 모두 만족하는 곳이 없습니다.',
  emptyLeadAlt: '대신 이번 주말 비·눈이 없는 곳은 이렇습니다.',
  emptyReset: '필터 초기화',
  emptyIndoor: '⌂ 실내 대안 보기',

  loadingInitial: 'Open-Meteo에서 이번 주말 예보를 불러오는 중입니다…',
  loadingRefresh: (staticTimeLabel) =>
    `Open-Meteo 실시간 예보로 갱신 중… 지금은 빌드 시점(${staticTimeLabel}) 예보를 보여드리고 있습니다.`,

  liveFailed: (reason, staticTimeLabel) =>
    `실시간 예보를 불러오지 못했어요 (${reason}). ${staticTimeLabel} 기준 빌드 시점 예보로 보여드립니다.`,
  forecastFailed: (reason) =>
    `날씨 예보를 불러오지 못했어요 (${reason}). GenRank AI 추천 순위만 보여드립니다.`,

  retry: '다시 시도',
  placeLoading: '예보 불러오는 중…',
  placeError: '날씨 예보를 불러오지 못했어요.',

  heroLoadingLine: '이번 주말 <span class="nw">비·눈</span> 없는 곳은',
  heroLoadingSub: (n) => `Open-Meteo에서 이 주말 예보를 불러와 AI가 뽑은 ${n}곳을 거르는 중입니다. 잠시만 기다려 주세요.`,
  heroErrorLine: '날씨를 불러오지 못했습니다',
  heroErrorSub: 'AI 추천 순위와 장소 정보는 그대로 볼 수 있습니다. 잠시 뒤 [다시 시도]를 눌러 주세요.',
  heroErrorMeta: 'GenRank.com · 방법론 · Open-Meteo 응답 실패',
};

/** '9초 초과' | '응답 오류' — loadWeather()의 weather.error 값에서 만듭니다. */
export function failReason(error) {
  return error === 'timeout' ? '9초 초과' : '응답 오류';
}

/**
 * #wx-notice 안에 들어가는 배너 HTML.
 * @param {object} o
 *   o.liveFailed       true → 빌드 시점 예보는 유지, 실시간만 실패 (시도 후 실패)
 *   o.status           'loading' | 'error' | 'ready' | 'idle'
 *   o.refreshing       true → 빌드 시점 예보를 보여 주며 실시간 갱신 중
 *   o.error            'timeout' | 기타 문자열
 *   o.staticTimeLabel  '08:35 KST' (빌드 시점 예보 시각)
 */
export function weatherNoticeHtml({ liveFailed = false, status = 'idle', refreshing = false, error = null, staticTimeLabel = '' } = {}) {
  const reason = failReason(error);
  if (liveFailed) {
    return `<div class="notice err"><span>${escapeHtml(STATE_MSG.liveFailed(reason, staticTimeLabel))}</span><button type="button" class="btn-ics" id="wx-retry">${STATE_MSG.retry}</button></div>`;
  }
  if (status === 'error') {
    return `<div class="notice err"><span>${escapeHtml(STATE_MSG.forecastFailed(reason))}</span><button type="button" class="btn-ics" id="wx-retry">${STATE_MSG.retry}</button></div>`;
  }
  if (status === 'loading') {
    return `<div class="notice"><span>${STATE_MSG.loadingInitial}</span></div>`;
  }
  if (refreshing) {
    return `<div class="notice"><span>${escapeHtml(STATE_MSG.loadingRefresh(staticTimeLabel))}</span></div>`;
  }
  return '';
}

/** 장소 상세 페이지의 예보 패널: 로딩 / 오류 HTML */
export function placeNoticeHtml({ status = 'loading', error = null } = {}) {
  if (status === 'error') {
    return `<div class="notice err"><span>${STATE_MSG.placeError}</span><button type="button" class="btn-ics" id="wx-retry">${STATE_MSG.retry}</button></div>`;
  }
  return `<div class="wx-loading"><span>${STATE_MSG.placeLoading}</span></div>`;
}

/**
 * 필터 결과가 0곳일 때 #board에 들어가는 빈 결과 HTML.
 * @param {object} o
 *   o.wx     현재 날씨 조건 ('clear' | 'dry' | 'indoor' | 'all')
 *   o.alts   대안 칩으로 보여 줄 장소 배열 ([{ id, name }])
 *   o.base   사이트 base 경로 ('/' 또는 '/ai-weather-check-genrank/')
 */
export function emptyStateHtml({ wx = 'all', alts = [], base = '/' } = {}) {
  const altLinks = alts
    .map((p) => `<a class="chip" href="${base}p/${encodeURIComponent(p.id)}/">${escapeHtml(p.name)}</a>`)
    .join('');
  const lead = wx === 'clear' ? STATE_MSG.emptyLeadClear : STATE_MSG.emptyLeadGeneric;
  return `
    <div class="empty" id="empty-state">
      <h3>${STATE_MSG.emptyTitle}</h3>
      <p>${lead}${alts.length ? ` ${STATE_MSG.emptyLeadAlt}` : ''}</p>
      <div class="chips">${altLinks}</div>
      <div class="empty-actions">
        <button type="button" class="btn-ics" data-empty-reset="1">${STATE_MSG.emptyReset}</button>
        <button type="button" class="btn-ics" data-empty-indoor="1">${STATE_MSG.emptyIndoor}</button>
      </div>
    </div>`;
}
