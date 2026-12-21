#!/usr/bin/env node
/**
 * Open-Meteo forecast → data/forecast.json  (build-time, no API key)
 *
 * The static site is pre-rendered with this snapshot so the first HTML already
 * carries the weekend verdict and per-card forecasts (no "불러오는 중" state).
 * In the browser, src/app.js then refreshes the same places live from Open-Meteo
 * and overwrites the values when they arrive.
 *
 * Usage: node scripts/fetch-forecast.mjs
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { kstDateStr, datesForMode, addDays, parseDateStr, dowOf } from '../src/lib/core.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAP = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/snapshot.json'), 'utf8'));
const OUT = path.join(ROOT, 'data/forecast.json');

const today = kstDateStr();
const want = new Set();
for (const mode of ['today', 'weekend', 'next']) for (const d of datesForMode(mode, today)) want.add(d);

const diffDays = (a, b) => {
  const pa = parseDateStr(a);
  const pb = parseDateStr(b);
  return Math.round((Date.UTC(pa.y, pa.m - 1, pa.d) - Date.UTC(pb.y, pb.m - 1, pb.d)) / 86400000);
};
const dates = [...want].sort();
const latest = dates[dates.length - 1];
const earliest = dates[0];
const forecastDays = Math.min(16, Math.max(1, diffDays(latest, today) + 1));
const pastDays = Math.min(92, Math.max(0, diffDays(today, earliest)));

const places = SNAP.places;
const BATCH = 13;
const byPlace = {};
for (let i = 0; i < places.length; i += BATCH) {
  const batch = places.slice(i, i + BATCH);
  const url = new URL('https://api.open-meteo.com/v1/forecast');
  url.searchParams.set('latitude', batch.map((p) => p.lat).join(','));
  url.searchParams.set('longitude', batch.map((p) => p.lon).join(','));
  url.searchParams.set(
    'daily',
    'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,wind_speed_10m_max'
  );
  url.searchParams.set('timezone', 'Asia/Seoul');
  url.searchParams.set('forecast_days', String(forecastDays));
  if (pastDays > 0) url.searchParams.set('past_days', String(pastDays));
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`Open-Meteo ${res.status} ${res.statusText}`);
  const json = await res.json();
  const arr = Array.isArray(json) ? json : [json];
  arr.forEach((entry, idx) => {
    const place = batch[idx];
    if (!place || !entry?.daily) return;
    const d = entry.daily;
    const dayMap = {};
    (d.time || []).forEach((dateStr, j) => {
      if (!want.has(dateStr)) return;
      dayMap[dateStr] = {
        code: d.weather_code?.[j] ?? null,
        tmin: d.temperature_2m_min?.[j] ?? null,
        tmax: d.temperature_2m_max?.[j] ?? null,
        prob: d.precipitation_probability_max?.[j] ?? null,
        mm: d.precipitation_sum?.[j] ?? null,
        wind: d.wind_speed_10m_max?.[j] ?? null,
      };
    });
    byPlace[place.id] = dayMap;
  });
  console.log(`fetched ${batch.length} places (${i + batch.length}/${places.length})`);
}

const out = {
  source: 'Open-Meteo forecast API (CC BY 4.0)',
  url: 'https://api.open-meteo.com/v1/forecast',
  timezone: 'Asia/Seoul',
  fetched_at: new Date().toISOString(),
  build_day_kst: today,
  dates,
  forecast_days: forecastDays,
  byPlace,
};
fs.writeFileSync(OUT, JSON.stringify(out));
const missing = places.filter((p) => !byPlace[p.id] || !Object.keys(byPlace[p.id]).length).map((p) => p.id);
console.log(`wrote data/forecast.json · ${Object.keys(byPlace).length}/${places.length} places · dates ${dates.join(', ')} · fetched ${out.fetched_at}`);
if (missing.length) console.log('missing:', missing.join(', '));
