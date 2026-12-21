#!/usr/bin/env node
/**
 * GenRank.com API v2 → data/snapshot.json
 *
 * Build-time only. Reads GENRANK_API_KEY from the environment (never from the repo)
 * and saves a small distilled snapshot of the fields this app displays:
 *   - the measurement run / methodology / model list
 *   - 4 travel & festival categories (top 20 rankings + active question list)
 *   - 16 active questions (entity mentions per AI model, top cited domains)
 *   - the 26 curated places (consensus per model / per question / related mentions)
 *
 * Usage:
 *   GENRANK_API_KEY=... node scripts/fetch-snapshot.mjs
 *
 * The API allows 30 requests/minute and 1,000/day for a participant key.
 * We wait 2.3s between requests (≈26/min) and back off on 429/503.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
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

const MODEL_SHORT = {
  'openai/gpt-6-luna': 'GPT-6 Luna',
  'serpapi/naver-ai-overview': '네이버 AI 브리핑',
  'anthropic/claude-haiku-5.5': 'Claude Haiku 5.5',
  'google/gemini-3.5-flash-lite': 'Gemini 3.5 Flash-Lite',
  'serpapi/google-ai-overview': 'Google AI 개요',
  'serpapi/naver-ai-mode': '네이버 AI탭',
};

const round = (n, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const byKey = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

async function main() {
  console.log('1/5 runs, methodology, models');
  const runs = await api('/runs', { language: 'ko', weeks: 2 });
  const completed = (runs.runs || []).filter((r) => r.status === 'completed');
  const latestRun = completed[0];
  if (!latestRun) throw new Error('no completed run in /runs');
  const prevRun = completed[1] || null;

  const methodology = await api('/methodology', { language: 'ko' });
  const modelsRes = await api('/models', { language: 'ko' });
  const models = (modelsRes.models || []).map((m) => ({
    id: m.model_id,
    name: m.name,
    short: MODEL_SHORT[m.model_id] || m.name,
    provider: m.provider,
    weight: m.weight,
  }));
  const modelOrder = models.map((m) => m.id);

  console.log('2/5 categories');
  const categories = [];
  const categoryQuestions = {};
  for (const key of curated.categories) {
    const detail = await api(`/categories/${key}`, { language: 'ko' });
    const qs = await api(`/categories/${key}/questions`, { language: 'ko', limit: 200 });
    const rankings = await api(`/categories/${key}/rankings`, { language: 'ko', limit: 40 });
    const active = (qs.questions || []).filter((q) => q.status === 'active');
    categoryQuestions[key] = active;
    categories.push({
      key,
      name: detail.category?.name_ko || key,
      name_en: detail.category?.name_en || key,
      questions: detail.category?.questions ?? null,
      brands: detail.category?.brands ?? null,
      latest_week: detail.rollup?.latest_week || rankings.meta?.week_start || null,
      methodology_version: detail.rollup?.methodology_version || rankings.meta?.methodology_version || null,
      url: `${GENRANK_WEB}/c/${key}`,
      question_list: active.map((q) => ({ slug: q.slug, text: q.text, intent: q.intent ?? null })),
      top: (rankings.rankings || []).slice(0, 20).map((r) => ({
        id: r.id,
        slug: r.slug,
        name: r.name,
        rank: r.rank,
        score: round(r.score, 2),
        previous_rank: r.previous_rank ?? null,
      })),
    });
  }

  // unique question slugs, in the order themes list them
  const slugs = [];
  for (const t of curated.themes) for (const s of t.question_slugs) if (!slugs.includes(s)) slugs.push(s);
  console.log(`3/5 question results (${slugs.length} questions, batched)`);

  const qMeta = new Map();
  for (const [key, list] of Object.entries(categoryQuestions)) {
    for (const q of list) if (!qMeta.has(q.slug)) qMeta.set(q.slug, { ...q, category_key: key });
  }

  const resultBySlug = new Map();
  const batches = [];
  for (let i = 0; i < slugs.length; i += 8) batches.push(slugs.slice(i, i + 8));
  for (const batch of batches) {
    const res = await api('/questions/results', { language: 'ko', slugs: batch.join(',') });
    for (const r of res.results || []) resultBySlug.set(r.question.slug, r);
    if ((res.missing || []).length) console.error('missing question slugs:', res.missing.join(', '));
  }

  const entityIndex = new Map(); // slug -> {id, slug, name}; id -> slug
  const idToSlug = new Map();
  const remember = (e) => {
    if (!e || !e.id || !e.slug) return;
    if (!entityIndex.has(e.slug)) entityIndex.set(e.slug, { id: e.id, slug: e.slug, name: e.name });
    if (!idToSlug.has(e.id)) idToSlug.set(e.id, e.slug);
  };
  for (const c of categories) for (const t of c.top) remember(t);

  // ---- question summaries ----
  const questions = [];
  for (const slug of slugs) {
    const r = resultBySlug.get(slug);
    if (!r) throw new Error(`question result missing: ${slug}`);
    for (const e of r.entities || []) remember(e);
    const responses = r.responses || [];
    for (const resp of responses) for (const e of resp.entities || []) remember(e);

    const agg = new Map();
    const cite = new Map();
    let okCount = 0;
    for (const resp of responses) {
      if (resp.status === 'ok') okCount++;
      for (const e of resp.entities || []) {
        if (e.role && e.role !== 'answer') continue;
        if (!agg.has(e.id)) agg.set(e.id, { id: e.id, slug: e.slug, name: e.name, models: new Set(), best_rank: 999 });
        const a = agg.get(e.id);
        a.models.add(resp.model_id);
        if (e.rank) a.best_rank = Math.min(a.best_rank, e.rank);
      }
      for (const c of resp.citations || []) {
        if (!c.domain) continue;
        if (!cite.has(c.domain)) cite.set(c.domain, { domain: c.domain, type: c.type || null, responses: 0, models: new Set() });
        const it = cite.get(c.domain);
        it.responses++;
        it.models.add(resp.model_id);
      }
    }
    const topEntities = [...agg.values()]
      .sort((a, b) => b.models.size - a.models.size || a.best_rank - b.best_rank || byKey(a.name, b.name))
      .slice(0, 15)
      .map((a) => ({
        id: a.id,
        slug: a.slug,
        name: a.name,
        models_count: a.models.size,
        best_rank: a.best_rank,
        models: modelOrder.filter((m) => a.models.has(m)),
      }));
    const citations = [...cite.values()]
      .sort((a, b) => b.responses - a.responses || byKey(a.domain, b.domain))
      .slice(0, 6)
      .map((c) => ({ domain: c.domain, type: c.type, responses: c.responses }));

    const meta = qMeta.get(slug);
    const measured = responses.map((x) => x.measured_at).filter(Boolean).sort();
    questions.push({
      slug,
      text: r.question.text,
      category_key: meta?.category_key || (r.question.categories || [])[0] || null,
      intent: r.question.intent ?? meta?.intent ?? null,
      status: r.question.status || 'active',
      week_start: r.week_start,
      methodology_version: r.methodology_version,
      models_ok: okCount,
      measured_at: measured[measured.length - 1] || null,
      url: `${GENRANK_WEB}/q/${encodeURIComponent(slug)}`,
      top_entities: topEntities,
      citations,
    });
  }
  const qBySlug = new Map(questions.map((q) => [q.slug, q]));

  // ---- place consensus ----
  console.log('4/5 place consensus');
  const responseIndex = new Map(); // question slug -> responses
  for (const slug of slugs) responseIndex.set(slug, resultBySlug.get(slug).responses || []);

  function statsFor(entityId, qSlugs) {
    const byModel = new Map();
    const byQuestion = new Map();
    let sumRank = 0;
    let n = 0;
    for (const qs of qSlugs) {
      const responses = responseIndex.get(qs) || [];
      let qModels = new Set();
      let qSum = 0;
      let qBest = 999;
      let qN = 0;
      let qMaxModels = 0;
      for (const resp of responses) {
        if (resp.status === 'ok') qMaxModels++;
        const hit = (resp.entities || []).find((e) => e.id === entityId && (!e.role || e.role === 'answer'));
        if (!hit) continue;
        const rank = hit.rank || 999;
        qModels.add(resp.model_id);
        qSum += rank;
        qN++;
        qBest = Math.min(qBest, rank);
        sumRank += rank;
        n++;
        if (!byModel.has(resp.model_id)) byModel.set(resp.model_id, { model_id: resp.model_id, mentions: 0, best_rank: 999 });
        const m = byModel.get(resp.model_id);
        m.mentions++;
        m.best_rank = Math.min(m.best_rank, rank);
      }
      if (qModels.size > 0) {
        byQuestion.set(qs, {
          slug: qs,
          text: qBySlug.get(qs)?.text || qs,
          models_count: qModels.size,
          models_ok: qMaxModels,
          best_rank: qBest,
          avg_rank: round(qSum / qN, 1),
        });
      }
    }
    return {
      models: modelOrder.filter((m) => byModel.has(m)),
      models_count: byModel.size,
      questions_count: byQuestion.size,
      avg_rank: n ? round(sumRank / n, 1) : null,
      best_rank: n ? Math.min(...[...byModel.values()].map((m) => m.best_rank)) : null,
      by_model: modelOrder.filter((m) => byModel.has(m)).map((m) => byModel.get(m)),
      by_question: [...byQuestion.values()].sort((a, b) => b.models_count - a.models_count || a.best_rank - b.best_rank),
    };
  }

  const themeBySlug = new Map();
  for (const t of curated.themes) for (const s of t.question_slugs) {
    if (!themeBySlug.has(s)) themeBySlug.set(s, []);
    themeBySlug.get(s).push(t.id);
  }

  const places = [];
  for (const p of curated.places) {
    const theme = curated.themes.find((t) => t.id === p.theme);
    const ent = entityIndex.get(p.slug);
    if (!ent) {
      console.error(`entity not found for place ${p.id} (${p.slug}) — skipped`);
      continue;
    }
    const st = statsFor(ent.id, theme.question_slugs);
    const catRanks = [];
    for (const ck of theme.category_keys || []) {
      const c = categories.find((x) => x.key === ck);
      const hit = c?.top.find((t) => t.slug === p.slug);
      if (hit) catRanks.push({ category_key: ck, category_name: c.name, rank: hit.rank, score: hit.score, previous_rank: hit.previous_rank });
    }
    // related entities: counted across every question in the snapshot
    const related = [];
    for (const rslug of p.related || []) {
      const re = entityIndex.get(rslug);
      if (!re) continue;
      const rst = statsFor(re.id, slugs);
      if (rst.models_count > 0) {
        related.push({
          slug: re.slug,
          name: re.name,
          models_count: rst.models_count,
          best_rank: rst.best_rank,
          url: `${GENRANK_WEB}/e/${encodeURIComponent(re.slug)}`,
        });
      }
    }
    related.sort((a, b) => b.models_count - a.models_count || a.name.localeCompare(b.name, 'ko'));

    places.push({
      id: p.id,
      entity_id: ent.id,
      slug: p.slug,
      name: p.name,
      kind: p.kind || null,
      theme: p.theme,
      region: p.region,
      lat: p.lat,
      lon: p.lon,
      map_query: p.map_query || p.name,
      blurb: p.blurb,
      schedule: p.schedule || null,
      url: `${GENRANK_WEB}/e/${encodeURIComponent(p.slug)}`,
      ...st,
      category_ranks: catRanks,
      related,
    });
  }

  // ---- ranks: board (outdoor) 1..20 by consensus; indoor 1..6 ----
  const cmp = (a, b) =>
    b.models_count - a.models_count ||
    b.questions_count - a.questions_count ||
    (a.avg_rank ?? 99) - (b.avg_rank ?? 99) ||
    a.name.localeCompare(b.name, 'ko');
  const outdoor = places.filter((p) => p.theme !== 'indoor').sort(cmp);
  outdoor.forEach((p, i) => (p.ai_rank = i + 1));
  const indoor = places.filter((p) => p.theme === 'indoor').sort(cmp);
  indoor.forEach((p, i) => (p.indoor_rank = i + 1));
  const ordered = [...outdoor, ...indoor];

  const measuredDates = questions.map((q) => q.measured_at).filter(Boolean).sort();
  const snapshot = {
    meta: {
      source: 'GenRank.com',
      api_version: 'v2',
      language: 'ko',
      week_start: latestRun.week_start,
      previous_week_start: prevRun ? prevRun.week_start : null,
      methodology_version: latestRun.methodology_version || methodology.current?.version || null,
      methodology_next: methodology.next || null,
      run: {
        id: latestRun.id,
        week_start: latestRun.week_start,
        completed_at: latestRun.completed_at,
        questions_total: latestRun.questions_total,
      },
      measured_at: measuredDates[measuredDates.length - 1] || null,
      fetched_at: new Date().toISOString(),
      api_calls: apiCalls,
      counts: { categories: categories.length, questions: questions.length, places: ordered.length },
    },
    site: curated.site,
    origins: curated.origins,
    models,
    themes: curated.themes,
    categories,
    questions,
    places: ordered,
  };

  const out = JSON.stringify(snapshot, null, 1);
  if (/grk_[A-Za-z0-9_-]{8,}/.test(out)) {
    throw new Error('refusing to write snapshot: it looks like an API key leaked into the output');
  }
  fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
  fs.writeFileSync(path.join(ROOT, 'data/snapshot.json'), out + '\n');
  console.log(`5/5 wrote data/snapshot.json — ${apiCalls} API calls, ${(out.length / 1024).toFixed(1)} KB, week ${snapshot.meta.week_start}`);
  console.log('board top 5:', ordered.filter((p) => p.theme !== 'indoor').slice(0, 5).map((p) => `#${p.ai_rank} ${p.name} (${p.models_count}/6, ${p.questions_count}q)`).join(' | '));
  console.log('indoor:', ordered.filter((p) => p.theme === 'indoor').map((p) => `${p.name} (${p.models_count}/6)`).join(' | '));
}

main().catch((err) => {
  console.error('fetch-snapshot failed:', err.message);
  process.exit(1);
});
