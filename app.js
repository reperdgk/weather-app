/* ===== WeatherApp — core ===== */
'use strict';

const API = {
  forecast: 'https://api.open-meteo.com/v1/forecast',
  geocode: 'https://geocoding-api.open-meteo.com/v1/search',
  air: 'https://air-quality-api.open-meteo.com/v1/air-quality',
};

const DEFAULT_PLACE = {
  name: 'Наро-Фоминск',
  admin1: 'Московская область',
  country: 'Россия',
  latitude: 55.3875,
  longitude: 36.7333,
  timezone: 'Europe/Moscow',
};

const STORE_KEY = 'weatherapp.state.v1';
const FAV_KEY = 'weatherapp.favorites.v1';
const OFFLINE_KEY = 'weatherapp.offline.v1';

const WMO = {
  0:  ['Ясно', '☀️', '🌙'],
  1:  ['Преимущественно ясно', '🌤️', '🌙'],
  2:  ['Переменная облачность', '⛅', '☁️'],
  3:  ['Пасмурно', '☁️', '☁️'],
  45: ['Туман', '🌫️', '🌫️'],
  48: ['Изморозь и туман', '🌫️', '🌫️'],
  51: ['Слабая морось', '🌦️', '🌧️'],
  53: ['Морось', '🌦️', '🌧️'],
  55: ['Сильная морось', '🌧️', '🌧️'],
  56: ['Ледяная морось', '🌧️', '🌧️'],
  57: ['Сильная ледяная морось', '🌧️', '🌧️'],
  61: ['Небольшой дождь', '🌦️', '🌧️'],
  63: ['Дождь', '🌧️', '🌧️'],
  65: ['Сильный дождь', '🌧️', '🌧️'],
  66: ['Ледяной дождь', '🌧️', '🌧️'],
  67: ['Сильный ледяной дождь', '🌧️', '🌧️'],
  71: ['Небольшой снег', '🌨️', '🌨️'],
  73: ['Снег', '🌨️', '🌨️'],
  75: ['Сильный снег', '❄️', '❄️'],
  77: ['Снежная крупа', '❄️', '❄️'],
  80: ['Небольшой ливень', '🌦️', '🌧️'],
  81: ['Ливень', '🌧️', '🌧️'],
  82: ['Сильный ливень', '⛈️', '⛈️'],
  85: ['Снегопад', '🌨️', '🌨️'],
  86: ['Сильный снегопад', '❄️', '❄️'],
  95: ['Гроза', '⛈️', '⛈️'],
  96: ['Гроза с градом', '⛈️', '⛈️'],
  99: ['Сильная гроза с градом', '⛈️', '⛈️'],
};

const state = {
  place: null,
  data: null,
  units: 'c',
  range: 24,
  suggestions: [],
  activeSuggestion: -1,
  favResults: [],
  favActive: -1,
  favorites: [],
  lastUpdated: null,
  air: null,
  cachedAt: null,
};
const airState = { seq: 0, key: '', pending: null, pendingKey: '' };

/* ---------- utils ---------- */
const $ = (id) => document.getElementById(id);
const clamp = (n, a, b) => Math.max(a, Math.min(b, n));

function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.place && typeof saved.place.latitude === 'number') state.place = saved.place;
      if (saved.units === 'f') state.units = 'f';
    }
  } catch (e) { /* ignore */ }

  try {
    const rawFav = localStorage.getItem(FAV_KEY);
    if (rawFav) {
      const list = JSON.parse(rawFav);
      if (Array.isArray(list)) {
        state.favorites = list
          .filter((p) => p && typeof p.latitude === 'number' && typeof p.longitude === 'number' && p.name)
          .map(cleanPlace);
        return;
      }
    }
    state.favorites = [cleanPlace(state.place || DEFAULT_PLACE)];
  } catch (e) {
    state.favorites = [cleanPlace(state.place || DEFAULT_PLACE)];
  }
}

function saveState() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify({ place: state.place, units: state.units }));
  } catch (e) { /* ignore */ }
}

// Последний удачный прогноз для офлайн-режима (PWA).
function saveOfflineSnapshot() {
  if (!state.place || !state.data) return;
  try {
    localStorage.setItem(OFFLINE_KEY, JSON.stringify({
      place: state.place,
      data: state.data,
      air: state.air || null,
      savedAt: Date.now(),
    }));
  } catch (e) { /* переполнение хранилища или приватный режим */ }
}

function readOfflineSnapshot() {
  try {
    const raw = localStorage.getItem(OFFLINE_KEY);
    if (!raw) return null;
    const snap = JSON.parse(raw);
    if (snap && snap.place && snap.data) return snap;
  } catch (e) { /* ignore */ }
  return null;
}

/* ---------- favorites ---------- */
function cleanPlace(p) {
  return {
    name: String(p.name || ''),
    admin1: p.admin1 || '',
    country: p.country || '',
    latitude: Number(p.latitude),
    longitude: Number(p.longitude),
    timezone: p.timezone || 'auto',
  };
}

function placeKey(p) {
  if (!p) return '';
  return `${Number(p.latitude).toFixed(4)},${Number(p.longitude).toFixed(4)}`;
}

function saveFavorites() {
  try {
    localStorage.setItem(FAV_KEY, JSON.stringify(state.favorites));
  } catch (e) { /* ignore */ }
}

function isFavorite(p) {
  const k = placeKey(p);
  if (!k) return false;
  return state.favorites.some((f) => placeKey(f) === k);
}

function addFavorite(p) {
  if (!p) return false;
  const place = cleanPlace(p);
  if (isFavorite(place)) return false;
  state.favorites.push(place);
  saveFavorites();
  renderFavorites();
  return true;
}

function removeFavorite(p) {
  const k = placeKey(p);
  const before = state.favorites.length;
  state.favorites = state.favorites.filter((f) => placeKey(f) !== k);
  if (state.favorites.length === before) return false;
  saveFavorites();
  renderFavorites();
  return true;
}

function renderFavorites() {
  const list = $('favList');
  if (!list) return;
  list.innerHTML = '';

  if (!state.favorites.length) {
    const empty = document.createElement('span');
    empty.className = 'fav-empty';
    empty.textContent = 'Нет избранных городов — нажмите ＋, чтобы добавить';
    list.appendChild(empty);
  } else {
    state.favorites.forEach((place) => {
      const active = placeKey(place) === placeKey(state.place);
      const chip = document.createElement('div');
      chip.className = 'fav-chip' + (active ? ' active' : '');

      const main = document.createElement('button');
      main.type = 'button';
      main.className = 'fav-chip-main';
      main.title = place.name + (place.admin1 ? ', ' + place.admin1 : '');
      if (active) main.setAttribute('aria-current', 'true');
      const name = document.createElement('span');
      name.className = 'fav-name';
      name.textContent = place.name;
      main.appendChild(name);
      main.addEventListener('click', () => {
        if (placeKey(state.place) === placeKey(place)) return;
        loadPlace(place);
      });

      const rm = document.createElement('button');
      rm.type = 'button';
      rm.className = 'fav-chip-remove';
      rm.textContent = '×';
      rm.title = 'Убрать из избранного';
      rm.setAttribute('aria-label', 'Убрать «' + place.name + '» из избранного');
      rm.addEventListener('click', (e) => {
        e.stopPropagation();
        if (removeFavorite(place)) showToast(`«${place.name}» убран из избранного`);
      });

      chip.appendChild(main);
      chip.appendChild(rm);
      list.appendChild(chip);
    });
  }

  const star = $('favStar');
  if (star) {
    const fav = !!state.place && isFavorite(state.place);
    star.textContent = fav ? '★' : '☆';
    star.classList.toggle('active', fav);
    star.title = fav ? 'Убрать из избранного' : 'Добавить в избранное';
    star.setAttribute('aria-label', star.title);
    star.setAttribute('aria-pressed', fav ? 'true' : 'false');
  }
}

function renderFavResults(list, emptyMsg) {
  const box = $('favResults');
  if (!box) return;
  state.favResults = list || [];
  state.favActive = -1;
  box.innerHTML = '';

  if (!state.favResults.length) {
    if (emptyMsg) {
      const li = document.createElement('li');
      li.className = 'fav-res-empty';
      li.textContent = emptyMsg;
      box.appendChild(li);
      box.classList.add('open');
    } else {
      box.classList.remove('open');
    }
    return;
  }

  state.favResults.forEach((p, i) => {
    const li = document.createElement('li');
    li.dataset.i = String(i);
    const nm = document.createElement('span');
    nm.className = 'fav-res-name';
    nm.textContent = p.name + (isFavorite(p) ? ' ★' : '');
    const rg = document.createElement('span');
    rg.className = 'fav-res-region';
    rg.textContent = [p.admin1, p.country].filter(Boolean).join(', ');
    li.appendChild(nm);
    li.appendChild(rg);
    box.appendChild(li);
  });
  box.classList.add('open');
}

function fmtTemp(celsius, withDegree = false) {
  if (celsius === null || celsius === undefined || Number.isNaN(celsius)) return '--';
  const v = state.units === 'f' ? celsius * 9 / 5 + 32 : celsius;
  return Math.round(v) + (withDegree ? '°' : '');
}

