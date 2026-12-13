/* hlfs — interface translations.
 *
 * Catalogs live in static/locales/<code>.json and are discovered through
 * /api/languages, so a new language is a single JSON file plus a restart.
 * Keys are flat ("files.empty_title"); {placeholders} are filled by t().
 * Plural forms use keys suffixed with the Intl.PluralRules category, e.g.
 * "upload.uploaded.one" / ".few" / ".many" / ".other", read by tp().
 */
(() => {
  'use strict';

  const STORAGE_KEY = 'hlfs:lang';
  const FALLBACK_LOCALE = 'en';
  const INTERNAL_LOCALE = 'ru';
  // Values used by static markup that renders before app.js is ready.
  const GLOBAL_PARAMS = { min: 4 };

  const state = {
    locale: INTERNAL_LOCALE,
    dir: 'ltr',
    languages: [],
    messages: Object.create(null),
    fallback: Object.create(null),
    serverDefault: INTERNAL_LOCALE,
    plural: null,
    collator: null,
    numberFormat: null,
    dayFormat: null,
    timeFormat: null,
  };

  const listeners = new Set();

  // ------------------------------------------------------------------ storage

  function storageGet(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function storageSet(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* ignore */
    }
  }

  // -------------------------------------------------------------- languages

  function normalize(code) {
    return String(code || '').trim().toLowerCase().replace(/_/g, '-');
  }

  function matchLanguage(candidate) {
    const code = normalize(candidate);
    if (!code) return null;
    const exact = state.languages.find((language) => language.code === code);
    if (exact) return exact.code;
    const base = code.split('-')[0];
    const partial = state.languages.find((language) => language.code === base);
    return partial ? partial.code : null;
  }

  function pickLocale(preferred) {
    const saved = matchLanguage(storageGet(STORAGE_KEY));
    if (saved) return saved;
    const candidates = Array.isArray(navigator.languages) && navigator.languages.length
      ? navigator.languages
      : [navigator.language];
    for (const candidate of candidates) {
      const match = matchLanguage(candidate);
      if (match) return match;
    }
    if (preferred && matchLanguage(preferred)) return matchLanguage(preferred);
    return state.languages.length ? state.languages[0].code : INTERNAL_LOCALE;
  }

  async function fetchJson(url) {
    const response = await fetch(url, {
      credentials: 'same-origin',
      cache: 'no-cache',
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return response.json();
  }

  async function discoverLanguages() {
    let payload = null;
    try {
      payload = await fetchJson('/api/languages');
    } catch {
      /* fall back to the built-in list below */
    }
    const languages =
      payload && Array.isArray(payload.languages) && payload.languages.length
        ? payload.languages
        : [
            { code: 'ru', name: 'Русский', english_name: 'Russian', dir: 'ltr' },
            { code: 'en', name: 'English', english_name: 'English', dir: 'ltr' },
          ];
    state.languages = languages.map((language) => ({
      code: normalize(language.code),
      name: language.name || language.code,
      englishName: language.english_name || language.name || language.code,
      dir: language.dir === 'rtl' ? 'rtl' : 'ltr',
    }));
    state.serverDefault = (payload && payload.default) || INTERNAL_LOCALE;
  }

  async function loadCatalog(code) {
    if (!code) return Object.create(null);
    try {
      const data = await fetchJson(`/static/locales/${encodeURIComponent(code)}.json`);
      const messages = Object.create(null);
      for (const [key, value] of Object.entries(data)) {
        if (key !== '_meta' && typeof value === 'string') messages[key] = value;
      }
      return messages;
    } catch {
      return Object.create(null);
    }
  }

  async function activate(code) {
    const language =
      state.languages.find((item) => item.code === code) || state.languages[0];
    state.locale = language ? language.code : INTERNAL_LOCALE;
    state.dir = language ? language.dir : 'ltr';
    const fallbackCode =
      state.locale === FALLBACK_LOCALE ? INTERNAL_LOCALE : FALLBACK_LOCALE;
    const [primary, fallback] = await Promise.all([
      loadCatalog(state.locale),
      loadCatalog(fallbackCode),
    ]);
    state.messages = primary;
    state.fallback = fallback;

    const root = document.documentElement;
    root.lang = state.locale;
    root.dir = state.dir;

    try {
      state.plural = new Intl.PluralRules(state.locale);
    } catch {
      state.plural = null;
    }
    try {
      state.collator = new Intl.Collator(state.locale, {
        numeric: true,
        sensitivity: 'base',
      });
    } catch {
      state.collator = new Intl.Collator(undefined, {
        numeric: true,
        sensitivity: 'base',
      });
    }
    try {
      state.numberFormat = new Intl.NumberFormat(state.locale);
      state.dayFormat = new Intl.DateTimeFormat(state.locale, {
        day: 'numeric',
        month: 'short',
      });
      state.timeFormat = new Intl.DateTimeFormat(state.locale, {
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      state.numberFormat = new Intl.NumberFormat();
      state.dayFormat = new Intl.DateTimeFormat(undefined, {
        day: 'numeric',
        month: 'short',
      });
      state.timeFormat = new Intl.DateTimeFormat(undefined, {
        hour: '2-digit',
        minute: '2-digit',
      });
    }
  }

  // --------------------------------------------------------------- catalogs

  function lookup(key) {
    if (Object.prototype.hasOwnProperty.call(state.messages, key)) {
      return state.messages[key];
    }
    if (Object.prototype.hasOwnProperty.call(state.fallback, key)) {
      return state.fallback[key];
    }
    return null;
  }

  function interpolate(template, params) {
    const values = params ? { ...GLOBAL_PARAMS, ...params } : GLOBAL_PARAMS;
    return template.replace(/\{(\w+)\}/g, (match, name) =>
      values[name] === undefined || values[name] === null ? match : String(values[name])
    );
  }

  function t(key, params) {
    const template = lookup(key);
    return template === null ? key : interpolate(template, params);
  }

  function tp(key, count, params) {
    const category = state.plural ? state.plural.select(count) : 'other';
    const merged = { ...(params || {}), count };
    for (const suffix of [category, 'other', '']) {
      const template = lookup(suffix ? `${key}.${suffix}` : key);
      if (template !== null) return interpolate(template, merged);
    }
    return key;
  }

  function has(key) {
    return lookup(key) !== null;
  }

  /** Localized text for an API error; falls back to the server message. */
  function errorText(code, params, fallback) {
    if (code && has(`errors.${code}`)) return t(`errors.${code}`, params);
    return fallback || '';
  }

  // ------------------------------------------------------------ static text

  const ATTRIBUTES = [
    ['data-i18n-placeholder', 'placeholder'],
    ['data-i18n-title', 'title'],
    ['data-i18n-aria-label', 'aria-label'],
    ['data-i18n-content', 'content'],
    ['data-i18n-value', 'value'],
  ];

  function applyStatic(root = document) {
    for (const element of root.querySelectorAll('[data-i18n]')) {
      element.textContent = t(element.dataset.i18n);
    }
    for (const element of root.querySelectorAll('[data-i18n-html]')) {
      element.innerHTML = t(element.dataset.i18nHtml);
    }
    for (const [attribute, target] of ATTRIBUTES) {
      for (const element of root.querySelectorAll(`[${attribute}]`)) {
        const value = t(element.getAttribute(attribute));
        element.setAttribute(target, value);
        if (target === 'title' && element.hasAttribute('data-tooltip')) {
          element.setAttribute('data-tooltip', value);
        }
      }
    }
  }

  // ------------------------------------------------------------- formatting

  function formatNumber(value, options) {
    const format = options ? new Intl.NumberFormat(state.locale, options) : state.numberFormat;
    return format.format(value);
  }

  function formatBytes(bytes) {
    if (!bytes || bytes < 1) return `0\u00A0${t('units.byte')}`;
    const units = [
      t('units.byte'),
      t('units.kb'),
      t('units.mb'),
      t('units.gb'),
      t('units.tb'),
      t('units.pb'),
    ];
    const index = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    const value = bytes / Math.pow(1024, index);
    const digits = value >= 100 ? 0 : 1;
    return `${formatNumber(value, { maximumFractionDigits: digits })}\u00A0${units[index]}`;
  }

  function formatDate(timestamp) {
    const date = new Date(timestamp * 1000);
    if (Number.isNaN(date.getTime())) return '';
    const now = new Date();
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const time = state.timeFormat.format(date);
    if (date.toDateString() === now.toDateString()) return t('files.today', { time });
    if (date.toDateString() === yesterday.toDateString()) {
      return t('files.yesterday', { time });
    }
    if (date.getFullYear() === now.getFullYear()) {
      return `${state.dayFormat.format(date)}, ${time}`;
    }
    return `${state.dayFormat.format(date)} ${date.getFullYear()}`;
  }

  function formatPercent(value) {
    return `${formatNumber(value, { maximumFractionDigits: 1 })}%`;
  }

  function collator() {
    return state.collator || new Intl.Collator(undefined, { numeric: true });
  }

  // ----------------------------------------------------------------- public

  async function setLocale(code) {
    const match = matchLanguage(code);
    if (!match || match === state.locale) return;
    storageSet(STORAGE_KEY, match);
    await activate(match);
    applyStatic();
    for (const listener of listeners) listener(state.locale);
  }

  function onChange(listener) {
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  async function init() {
    await discoverLanguages();
    const initial = pickLocale(state.serverDefault);
    await activate(initial);
    applyStatic();
  }

  window.hlfsI18n = {
    init,
    t,
    tp,
    has,
    errorText,
    applyStatic,
    setLocale,
    onChange,
    formatNumber,
    formatBytes,
    formatDate,
    formatPercent,
    collator,
    get locale() {
      return state.locale;
    },
    get dir() {
      return state.dir;
    },
    get languages() {
      return state.languages.slice();
    },
    languageName(code) {
      const language = state.languages.find((item) => item.code === code);
      return language ? language.name : code;
    },
  };
})();