function fmtHour(iso) {
  const d = new Date(iso);
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

function dayName(date, index) {
  if (index === 0) return 'Сегодня';
  if (index === 1) return 'Завтра';
  return new Date(date + 'T12:00:00').toLocaleDateString('ru-RU', { weekday: 'long' });
}

function dayShort(date) {
  return new Date(date + 'T12:00:00').toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function compass(deg) {
  const dirs = ['С', 'СВ', 'В', 'ЮВ', 'Ю', 'ЮЗ', 'З', 'СЗ'];
  return dirs[Math.round(((deg % 360) / 45)) % 8];
}

function iconFor(code, isDay) {
  const row = WMO[code] || WMO[3];
  return isDay ? row[1] : row[2];
}

function descFor(code) {
  return (WMO[code] || WMO[3])[0];
}

function sceneFor(code, isDay) {
  if (code >= 95) return 'thunder';
  if ([71, 73, 75, 77, 85, 86].includes(code)) return 'snow';
  if ([45, 48].includes(code)) return 'fog';
  if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code)) return 'rain';
  if (code === 0 || code === 1) return isDay ? 'clear-day' : 'clear-night';
  return isDay ? 'cloudy-day' : 'cloudy-night';
}

function isLightScene(scene) {
  return scene === 'clear-day' || scene === 'cloudy-day' || scene === 'snow' || scene === 'fog';
}

function showToast(msg) {
  let el = document.querySelector('.toast');
  if (!el) {
    el = document.createElement('div');
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  requestAnimationFrame(() => el.classList.add('show'));
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('show'), 3200);
}

/* ---------- background ---------- */
function buildBackground() {
  const clouds = $('clouds');
  const rain = $('rain');
  const snow = $('snow');

  if (!clouds.dataset.built) {
    const cloudSpecs = [
      { top: '6%', w: 220, h: 90, dur: 70, delay: -10, op: .8 },
      { top: '18%', w: 300, h: 110, dur: 95, delay: -40, op: .65 },
      { top: '30%', w: 170, h: 70, dur: 58, delay: -22, op: .75 },
      { top: '2%', w: 360, h: 130, dur: 120, delay: -70, op: .5 },
      { top: '42%', w: 200, h: 80, dur: 84, delay: -55, op: .45 },
    ];
    clouds.innerHTML = cloudSpecs.map((c) => (
      `<span class="cloud" style="top:${c.top};width:${c.w}px;height:${c.h}px;opacity:${c.op};animation-duration:${c.dur}s;animation-delay:${c.delay}s"></span>`
    )).join('');

    let rainHtml = '';
    for (let i = 0; i < 50; i++) {
      const left = (Math.random() * 100).toFixed(2);
      const dur = (0.45 + Math.random() * 0.5).toFixed(2);
      const delay = (Math.random() * 3).toFixed(2);
      const h = (60 + Math.random() * 60).toFixed(0);
      rainHtml += `<span class="drop" style="left:${left}%;height:${h}px;animation-duration:${dur}s;animation-delay:-${delay}s"></span>`;
    }
    rain.innerHTML = rainHtml;

    let snowHtml = '';
    for (let i = 0; i < 40; i++) {
      const left = (Math.random() * 100).toFixed(2);
      const size = (2 + Math.random() * 4).toFixed(1);
      const dur = (7 + Math.random() * 9).toFixed(1);
      const delay = (Math.random() * 12).toFixed(1);
      const op = (0.45 + Math.random() * 0.5).toFixed(2);
      snowHtml += `<span class="flake" style="left:${left}%;width:${size}px;height:${size}px;opacity:${op};animation-duration:${dur}s;animation-delay:-${delay}s"></span>`;
    }
    snow.innerHTML = snowHtml;

    clouds.dataset.built = '1';
  }
}

function applyScene(scene) {
  document.body.dataset.weather = scene;
  document.body.classList.toggle('light', isLightScene(scene));
}

/* ---------- network ---------- */
async function geocode(query) {
  const url = new URL(API.geocode);
  url.searchParams.set('name', query);
  url.searchParams.set('count', '8');
  url.searchParams.set('language', 'ru');
  url.searchParams.set('format', 'json');
  const res = await fetch(url);
  if (!res.ok) throw new Error('geocode failed');
  const json = await res.json();
  return (json.results || []).map((r) => ({
    name: r.name,
    admin1: r.admin1 || '',
    country: r.country || '',
    latitude: r.latitude,
    longitude: r.longitude,
    timezone: r.timezone || 'auto',
    population: r.population || 0,
  }));
}

async function fetchWeather(place) {
  const url = new URL(API.forecast);
  url.searchParams.set('latitude', place.latitude);
  url.searchParams.set('longitude', place.longitude);
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('forecast_days', '7');
  url.searchParams.set('wind_speed_unit', 'ms');
  url.searchParams.set('current', [
    'temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day',
    'precipitation', 'weather_code', 'cloud_cover', 'pressure_msl',
    'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m',
  ].join(','));
  url.searchParams.set('hourly', [
    'temperature_2m', 'apparent_temperature', 'weather_code',
    'precipitation_probability', 'is_day', 'wind_speed_10m',
    'wind_gusts_10m', 'uv_index',
  ].join(','));
  url.searchParams.set('minutely_15', 'precipitation,snowfall');
  url.searchParams.set('forecast_minutely_15', '24');
  url.searchParams.set('daily', [
    'weather_code', 'temperature_2m_max', 'temperature_2m_min',
    'apparent_temperature_max', 'sunrise', 'sunset',
    'precipitation_sum', 'precipitation_probability_max',
    'wind_speed_10m_max', 'uv_index_max',
  ].join(','));

  const res = await fetch(url);
  if (!res.ok) throw new Error('weather failed');
  return res.json();
}

async function fetchAirQuality(place) {
  const url = new URL(API.air);
  url.searchParams.set('latitude', place.latitude);
  url.searchParams.set('longitude', place.longitude);
  url.searchParams.set('timezone', 'auto');
  url.searchParams.set('current', 'european_aqi,pm2_5,pm10');
  const res = await fetch(url);
  if (!res.ok) throw new Error('air quality failed');
  const json = await res.json();
  return json.current || null;
}

/* ---------- render: air quality & UV ---------- */
const AQI_LEVELS = [
  { max: 20, key: 'good', label: 'отлично' },
  { max: 40, key: 'fair', label: 'хорошо' },
  { max: 60, key: 'moderate', label: 'средне' },
  { max: 80, key: 'poor', label: 'плохо' },
  { max: 100, key: 'verypoor', label: 'очень плохо' },
  { max: Infinity, key: 'extreme', label: 'критично' },
];

function aqiLevel(value) {
  for (let i = 0; i < AQI_LEVELS.length; i++) {
    if (value <= AQI_LEVELS[i].max) return AQI_LEVELS[i];
  }
  return AQI_LEVELS[AQI_LEVELS.length - 1];
}

function uvLevel(value) {
  if (value < 3) return { key: 'low', label: 'низкий' };
  if (value < 6) return { key: 'moderate', label: 'умеренный' };
  if (value < 8) return { key: 'high', label: 'высокий' };
  if (value < 11) return { key: 'veryhigh', label: 'очень высокий' };
  return { key: 'extreme', label: 'экстремальный' };
}

function renderAir() {
  const tile = $('statAir');
  const valueEl = $('airValue');
  const extraEl = $('airExtra');
  if (!tile || !valueEl) return;

  const air = state.air;
  const aqi = air ? Number(air.european_aqi) : NaN;
  if (!Number.isFinite(aqi)) {
    tile.dataset.level = 'unknown';
    valueEl.textContent = '—';
    if (extraEl) extraEl.textContent = 'нет данных';
    tile.title = 'Качество воздуха временно недоступно';
    return;
  }

  const lvl = aqiLevel(aqi);
  tile.dataset.level = lvl.key;
  valueEl.textContent = Math.round(aqi);
  if (extraEl) extraEl.textContent = lvl.label;

  const parts = [`EAQI ${Math.round(aqi)} — ${lvl.label}`];
  const pm25 = Number(air.pm2_5);
  const pm10 = Number(air.pm10);
  if (Number.isFinite(pm25)) parts.push(`PM2.5: ${pm25.toFixed(1)} мкг/м³`);
  if (Number.isFinite(pm10)) parts.push(`PM10: ${pm10.toFixed(1)} мкг/м³`);
  tile.title = parts.join(' · ');
}

function renderUv() {
  const tile = $('statUv');
  const valueEl = $('uvValue');
  const extraEl = $('uvExtra');
  const data = state.data;
  if (!tile || !valueEl || !data) return;

  const idx = currentHourIndex(data);
  const hourlyUv = data.hourly && data.hourly.uv_index ? Number(data.hourly.uv_index[idx]) : NaN;
  const dailyMax = data.daily && data.daily.uv_index_max ? Number(data.daily.uv_index_max[0]) : NaN;
  const rawUv = Number.isFinite(hourlyUv) ? hourlyUv : dailyMax;
  if (!Number.isFinite(rawUv)) {
    tile.dataset.level = 'unknown';
    valueEl.textContent = '—';
    if (extraEl) extraEl.textContent = 'нет данных';
    tile.title = 'УФ-индекс временно недоступен';
    return;
  }

  const shown = Math.round(rawUv);
  const lvl = uvLevel(shown);
  tile.dataset.level = lvl.key;
  valueEl.textContent = shown;
  if (extraEl) extraEl.textContent = lvl.label;
  tile.title = `Текущий УФ-индекс: ${rawUv.toFixed(1)}` +
    (Number.isFinite(dailyMax) ? ` · максимум сегодня: ${dailyMax.toFixed(1)}` : '');
}

/* ---------- render: current ---------- */
function localTimeString(timezone) {
  try {
    return new Intl.DateTimeFormat('ru-RU', {
      hour: '2-digit', minute: '2-digit', timeZone: timezone,
    }).format(new Date());
  } catch (e) {
    return new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
}

function renderCurrent() {
  const { data, place } = state;
  if (!data || !place) return;

  const cur = data.current;
  const daily = data.daily;
  const scene = sceneFor(cur.weather_code, cur.is_day === 1);
  applyScene(scene);

  $('locationName').textContent = place.name;
  const sub = [place.admin1, place.country].filter(Boolean).join(', ');
  $('locationSub').textContent = sub || 'Локация';
  $('localTime').textContent = localTimeString(data.timezone || place.timezone);

  $('currentTemp').textContent = fmtTemp(cur.temperature_2m);
  $('heroIcon').textContent = iconFor(cur.weather_code, cur.is_day === 1);
  $('weatherDesc').textContent = descFor(cur.weather_code);
  $('feelsLike').textContent = fmtTemp(cur.apparent_temperature, true);
  $('tempRange').textContent = `${fmtTemp(daily.temperature_2m_max[0], true)} / ${fmtTemp(daily.temperature_2m_min[0], true)}`;

  $('windValue').textContent = `${Math.round(cur.wind_speed_10m)} м/с`;
  $('windDir').textContent = `${compass(cur.wind_direction_10m)} · порывы ${Math.round(cur.wind_gusts_10m)} м/с`;

  const h = cur.relative_humidity_2m;
  $('humidityValue').textContent = `${h}%`;
  $('humidityExtra').textContent = h < 30 ? 'сухо' : h > 75 ? 'влажно' : 'комфортно';

  const pop = daily.precipitation_probability_max[0];
  $('precipValue').textContent = `${(cur.precipitation || 0).toFixed(1)} мм`;
  $('precipExtra').textContent = pop === null || pop === undefined ? '—' : `вероятность ${pop}%`;

  $('pressureValue').textContent = Math.round(cur.pressure_msl);
  renderUv();

  const updatedDate = state.cachedAt ? new Date(state.cachedAt) : new Date();
  $('updatedAt').textContent = 'Обновлено: ' + updatedDate.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) +
    (state.cachedAt ? ' · офлайн-копия' : '');
  state.lastUpdated = Date.now();
  renderNowcast();
}

/* ---------- render: rain nowcast ---------- */
const NOWCAST_STEP_MS = 15 * 60000;
const NOWCAST_HORIZON_MS = 180 * 60000;
const NOWCAST_DRY_MM = 0.05;
const NOWCAST_SNOW_CODES = [71, 73, 75, 77, 85, 86];

function approxWaitLabel(ms) {
  const mins = Math.max(5, Math.round(ms / 60000 / 5) * 5);
  if (mins < 60) return `${mins} мин`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m ? `${h} ч ${m} мин` : `${h} ч`;
}

function renderNowcast() {
  const box = $('nowcast');
  if (!box) return;
  const data = state.data;
  const m = data && data.minutely_15;
  if (!data || !m || !Array.isArray(m.time) || !m.time.length) {
    box.hidden = true;
    return;
  }

  const tz = data.timezone || (state.place && state.place.timezone);
  const now = nowInZone(tz);
  const precip = m.precipitation || [];
  const snow = m.snowfall || [];

  // Берём только интервалы, которые ещё не закончились.
  const future = [];
  for (let i = 0; i < m.time.length; i++) {
    const start = parseLocalIso(m.time[i]);
    if (start === null || start + NOWCAST_STEP_MS <= now) continue;
    future.push({ i, start });
  }
  if (!future.length) {
    box.hidden = true;
    return;
  }

  const isWet = (idx) => (Number(precip[idx]) || 0) >= NOWCAST_DRY_MM;
  const isSnowy = (idx) => {
    if ((Number(snow[idx]) || 0) > 0) return true;
    if (data.current && NOWCAST_SNOW_CODES.includes(data.current.weather_code)) return true;
    return false;
  };

  const horizonEnd = now + NOWCAST_HORIZON_MS;
  const nowIdx = future[0].i;
  const currentWet = isWet(nowIdx);
  const firstWet = future.find((f) => isWet(f.i)) || null;

  const ico = $('nowcastIcon');
  const title = $('nowcastTitle');
  const sub = $('nowcastSub');

  if (currentWet) {
    const snowy = isSnowy(nowIdx);
    const word = snowy ? 'снег' : 'дождь';
    let stop = null;
    for (let k = 1; k < future.length; k++) {
      if (!isWet(future[k].i)) { stop = future[k].start; break; }
    }
    box.dataset.kind = 'wet';
    box.hidden = false;
    if (ico) ico.textContent = snowy ? '❄️' : '☔';
    if (title) title.textContent = `Сейчас идёт ${word}`;
    if (sub) {
      if (stop !== null) {
        const wait = stop - now;
        sub.textContent = wait <= 5 * 60000 ? 'Скоро закончится' : `Закончится через ~${approxWaitLabel(wait)}`;
      } else {
        const last = future[future.length - 1];
        const left = last.start + NOWCAST_STEP_MS - now;
        const hoursLeft = Math.max(1, Math.floor(left / 3600000));
        sub.textContent = `Продлится ещё минимум ${hoursLeft} ч`;
      }
    }
    return;
  }

  if (firstWet && firstWet.start < horizonEnd) {
    const snowy = isSnowy(firstWet.i);
    const delay = firstWet.start - now;
    box.dataset.kind = 'upcoming';
    box.hidden = false;
    if (ico) ico.textContent = snowy ? '🌨️' : '🌧️';
    if (title) {
      const Word = snowy ? 'Снег' : 'Дождь';
      title.textContent = delay < 10 * 60000
        ? `${Word} вот-вот начнётся`
        : `${Word} начнётся через ~${approxWaitLabel(delay)}`;
    }
    if (sub) sub.textContent = `Ожидается около ${clockFromStamp(firstWet.start)}`;
    return;
  }

  // В ближайшие 3 часа сухо.
  box.dataset.kind = 'dry';
  box.hidden = false;
  if (ico) ico.textContent = '🌤️';
  if (title) title.textContent = 'В ближайшие 3 часа без осадков';
  if (sub) {
    if (firstWet) {
      const word = isSnowy(firstWet.i) ? 'снег' : 'дождь';
      sub.textContent = `Позже, около ${clockFromStamp(firstWet.start)}, возможен ${word}`;
    } else {
      sub.textContent = 'Зонт на ближайшие 3 часа не нужен';
    }
  }
}

/* ---------- render: hourly ---------- */
function currentHourIndex(data) {
  const hourStart = (data.current.time || '').slice(0, 13) + ':00';
  const idx = data.hourly.time.indexOf(hourStart);
  if (idx >= 0) return idx;
  const now = Date.now();
  let best = 0;
  for (let i = 0; i < data.hourly.time.length; i++) {
    if (new Date(data.hourly.time[i]).getTime() >= now - 3600e3) { best = i; break; }
  }
  return best;
}

function renderHourly() {
  const data = state.data;
  if (!data) return;
  const start = currentHourIndex(data);
  const items = [];
  for (let i = start; i < Math.min(start + 24, data.hourly.time.length); i++) {
    items.push(i);
  }

  $('hourlyScroll').innerHTML = items.map((i, n) => {
    const t = data.hourly.time[i];
    const isNow = n === 0;
    const temp = fmtTemp(isNow ? data.current.temperature_2m : data.hourly.temperature_2m[i], true);
    const code = isNow ? data.current.weather_code : data.hourly.weather_code[i];
    const isDay = isNow ? data.current.is_day === 1 : data.hourly.is_day[i] === 1;
    const pop = data.hourly.precipitation_probability[i];
    const label = isNow ? 'Сейчас' : fmtHour(t);
    const popText = pop && pop >= 15 ? `💧 ${pop}%` : '';
    return `<div class="hour${isNow ? ' now' : ''}">
      <span class="hour-time">${label}</span>
      <span class="hour-ico">${iconFor(code, isDay)}</span>
      <span class="hour-temp">${temp}</span>
      <span class="hour-pop">${popText}</span>
    </div>`;
  }).join('');
}

/* ---------- render: weekly ---------- */
function renderWeekly() {
  const data = state.data;
  if (!data) return;
  const d = data.daily;
  const n = d.time.length;
  let weekMin = Infinity;
  let weekMax = -Infinity;
  for (let i = 0; i < n; i++) {
    weekMin = Math.min(weekMin, d.temperature_2m_min[i]);
    weekMax = Math.max(weekMax, d.temperature_2m_max[i]);
  }
  const span = Math.max(1, weekMax - weekMin);

  $('weeklyList').innerHTML = d.time.map((date, i) => {
    const max = d.temperature_2m_max[i];
    const min = d.temperature_2m_min[i];
    const left = ((min - weekMin) / span) * 100;
    const right = 100 - ((max - weekMin) / span) * 100;
    const pop = d.precipitation_probability_max[i];
    const code = d.weather_code[i];
    return `<div class="day-row${i === 0 ? ' today' : ''}">
      <div>
        <div class="day-name">${dayName(date, i)}</div>
        <div class="day-date">${dayShort(date)}</div>
      </div>
      <div class="day-ico">${iconFor(code, true)}</div>
      <div class="day-bar"><span style="left:${clamp(left, 0, 100)}%;right:${clamp(right, 0, 100)}%"></span></div>
      <div class="day-temps">
        <span class="day-max">${fmtTemp(max, true)}</span>
        <span class="day-min">${fmtTemp(min, true)}</span>
      </div>
    </div>`;
  }).join('');

  const pops = d.precipitation_probability_max.filter((v) => typeof v === 'number');
  const weekPop = pops.length ? Math.max(...pops) : 0;
  $('weeklyBadge').textContent = weekPop >= 40 ? `осадки до ${weekPop}%` : 'сухая неделя';
}

/* ---------- render: outfit ---------- */
function renderOutfit() {
  const data = state.data;
  if (!data) return;
  const cur = data.current;
  const feels = cur.apparent_temperature;
  const pop = data.daily.precipitation_probability_max[0] || 0;
  const wind = cur.wind_speed_10m;
  const uv = data.daily.uv_index_max[0] || 0;
  const rainy = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82, 95, 96, 99].includes(cur.weather_code);
  const snowy = [71, 73, 75, 77, 85, 86].includes(cur.weather_code);

  let emoji = '🧥';
  let title = '';
  let text = '';
  const extras = [];

  if (feels <= -15) {
    emoji = '🧊';
    title = 'Арктический режим';
    text = 'Очень холодно. Многослойная одежда обязательна: термобельё, пуховик, тёплые штаны и непродуваемая обувь.';
    extras.push('Пуховик', 'Термобельё', 'Шапка и шарф', 'Перчатки');
  } else if (feels <= -5) {
    emoji = '🧥';
    title = 'Зимний комплект';
    text = 'Морозно. Наденьте зимнюю куртку, свитер и утеплённые ботинки, не забудьте шапку и перчатки.';
    extras.push('Зимняя куртка', 'Свитер', 'Шапка', 'Перчатки');
  } else if (feels <= 3) {
    emoji = '🧣';
    title = 'Около нуля';
    text = 'Прохладно. Пальто или утеплённая куртка, шарф и закрытая обувь сделают прогулку комфортной.';
    extras.push('Пальто', 'Шарф', 'Ботинки');
  } else if (feels <= 10) {
    emoji = '🧥';
    title = 'Демисезон';
    text = 'Свежо. Хорошо подойдёт куртка или тренч, лёгкий свитер и джинсы.';
    extras.push('Куртка', 'Свитер', 'Джинсы');
  } else if (feels <= 16) {
    emoji = '🧶';
    title = 'Лёгкая куртка';
    text = 'Умеренно. Худи или кардиган плюс ветровка — оптимальный выбор на день.';
    extras.push('Худи', 'Ветровка', 'Кроссовки');
  } else if (feels <= 22) {
    emoji = '👕';
    title = 'Комфортная погода';
    text = 'Тепло и приятно. Футболка или лонгслив, лёгкие брюки — и можно гулять подольше.';
    extras.push('Футболка', 'Лёгкие брюки');
  } else if (feels <= 28) {
    emoji = '😎';
    title = 'Летний образ';
    text = 'Жарко. Выбирайте дышащие ткани, светлые цвета и не забывайте про воду.';
    extras.push('Футболка', 'Шорты', 'Панама');
  } else {
    emoji = '🩳';
    title = 'Пекло';
    text = 'Очень жарко. Минимум слоёв, свободный крой и головной убор. Лучше быть в тени с 12 до 16 часов.';
    extras.push('Шорты', 'Сандалии', 'Головной убор', 'Вода');
  }

  if (rainy || pop >= 55) extras.push('Зонт');
  if (snowy) extras.push('Тёплая обувь');
  if (wind >= 8) extras.push('Ветрозащита');
  if (uv >= 6 && cur.is_day === 1) extras.push('Солнцезащитные очки');

  if (rainy) text += ' Возьмите зонт или дождевик.';
  else if (pop >= 40) text += ' Возможны осадки — зонт не помешает.';
  if (wind >= 10) text += ' Сильный ветер: выбирайте вещи поплотнее.';

  $('outfitEmoji').textContent = emoji;
  $('outfitTitle').textContent = title;
  $('outfitText').textContent = text;
  $('outfitBadge').textContent = `ощущается ${fmtTemp(feels, true)}`;
  $('outfitList').innerHTML = extras.map((e) => `<li>${e}</li>`).join('');
}

/* ---------- render: best walk window ---------- */
const WALK_MAX_HOURS = 12;
const WALK_RAIN_CODES = [51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82];
const WALK_SNOW_CODES = [71, 73, 75, 77, 85, 86];
const WALK_STORM_CODES = [95, 96, 99];

// Штраф за час прогулки: 0 — идеально, чем больше, тем хуже.
function walkHourInfo(data, i) {
  const h = data.hourly;
  const feels = Number(h.apparent_temperature[i]);
  const code = h.weather_code[i];
  if (!Number.isFinite(feels) || typeof code !== 'number') return null;

  const pop = Number(h.precipitation_probability[i]) || 0;
  const wind = Number(h.wind_speed_10m[i]) || 0;
  const gustRaw = h.wind_gusts_10m ? Number(h.wind_gusts_10m[i]) : wind;
  const gust = Number.isFinite(gustRaw) ? gustRaw : wind;
  const uvRaw = h.uv_index ? Number(h.uv_index[i]) : 0;
  const uv = Number.isFinite(uvRaw) ? uvRaw : 0;
  const isDay = h.is_day[i] === 1;

  let penalty = 0;
  // Комфортная ощущаемая температура — примерно 15…24 °C.
  if (feels < 15) penalty += (15 - feels) * 2.4;
  else if (feels > 24) penalty += (feels - 24) * 2.4;
  // Осадки: вероятность + характер погоды по коду WMO.
  penalty += pop * 0.45;
  if (WALK_STORM_CODES.includes(code)) penalty += 55;
  else if (WALK_RAIN_CODES.includes(code)) penalty += 24;
  else if (WALK_SNOW_CODES.includes(code)) penalty += 20;
  else if (code === 45 || code === 48) penalty += 14;
  else if (code === 3) penalty += 3;
  // Ветер, порывы и слишком высокий УФ.
  if (wind > 5) penalty += (wind - 5) * 5;
  if (gust > 11) penalty += (gust - 11) * 2;
  if (uv > 6) penalty += (uv - 6) * 4;
  if (!isDay) penalty += 3;

  return { penalty, feels, pop, wind, code };
}

function renderWalkWindow() {
  const root = $('walkBest');
  if (!root) return;
  const data = state.data;
  if (!data || !data.hourly || !Array.isArray(data.hourly.time)) {
    root.hidden = true;
    return;
  }

  const h = data.hourly;
  const start = currentHourIndex(data);
  const hours = [];
  for (let k = 0; k <= WALK_MAX_HOURS && start + k < h.time.length; k++) {
    const info = walkHourInfo(data, start + k);
    const stamp = parseLocalIso(h.time[start + k]);
    if (!info || stamp === null) continue;
    hours.push(Object.assign({ stamp }, info));
  }
  if (hours.length < 2) {
    root.hidden = true;
    return;
  }

  // Ищем лучшее окно длиной 2–4 часа: важен и средний балл, и самый плохой час.
  let best = null;
  const maxLen = Math.min(4, hours.length);
  for (let len = 2; len <= maxLen; len++) {
    for (let a = 0; a + len <= hours.length; a++) {
      let sum = 0;
      let worst = -Infinity;
      for (let j = a; j < a + len; j++) {
        sum += hours[j].penalty;
        if (hours[j].penalty > worst) worst = hours[j].penalty;
      }
      const avg = sum / len;
      const cost = avg + worst * 0.25;
      if (!best || cost < best.cost - 0.01 || (Math.abs(cost - best.cost) <= 0.01 && len > best.len)) {
        best = { a, len, avg, cost };
      }
    }
  }
  if (!best) {
    root.hidden = true;
    return;
  }

  const win = hours.slice(best.a, best.a + best.len);
  const isNow = best.a === 0;
  const fmtClock = (stamp) => {
    const d = new Date(stamp);
    return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
  };
  const endStamp = win[win.length - 1].stamp + 3600000;
  const range = isNow
    ? `сейчас – ${fmtClock(endStamp)}`
    : `${fmtClock(win[0].stamp)}–${fmtClock(endStamp)}`;

  const avgOf = (pick) => win.reduce((s, x) => s + pick(x), 0) / win.length;
  const feelsAvg = avgOf((x) => x.feels);
  const windAvg = avgOf((x) => x.wind);
  const popMax = Math.max(...win.map((x) => x.pop));
  const wetCode = win.some((x) =>
    WALK_RAIN_CODES.includes(x.code) || WALK_SNOW_CODES.includes(x.code) || WALK_STORM_CODES.includes(x.code));

  let precipText = 'без осадков';
  if (wetCode || popMax >= 55) precipText = `возможны осадки\u00A0(${Math.round(popMax)}%)`;
  else if (popMax >= 25) precipText = `риск осадков\u00A0(${Math.round(popMax)}%)`;

  const timeEl = $('walkBestTime');
  const noteEl = $('walkBestNote');
  if (timeEl) timeEl.textContent = range;
  if (noteEl) {
    noteEl.textContent = `${precipText} · ощущается ${fmtTemp(Math.round(feelsAvg), true)} · ветер ${Math.round(windAvg)}\u00A0м/с`;
  }
  root.dataset.quality = best.avg <= 16 ? 'good' : best.avg <= 32 ? 'ok' : 'hard';
  root.title = `Окно рассчитано по ощущаемой температуре, ветру, вероятности осадков и УФ-индексу на ближайшие ${WALK_MAX_HOURS} часов.`;
  root.hidden = false;
}

/* ---------- chart ---------- */
const chartState = { pts: [], xs: [], hover: -1, w: 0, h: 0, dpr: 1 };

function chartSeries() {
  const data = state.data;
  if (!data) return [];
  const start = currentHourIndex(data);
  const total = data.hourly.time.length - start;
  const count = state.range === 24 ? Math.min(24, total) : Math.min(168, total);
  const pts = [];
  for (let i = 0; i < count; i++) {
    const idx = start + i;
    const c = i === 0 ? data.current.temperature_2m : data.hourly.temperature_2m[idx];
    pts.push({
      v: state.units === 'f' ? c * 9 / 5 + 32 : c,
      t: data.hourly.time[idx],
      code: data.hourly.weather_code[idx],
      isDay: data.hourly.is_day[idx] === 1,
    });
  }
  return pts;
}

function chartLabel(iso, index, range) {
  if (index === 0) return 'Сейчас';
  const d = new Date(iso);
  if (range === 24) {
    return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' });
}

function drawChart() {
  const canvas = $('tempChart');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(280, rect.width);
  const h = 220;
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const pts = chartSeries();
  chartState.pts = pts;
  if (!pts.length) return;

  const pad = { l: 40, r: 18, t: 26, b: 30 };
  const innerW = w - pad.l - pad.r;
  const innerH = h - pad.t - pad.b;

  let min = Math.min(...pts.map((p) => p.v));
  let max = Math.max(...pts.map((p) => p.v));
  if (max - min < 2) { max += 1; min -= 1; }
  const padY = (max - min) * 0.18;
  min -= padY;
  max += padY;

  const xFor = (i) => pad.l + (pts.length === 1 ? innerW / 2 : (i / (pts.length - 1)) * innerW);
  const yFor = (v) => pad.t + innerH - ((v - min) / (max - min)) * innerH;
  chartState.xs = pts.map((_, i) => xFor(i));
  chartState.pad = pad;

  const light = document.body.classList.contains('light');
  const gridColor = light ? 'rgba(14,26,43,.12)' : 'rgba(255,255,255,.13)';
  const labelColor = light ? 'rgba(14,26,43,.55)' : 'rgba(244,247,255,.5)';

  // grid + y labels
  ctx.font = '600 11px Manrope, sans-serif';
  ctx.textBaseline = 'middle';
  const rows = 3;
  for (let r = 0; r <= rows; r++) {
    const v = min + ((max - min) * r) / rows;
    const y = yFor(v);
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(w - pad.r, y);
    ctx.stroke();
    ctx.fillStyle = labelColor;
    ctx.textAlign = 'right';
    ctx.fillText(Math.round(v) + '°', pad.l - 8, y);
  }

  // x labels
  ctx.textAlign = 'center';
  ctx.fillStyle = labelColor;
  const step = state.range === 24 ? 4 : 24;
  let lastLabelX = -Infinity;
  pts.forEach((p, i) => {
    let show;
    if (state.range === 24) {
      show = i === 0 || i % step === 0 || (i === pts.length - 1 && i % step >= 2);
    } else {
      show = i === 0 || new Date(p.t).getHours() === 0;
    }
    if (!show) return;
    const lx = xFor(i);
    if (lx - lastLabelX < 66) return;
    lastLabelX = lx;
    ctx.fillText(chartLabel(p.t, i, state.range), lx, h - 12);
  });

  // smooth path
  const path = new Path2D();
  path.moveTo(xFor(0), yFor(pts[0].v));
  for (let i = 1; i < pts.length; i++) {
    const x0 = xFor(i - 1);
    const y0 = yFor(pts[i - 1].v);
    const x1 = xFor(i);
    const y1 = yFor(pts[i].v);
    const cx = (x0 + x1) / 2;
    path.bezierCurveTo(cx, y0, cx, y1, x1, y1);
  }

  // area fill
  const area = new Path2D(path);
  area.lineTo(xFor(pts.length - 1), pad.t + innerH);
  area.lineTo(xFor(0), pad.t + innerH);
  area.closePath();
  const fillGrad = ctx.createLinearGradient(0, pad.t, 0, pad.t + innerH);
  fillGrad.addColorStop(0, 'rgba(120,200,255,.42)');
  fillGrad.addColorStop(0.6, 'rgba(120,200,255,.12)');
  fillGrad.addColorStop(1, 'rgba(120,200,255,0)');
  ctx.fillStyle = fillGrad;
  ctx.fill(area);

  // line
  const lineGrad = ctx.createLinearGradient(pad.l, 0, w - pad.r, 0);
  lineGrad.addColorStop(0, '#6ec1ff');
  lineGrad.addColorStop(0.55, '#9ad9ff');
  lineGrad.addColorStop(1, '#ffd166');
  ctx.strokeStyle = lineGrad;
  ctx.lineWidth = 3;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.shadowColor = 'rgba(110,193,255,.5)';
  ctx.shadowBlur = 12;
  ctx.stroke(path);
  ctx.shadowBlur = 0;

  // points
  pts.forEach((p, i) => {
    const x = xFor(i);
    const y = yFor(p.v);
    const active = i === chartState.hover;
    ctx.beginPath();
    ctx.arc(x, y, active ? 6 : 3, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#ffffff' : 'rgba(255,255,255,.85)';
    ctx.fill();
    if (active) {
      ctx.beginPath();
      ctx.arc(x, y, 11, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(110,193,255,.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, pad.t);
      ctx.lineTo(x, pad.t + innerH);
      ctx.strokeStyle = 'rgba(110,193,255,.45)';
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  });

  // hover guide label
  if (chartState.hover >= 0 && pts[chartState.hover]) {
    const p = pts[chartState.hover];
    const label = `${chartLabel(p.t, chartState.hover, state.range)} · ${Math.round(p.v)}°`;
    ctx.font = '700 12px Manrope, sans-serif';
    const tw = ctx.measureText(label).width + 20;
    const tx = clamp(xFor(chartState.hover), pad.l + tw / 2, w - pad.r - tw / 2);
    const ty = 12;
    ctx.fillStyle = light ? 'rgba(255,255,255,.92)' : 'rgba(10,16,30,.88)';
    ctx.beginPath();
    ctx.roundRect ? ctx.roundRect(tx - tw / 2, ty - 10, tw, 24, 12) : ctx.rect(tx - tw / 2, ty - 10, tw, 24);
    ctx.fill();
    ctx.fillStyle = light ? '#0e1a2b' : '#eef4ff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, tx, ty + 2);
  }
}

/* ---------- radar ---------- */
// LibreWXR — RainViewer-совместимый публичный API: максимум zoom 12 и глобальные
// наблюдаемые осадки (NOAA RRQPE), включая Россию. RainViewer оставлен резервом:
// с 2026 года его бесплатные плитки ограничены zoom 7 и не покрывают Россию.
const RADAR_SOURCES = [
  {
    name: 'LibreWXR',
    api: 'https://api.librewxr.net/public/weather-maps.json',
    maxNativeZoom: 12,
    attribution: 'Radar data &copy; <a href="https://librewxr.net/" target="_blank" rel="noopener">LibreWXR</a>',
  },
  {
    name: 'RainViewer',
    api: 'https://api.rainviewer.com/public/weather-maps.json',
    maxNativeZoom: 7,
    attribution: '&copy; <a href="https://www.rainviewer.com/" target="_blank" rel="noopener">RainViewer</a>',
  },
];
const RADAR_COLOR = 2;
const RADAR_FRAME_MS = 650;
const RADAR_PAUSE_MS = 1400;
const RADAR_REFRESH_MS = 5 * 60 * 1000;
const RADAR_RETRY_MS = 60 * 1000;

const radarState = {
  map: null,
  layer: null,
  marker: null,
  host: '',
  sourceName: '',
  frames: [],
  pastCount: 0,
  index: 0,
  timer: null,
  playing: false,
  visible: true,
  focused: true,
  ready: false,
  loading: false,
  lastFetchAt: 0,
  lastPlaceKey: '',
};

function prefersReducedMotion() {
  return !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
}

function radarTileUrl(path) {
  return `${radarState.host}${path}/256/{z}/{x}/{y}/${RADAR_COLOR}/1_1.png`;
}

function radarFrameLabel(unix, forecast) {
  const hm = new Date(unix * 1000).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  if (forecast) {
    const ahead = Math.max(0, Math.round((unix * 1000 - Date.now()) / 60000));
    return ahead <= 1 ? `${hm} · прогноз` : `${hm} · прогноз +${ahead} мин`;
  }
  const diff = Math.max(0, Math.round((Date.now() - unix * 1000) / 60000));
  let rel;
  if (diff < 2) rel = 'сейчас';
  else if (diff < 60) rel = `−${diff} мин`;
  else {
    const h = Math.floor(diff / 60);
    const m = diff % 60;
    rel = m ? `−${h} ч ${m} мин` : `−${h} ч`;
  }
  return `${hm} · ${rel}`;
}

function renderRadarPlayButton() {
  const playing = !!radarState.playing;
  const btn = $('radarPlay');
  if (!btn) return;
  btn.textContent = playing ? '⏸' : '▶';
  btn.title = playing ? 'Пауза' : 'Запустить анимацию';
  btn.setAttribute('aria-label', btn.title);
  btn.setAttribute('aria-pressed', playing ? 'true' : 'false');
}

function scheduleRadarTick(delay) {
  clearTimeout(radarState.timer);
  radarState.timer = setTimeout(() => {
    radarState.timer = null;
    const frames = radarState.frames;
    if (!radarState.playing || !radarState.ready || frames.length < 2) {
      radarState.playing = false;
      renderRadarPlayButton();
      return;
    }
    // Не крутим анимацию, пока карта вне экрана или вкладка скрыта.
    if (!radarState.visible || document.hidden) {
      renderRadarPlayButton();
      return;
    }
    const n = frames.length;
    const next = (radarState.index + 1) % n;
    showRadarFrame(next);
    // Короткая пауза на первом прогнозном кадре, последнем кадре и при
    // переходе от прогноза обратно к самому старому кадру истории.
    const boundary = next === 0 || next === radarState.pastCount || next === n - 1;
    scheduleRadarTick(boundary ? RADAR_PAUSE_MS : RADAR_FRAME_MS);
  }, delay);
}

function syncRadarPlayback() {
  const canPlay = radarState.playing && radarState.ready && radarState.frames.length > 1
    && radarState.visible && radarState.focused && !document.hidden;
  if (canPlay) {
    if (!radarState.timer) scheduleRadarTick(RADAR_FRAME_MS);
  } else if (radarState.timer) {
    clearTimeout(radarState.timer);
    radarState.timer = null;
  }
}

function setRadarPlaying(on) {
  radarState.playing = !!(on && radarState.ready && radarState.frames.length > 1);
  if (radarState.playing) {
    syncRadarPlayback();
  } else {
    clearTimeout(radarState.timer);
    radarState.timer = null;
  }
  renderRadarPlayButton();
}

function showRadarFrame(i) {
  const frames = radarState.frames;
  if (!frames.length) return;
  const n = frames.length;
  radarState.index = ((Math.round(i) % n) + n) % n;
  const frame = frames[radarState.index];
  const forecast = radarState.pastCount > 0 && radarState.index >= radarState.pastCount;
  if (radarState.layer) {
    const url = radarTileUrl(frame.path);
    if (radarState.layer._url !== url) radarState.layer.setUrl(url);
  }
  const range = $('radarRange');
  if (range) range.value = String(radarState.index);
  const timeEl = $('radarTime');
  if (timeEl) {
    timeEl.textContent = radarFrameLabel(frame.time, forecast);
    timeEl.classList.toggle('forecast', forecast);
  }
}

function radarFail(message) {
  // Ошибку показываем только если рабочих данных ещё нет; при неудачном
  // обновлении оставляем на карте последний успешный кадр.
  if (radarState.ready) return;
  setRadarPlaying(false);
  const err = $('radarError');
  if (err) {
    err.textContent = message;
    err.hidden = false;
  }
  const badge = $('radarBadge');
  if (badge) badge.textContent = 'недоступен';
  const play = $('radarPlay');
  const range = $('radarRange');
  if (play) play.disabled = true;
  if (range) range.disabled = true;
}

async function fetchRadarSource(source) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeout = ctrl ? setTimeout(() => ctrl.abort(), 9000) : null;
  try {
    const res = await fetch(source.api, {
      cache: 'no-store',
      signal: ctrl ? ctrl.signal : undefined,
    });
    if (!res.ok) throw new Error(`${source.name} ${res.status}`);
    const json = await res.json();
    const past = json && json.radar && Array.isArray(json.radar.past)
      ? json.radar.past.filter((f) => f && f.path && typeof f.time === 'number')
      : [];
    if (!json || !json.host || !past.length) throw new Error(`${source.name}: empty radar data`);
    const rawNowcast = json.radar && Array.isArray(json.radar.nowcast)
      ? json.radar.nowcast.filter((f) => f && f.path && typeof f.time === 'number')
      : [];
    const lastPast = past[past.length - 1].time;
    const nowcast = rawNowcast.filter((f) => f.time > lastPast);
    return { json, past, nowcast };
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}

function applyRadarSource(source, json, past, nowcast) {
  const map = radarState.map;
  if (!map) return;
  const host = String(json.host).replace(/\/$/, '');
  const frames = past.concat(nowcast);
  const pastCount = past.length;

  const wasReady = radarState.ready;
  const wasPlaying = radarState.playing;
  const prevFrames = radarState.frames;
  const prevIndex = radarState.index;
  const prevTs = prevFrames[prevIndex] ? prevFrames[prevIndex].time : null;
  const wasAtLatest = prevIndex >= Math.max(0, radarState.pastCount - 1);
  const sourceChanged = !radarState.layer || radarState.host !== host || radarState.sourceName !== source.name;

  // При обновлении: если идёт анимация или пользователь был на «сейчас»,
  // остаёмся на самом свежем наблюдении; если открыт старый кадр — держим его.
  let idx;
  if (!wasReady || wasPlaying || wasAtLatest) {
    idx = pastCount - 1;
  } else {
    const found = prevTs == null ? -1 : frames.findIndex((f) => f.time === prevTs);
    idx = found >= 0 ? found : pastCount - 1;
  }

  if (radarState.timer) {
    clearTimeout(radarState.timer);
    radarState.timer = null;
  }

  radarState.host = host;
  radarState.sourceName = source.name;
  radarState.frames = frames;
  radarState.pastCount = pastCount;
  radarState.ready = true;

  if (sourceChanged) {
    if (radarState.layer) map.removeLayer(radarState.layer);
    radarState.layer = L.tileLayer(radarTileUrl(frames[idx].path), {
      tileSize: 256,
      opacity: 0.82,
      zIndex: 5,
      maxNativeZoom: source.maxNativeZoom,
      attribution: source.attribution,
    }).addTo(map);
  }

  const err = $('radarError');
  if (err) err.hidden = true;
  const range = $('radarRange');
  if (range) {
    range.min = '0';
    range.max = String(frames.length - 1);
    range.disabled = frames.length < 2;
  }
  const play = $('radarPlay');
  if (play) play.disabled = frames.length < 2;
  const badge = $('radarBadge');
  if (badge) badge.textContent = nowcast.length ? '2 ч + прогноз' : 'за 2 часа';

  showRadarFrame(idx);

  if (!wasReady) {
    // Сразу показываем самый свежий кадр, а анимацию (история → прогноз)
    // запускаем только при отсутствии reduced-motion и когда карта видна.
    if (!prefersReducedMotion() && frames.length > 1) setRadarPlaying(true);
    else { radarState.playing = false; renderRadarPlayButton(); }
  } else if (wasPlaying) {
    setRadarPlaying(true);
  } else {
    radarState.playing = false;
    renderRadarPlayButton();
  }
}

async function loadRadarFrames() {
  if (radarState.loading) return;
  radarState.loading = true;
  radarState.lastFetchAt = Date.now();
  let lastErr = null;
  try {
    for (const source of RADAR_SOURCES) {
      try {
        const { json, past, nowcast } = await fetchRadarSource(source);
        if (!radarState.map) return;
        applyRadarSource(source, json, past, nowcast);
        return;
      } catch (err) {
        lastErr = err;
        console.warn(`Radar source failed: ${source.name}`, err);
      }
    }
    console.error(lastErr);
    radarFail('Не удалось загрузить данные радара. Попробуйте позже.');
  } finally {
    radarState.loading = false;
  }
}

function refreshRadarFrames() {
  if (radarState.loading) return;
  const elapsed = Date.now() - radarState.lastFetchAt;
  const wait = radarState.ready ? RADAR_REFRESH_MS : RADAR_RETRY_MS;
  if (elapsed < wait) return;
  loadRadarFrames();
}

function setRadarPlace(place) {
  if (!place || !radarState.map) return;
  const key = placeKey(place);
  if (!key || key === radarState.lastPlaceKey) return;
  const lat = Number(place.latitude);
  const lng = Number(place.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
  radarState.lastPlaceKey = key;
  const ll = [lat, lng];
  radarState.map.setView(ll, radarState.map.getZoom() || 7, { animate: !prefersReducedMotion() });
  if (radarState.marker) {
    radarState.marker.setLatLng(ll);
    radarState.marker.bindTooltip(place.name, { direction: 'top', offset: [0, -10] });
  }
}

function initRadarMap() {
  const el = $('radarMap');
  if (!el) return;
  if (typeof L === 'undefined') {
    radarFail('Не удалось загрузить библиотеку карты.');
    return;
  }
  try {
    radarState.map = L.map(el, {
      center: [DEFAULT_PLACE.latitude, DEFAULT_PLACE.longitude],
      zoom: 7,
      minZoom: 3,
      maxZoom: 11,
      zoomControl: true,
      scrollWheelZoom: false,
      attributionControl: false,
      zoomAnimation: !prefersReducedMotion(),
      fadeAnimation: !prefersReducedMotion(),
    });
    L.control.attribution({ prefix: false }).addTo(radarState.map);
    // Esri World Dark Gray Canvas — тёмная подложка без API-ключа
    // (CartoDB Dark Matter теперь отдаёт плитки только с ключом).
    L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
      zIndex: 1,
      attribution: 'Tiles &copy; <a href="https://www.esri.com/" target="_blank" rel="noopener">Esri</a> &mdash; Esri, DeLorme, NAVTEQ',
    }).addTo(radarState.map);
    L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Reference/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 16,
      zIndex: 2,
    }).addTo(radarState.map);
    radarState.marker = L.circleMarker([DEFAULT_PLACE.latitude, DEFAULT_PLACE.longitude], {
      radius: 7,
      color: '#ffffff',
      weight: 2,
      fillColor: '#8fd3ff',
      fillOpacity: 1,
      opacity: 0.95,
    }).addTo(radarState.map);

    // Контейнер карты может менять размер (адаптивная вёрстка, скроллбар,
    // загрузка шрифтов) без события window.resize — следим за ним напрямую,
    // иначе плитки Leaflet остаются от старого размера и «съезжают».
    if (typeof ResizeObserver !== 'undefined') {
      let resizeRaf = 0;
      const ro = new ResizeObserver(() => {
        if (resizeRaf) cancelAnimationFrame(resizeRaf);
        resizeRaf = requestAnimationFrame(() => {
          resizeRaf = 0;
          if (radarState.map) radarState.map.invalidateSize({ pan: false });
        });
      });
      ro.observe(el);
    }
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (radarState.map) radarState.map.invalidateSize({ pan: false });
      });
    }
  } catch (err) {
    console.error(err);
    radarFail('Не удалось инициализировать карту.');
    return;
  }

  $('radarPlay').addEventListener('click', () => setRadarPlaying(!radarState.playing));
  $('radarRange').addEventListener('input', (e) => {
    setRadarPlaying(false);
    showRadarFrame(Number(e.target.value));
  });

  // Анимация радара идёт только когда карточка на экране.
  if (typeof IntersectionObserver !== 'undefined') {
    const radarCard = el.closest('.card-radar') || el;
    const radarIO = new IntersectionObserver((entries) => {
      radarState.visible = entries[entries.length - 1].isIntersecting;
      syncRadarPlayback();
    }, { rootMargin: '100px 0px' });
    radarIO.observe(radarCard);
  }

  radarState.focused = document.hasFocus();
  window.addEventListener('focus', () => {
    radarState.focused = true;
    syncRadarPlayback();
  });
  window.addEventListener('blur', () => {
    radarState.focused = false;
    syncRadarPlayback();
  });

  loadRadarFrames();
  // Метаданные радара обновляем каждые 5 минут (и сразу при возврате на
  // вкладку), чтобы карта не «застывала» на кадрах двухчасовой давности.
  setInterval(refreshRadarFrames, 60 * 1000);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshRadarFrames();
    syncRadarPlayback();
  });
  window.addEventListener('online', refreshRadarFrames);
}

// Когда окно приложения не в фокусе (например, пользователь смотрит видео в
// другом окне), полностью останавливаем декоративные анимации — они не
// нагружают видеокарту и не мешают другим приложениям.
function initActivityPause() {
  const sync = () => {
    const idle = document.hidden || !document.hasFocus();
    document.body.classList.toggle('is-idle', idle);
  };
  window.addEventListener('focus', sync);
  window.addEventListener('blur', sync);
  document.addEventListener('visibilitychange', sync);
  sync();
}

function initSkyVisibility() {
  const card = $('skyCard');
  if (!card || typeof IntersectionObserver === 'undefined') return;
  const io = new IntersectionObserver((entries) => {
    card.classList.toggle('is-paused', !entries[entries.length - 1].isIntersecting);
  }, { rootMargin: '80px 0px' });
  io.observe(card);
}

/* ---------- sun & moon ---------- */
const SKY_ARC = { cx: 280, cy: 212, r: 190 };
const MOON_SYNODIC = 29.530588853;
const DAY_MS = 86400000;

function parseLocalIso(iso) {
  if (!iso) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso);
  if (!m) return null;
  return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

// Текущее время места в виде «псевдо-UTC»: те же числа, что на местных часах,
// чтобы сравнивать их с ISO-строками Open-Meteo без смещения.
function nowInZone(timezone) {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone || 'UTC',
      hourCycle: 'h23',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date());
    const get = (type) => Number((parts.find((p) => p.type === type) || {}).value);
    return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second'));
  } catch (e) {
    return Date.now();
  }
}

function clockFromStamp(stamp) {
  if (stamp === null || stamp === undefined || Number.isNaN(stamp)) return '--:--';
  const d = new Date(stamp);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
}

function durationLabel(ms) {
  if (!Number.isFinite(ms)) return '--';
  const total = Math.max(0, Math.round(ms / 60000));
  const h = Math.floor(total / 60);
  const m = total % 60;
  return h ? `${h} ч ${m} мин` : `${m} мин`;
}

function skyPoint(progress) {
  const angle = Math.PI * (1 - clamp(progress, 0, 1));
  return {
    x: SKY_ARC.cx + SKY_ARC.r * Math.cos(angle),
    y: SKY_ARC.cy - SKY_ARC.r * Math.sin(angle),
  };
}

function moonPhaseInfo(stamp) {
  const known = Date.UTC(2000, 0, 6, 18, 14); // известное новолуние
  let age = ((stamp - known) / DAY_MS) % MOON_SYNODIC;
  if (age < 0) age += MOON_SYNODIC;
  const phase = age / MOON_SYNODIC;
  const illumination = Math.round((1 - Math.cos(2 * Math.PI * phase)) / 2 * 100);
  const emojis = ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'];
  const names = ['новолуние', 'молодая луна', 'первая четверть', 'растущая луна', 'полнолуние', 'убывающая луна', 'последняя четверть', 'старая луна'];
  const idx = Math.round(phase * 8) % 8;
  return { emoji: emojis[idx], name: names[idx], illumination };
}

function renderSunMoon() {
  const card = $('skyCard');
  if (!card) return;
  const data = state.data;
  if (!data || !data.daily) return;

  const sunrise = (data.daily.sunrise || []).map(parseLocalIso);
  const sunset = (data.daily.sunset || []).map(parseLocalIso);
  const now = nowInZone(data.timezone || (state.place && state.place.timezone));

  const todayRise = sunrise[0] !== undefined ? sunrise[0] : null;
  const todaySet = sunset[0] !== undefined ? sunset[0] : null;
  const tomorrowRise = sunrise[1] !== undefined ? sunrise[1] : null;

  const dayLength = todayRise !== null && todaySet !== null && todaySet > todayRise
    ? todaySet - todayRise
    : null;

  let mode = 'day';
  let start = null;
  let end = null;

  if (todayRise !== null && todaySet !== null && now >= todayRise && now < todaySet) {
    mode = 'day';
    start = todayRise;
    end = todaySet;
  } else if (todaySet !== null && now >= todaySet) {
    // После заката ждём ближайший рассвет (завтрашний из прогноза).
    mode = 'night';
    start = todaySet;
    end = tomorrowRise !== null && tomorrowRise > todaySet ? tomorrowRise : todaySet + DAY_MS;
  } else if (todayRise !== null && now < todayRise) {
    // До рассвета: ночь началась вчерашним закатом.
    mode = 'night';
    start = todaySet !== null ? todaySet - DAY_MS : null;
    end = todayRise;
  }

  const hasSpan = start !== null && end !== null && end > start;
  const progress = hasSpan ? clamp((now - start) / (end - start), 0, 1) : 0;
  const night = mode === 'night';
  const remaining = end !== null ? end - now : null;

  card.classList.toggle('is-night', night);
  card.classList.toggle('is-soon', remaining !== null && remaining > 0 && remaining < 3600000);

  $('skyBadge').textContent = hasSpan ? (night ? 'ночь' : 'световой день') : 'нет данных';

  $('skyStartLabel').textContent = night ? 'закат' : 'рассвет';
  $('skyEndLabel').textContent = night ? 'рассвет' : 'закат';
  $('skyStartIcon').textContent = night ? '🌇' : '🌅';
  $('skyEndIcon').textContent = night ? '🌅' : '🌇';
  $('skyStartTime').textContent = clockFromStamp(start);
  $('skyEndTime').textContent = clockFromStamp(end);

  $('skyNextLabel').textContent = night ? 'До рассвета' : 'До заката';
  $('skyCountdown').textContent = remaining !== null ? durationLabel(remaining) : '—';

  const note = $('skyProgressNote');
  if (hasSpan) {
    const pct = Math.round(progress * 100);
    note.textContent = night
      ? `Луна прошла ${pct}% ночи`
      : `Солнце прошло ${pct}% дня`;
  } else {
    note.textContent = 'Нет данных о времени солнца';
  }

  $('skyDayLength').textContent = dayLength !== null ? durationLabel(dayLength) : '—';

  const moon = moonPhaseInfo(Date.now());
  const moonEl = $('skyMoonPhase');
  moonEl.textContent = `${moon.emoji} ${moon.illumination}%`;
  moonEl.title = `${moon.name}, освещённость ${moon.illumination}%`;

  const pt = skyPoint(progress);
  const tr = `translate(${pt.x.toFixed(2)}px, ${pt.y.toFixed(2)}px)`;
  const sunMarker = $('skySunMarker');
  const moonMarker = $('skyMoonMarker');
  if (sunMarker) sunMarker.style.transform = tr;
  if (moonMarker) moonMarker.style.transform = tr;

  const arc = $('skyArcProgress');
  if (arc) {
    arc.style.strokeDashoffset = (100 - progress * 100).toFixed(2);
    arc.setAttribute('stroke', night ? 'url(#skyArcNight)' : 'url(#skyArcDay)');
  }
}

/* ---------- orchestration ---------- */
function renderAll() {
  renderFavorites();
  renderCurrent();
  if (state.place) setRadarPlace(state.place);
  renderHourly();
  renderWeekly();
  renderOutfit();
  renderWalkWindow();
  renderAir();
  drawChart();
  renderSunMoon();
  $('unitToggle').textContent = state.units === 'f' ? '°F' : '°C';
}

async function loadPlace(place) {
  const app = document.querySelector('.app');
  app.classList.add('loading');
  const key = placeKey(place);
  const seq = ++airState.seq;
  const wasCached = !!state.cachedAt;

  fetchAirQuality(place).then((current) => {
    if (seq !== airState.seq) return;
    airState.pending = current;
    airState.pendingKey = key;
    if (state.place && placeKey(state.place) === key && !state.cachedAt) {
      state.air = current;
      airState.key = key;
      renderAir();
      saveOfflineSnapshot();
    }
  }).catch((err) => {
    if (seq !== airState.seq) return;
    console.warn(err);
    if (state.cachedAt) return;
    if (state.place && placeKey(state.place) === key) {
      state.air = null;
      renderAir();
    }
  });

  try {
    const data = await fetchWeather(place);
    state.place = place;
    state.data = data;
    state.cachedAt = null;
    if (airState.pendingKey === key) {
      state.air = airState.pending;
      airState.key = key;
      airState.pendingKey = '';
    } else {
      state.air = null;
    }
    saveState();
    renderAll();
    saveOfflineSnapshot();
  } catch (err) {
    console.error(err);
    const snap = readOfflineSnapshot();
    if (snap && placeKey(snap.place) === key) {
      state.place = snap.place;
      state.data = snap.data;
      state.air = snap.air || null;
      airState.key = key;
      state.cachedAt = snap.savedAt || Date.now();
      renderAll();
      if (!wasCached) showToast('Нет сети — показан сохранённый прогноз');
    } else {
      showToast('Не удалось загрузить погоду. Проверьте соединение.');
    }
  } finally {
    app.classList.remove('loading');
  }
}

/* ---------- search ---------- */
const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y',
  ь: '', э: 'e', ю: 'yu', я: 'ya',
};

function translit(str) {
  return str.split('').map((ch) => {
    const low = ch.toLowerCase();
    const mapped = TRANSLIT[low];
    if (mapped === undefined) return ch;
    return ch === low ? mapped : mapped.charAt(0).toUpperCase() + mapped.slice(1);
  }).join('');
}

function renderSuggestions(list) {
  const box = $('suggestions');
  state.suggestions = list;
  state.activeSuggestion = -1;
  if (!list.length) {
    box.classList.remove('open');
    box.innerHTML = '';
    return;
  }
  box.innerHTML = list.map((p, i) => `
    <li data-i="${i}">
      <span class="sug-name">${p.name}</span>
      <span class="sug-region">${[p.admin1, p.country].filter(Boolean).join(', ')}</span>
    </li>`).join('');
  box.classList.add('open');
}

async function handleSearch(query) {
  const q = query.trim();
  if (q.length < 2) return;
  try {
    let results = await geocode(q);
    if (!results.length && /[а-яё]/i.test(q)) {
      results = await geocode(translit(q));
    }
    if (!results.length) {
      showToast('Город не найден. Попробуйте другое название.');
      renderSuggestions([]);
      return;
    }
    renderSuggestions(results);
  } catch (err) {
    console.error(err);
    showToast('Ошибка поиска. Проверьте соединение.');
  }
}

/* ---------- events ---------- */
function selectPlace(place) {
  $('suggestions').classList.remove('open');
  const input = $('searchInput');
  input.value = '';
  input.blur();
  loadPlace(place);
}

function moveSuggestion(dir) {
  if (!state.suggestions.length) return;
  const box = $('suggestions');
  const items = Array.from(box.children);
  state.activeSuggestion = (state.activeSuggestion + dir + items.length) % items.length;
  items.forEach((el, i) => el.classList.toggle('active', i === state.activeSuggestion));
  const el = items[state.activeSuggestion];
  if (el) el.scrollIntoView({ block: 'nearest' });
}

async function submitSearch() {
  const input = $('searchInput');
  const q = input.value.trim();
  if (!q) return;

  if (state.activeSuggestion >= 0 && state.suggestions[state.activeSuggestion]) {
    selectPlace(state.suggestions[state.activeSuggestion]);
    return;
  }
  if (state.suggestions.length === 1) {
    selectPlace(state.suggestions[0]);
    return;
  }

  try {
    let results = await geocode(q);
    if (!results.length && /[а-яё]/i.test(q)) results = await geocode(translit(q));
    if (!results.length) {
      showToast('Город не найден. Попробуйте другое название.');
      return;
    }
    if (results.length === 1) {
      selectPlace(results[0]);
    } else {
      renderSuggestions(results);
    }
  } catch (err) {
    console.error(err);
    showToast('Ошибка поиска. Проверьте соединение.');
  }
}

function initEvents() {
  const input = $('searchInput');
  const form = $('searchForm');
  const box = $('suggestions');
  let debounce;

  input.addEventListener('input', () => {
    clearTimeout(debounce);
    const q = input.value.trim();
    if (q.length < 2) { renderSuggestions([]); return; }
    debounce = setTimeout(() => handleSearch(q), 350);
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveSuggestion(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveSuggestion(-1); }
    else if (e.key === 'Escape') { renderSuggestions([]); input.blur(); }
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    clearTimeout(debounce);
    submitSearch();
  });

  box.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const place = state.suggestions[Number(li.dataset.i)];
    if (place) selectPlace(place);
  });

  document.addEventListener('click', (e) => {
    if (!form.contains(e.target)) box.classList.remove('open');
    const favPicker = $('favPicker');
    if (!favPicker.hidden && !$('favorites').contains(e.target)) closeFavPicker();
  });

  /* favorites */
  const favPicker = $('favPicker');
  const favInput = $('favInput');
  const favResults = $('favResults');
  const favAdd = $('favAdd');
  let favDebounce;

  function closeFavPicker() {
    clearTimeout(favDebounce);
    favPicker.hidden = true;
    favAdd.classList.remove('active');
    renderFavResults([]);
    favInput.value = '';
  }

  function pickFav(place) {
    if (!place) return;
    const added = addFavorite(place);
    if (added) showToast(`«${place.name}» в избранном`);
    closeFavPicker();
    if (placeKey(state.place) !== placeKey(place)) loadPlace(place);
  }

  function moveFav(dir) {
    if (!state.favResults.length) return;
    state.favActive = (state.favActive + dir + state.favResults.length) % state.favResults.length;
    Array.from(favResults.children).forEach((el, i) => el.classList.toggle('active', i === state.favActive));
    const el = favResults.children[state.favActive];
    if (el) el.scrollIntoView({ block: 'nearest' });
  }

  async function searchFav(q) {
    try {
      let results = await geocode(q);
      if (!results.length && /[а-яё]/i.test(q)) results = await geocode(translit(q));
      if (favInput.value.trim() !== q || favPicker.hidden) return;
      renderFavResults(results, results.length ? '' : 'Город не найден');
    } catch (err) {
      console.error(err);
      if (favInput.value.trim() === q && !favPicker.hidden) {
        renderFavResults([], 'Ошибка поиска. Проверьте соединение.');
      }
    }
  }

  $('favStar').addEventListener('click', () => {
    if (!state.place) return;
    if (isFavorite(state.place)) {
      removeFavorite(state.place);
      showToast(`«${state.place.name}» убран из избранного`);
    } else {
      addFavorite(state.place);
      showToast(`«${state.place.name}» добавлен в избранное`);
    }
  });

  favAdd.addEventListener('click', () => {
    if (favPicker.hidden) {
      favPicker.hidden = false;
      favAdd.classList.add('active');
      favInput.value = '';
      renderFavResults([]);
      setTimeout(() => favInput.focus(), 0);
    } else {
      closeFavPicker();
    }
  });

  favInput.addEventListener('input', () => {
    clearTimeout(favDebounce);
    const q = favInput.value.trim();
    if (q.length < 2) { renderFavResults([]); return; }
    favDebounce = setTimeout(() => searchFav(q), 320);
  });

  favInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); moveFav(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); moveFav(-1); }
    else if (e.key === 'Escape') { e.preventDefault(); closeFavPicker(); }
  });

  $('favForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    clearTimeout(favDebounce);
    const q = favInput.value.trim();
    if (q.length < 2) { favInput.focus(); return; }
    if (state.favActive >= 0 && state.favResults[state.favActive]) {
      pickFav(state.favResults[state.favActive]);
      return;
    }
    try {
      let results = await geocode(q);
      if (!results.length && /[а-яё]/i.test(q)) results = await geocode(translit(q));
      if (!results.length) { renderFavResults([], 'Город не найден'); return; }
      if (results.length === 1) { pickFav(results[0]); return; }
      renderFavResults(results);
    } catch (err) {
      console.error(err);
      renderFavResults([], 'Ошибка поиска. Проверьте соединение.');
    }
  });

  favResults.addEventListener('click', (e) => {
    const li = e.target.closest('li[data-i]');
    if (!li) return;
    const place = state.favResults[Number(li.dataset.i)];
    if (place) pickFav(place);
  });

  $('unitToggle').addEventListener('click', () => {
    state.units = state.units === 'c' ? 'f' : 'c';
    saveState();
    renderAll();
  });

  $('chartTabs').addEventListener('click', (e) => {
    const btn = e.target.closest('.tab');
    if (!btn) return;
    state.range = Number(btn.dataset.range);
    Array.from($('chartTabs').children).forEach((b) => b.classList.toggle('active', b === btn));
    chartState.hover = -1;
    drawChart();
  });

  const canvas = $('tempChart');
  canvas.addEventListener('mousemove', (e) => {
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    let nearest = -1;
    let best = Infinity;
    chartState.xs.forEach((cx, i) => {
      const d = Math.abs(cx - x);
      if (d < best) { best = d; nearest = i; }
    });
    if (best > 40) nearest = -1;
    if (nearest !== chartState.hover) {
      chartState.hover = nearest;
      drawChart();
    }
  });
  canvas.addEventListener('mouseleave', () => {
    if (chartState.hover !== -1) {
      chartState.hover = -1;
      drawChart();
    }
  });

  // Pause background animations while the page is scrolling to keep it buttery smooth
  const bodyEl = document.body;
  let scrollIdle = 0;
  window.addEventListener('scroll', () => {
    if (!scrollIdle) bodyEl.classList.add('is-scrolling');
    clearTimeout(scrollIdle);
    scrollIdle = setTimeout(() => {
      scrollIdle = 0;
      bodyEl.classList.remove('is-scrolling');
    }, 160);
  }, { passive: true });

  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      drawChart();
      if (radarState.map) radarState.map.invalidateSize();
    }, 160);
  });
}

/* ---------- PWA ---------- */
function initPwa() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  const register = () => {
    navigator.serviceWorker.register('sw.js').catch((err) => console.warn('SW registration failed', err));
  };
  if (document.readyState === 'complete') register();
  else window.addEventListener('load', register);
}

/* ---------- boot ---------- */
async function init() {
  loadState();
  buildBackground();
  initEvents();
  initRadarMap();
  initSkyVisibility();
  initActivityPause();
  initPwa();
  renderFavorites();
  $('unitToggle').textContent = state.units === 'f' ? '°F' : '°C';

  await loadPlace(state.place || DEFAULT_PLACE);

  setInterval(() => {
    if (document.hidden || !state.data || document.body.classList.contains('is-idle')) return;
    renderCurrent();
    renderSunMoon();
    renderWalkWindow();
  }, 30000);

  setInterval(() => {
    if (state.place) loadPlace(state.place);
  }, 15 * 60 * 1000);
}

document.addEventListener('DOMContentLoaded', init);



