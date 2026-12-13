/* hlfs — client application */
(() => {
  'use strict';

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));

  const i18n = window.hlfsI18n;
  const t = (key, params) => i18n.t(key, params);
  const tp = (key, count, params) => i18n.tp(key, count, params);
  const MIN_PASSWORD = 4;

  const els = {
    authArea: $('#authArea'),
    searchInput: $('#searchInput'),
    searchClear: $('#searchClear'),
    crumbs: $('#crumbs'),
    pathEditForm: $('#pathEditForm'),
    pathEditInput: $('#pathEditInput'),
    stats: $('#stats'),
    files: $('#files'),
    skeletons: $('#skeletons'),
    empty: $('#empty'),
    emptyTitle: $('#emptyTitle'),
    emptyText: $('#emptyText'),
    emptyActions: $('#emptyActions'),
    refreshBtn: $('#refreshBtn'),
    sortWrap: $('#sortWrap'),
    sortSelect: $('#sortSelect'),
    sortTrigger: $('#sortTrigger'),
    sortLabel: $('#sortLabel'),
    sortMenu: $('#sortMenu'),
    sortDirBtn: $('#sortDirBtn'),
    viewBtn: $('#viewBtn'),
    treeBtn: $('#treeBtn'),
    browser: $('#browser'),
    treePanel: $('#treePanel'),
    treeList: $('#treeList'),
    treeClose: $('#treeClose'),
    treeBackdrop: $('#treeBackdrop'),
    selectBtn: $('#selectBtn'),
    backBtn: $('#backBtn'),
    selectionBar: $('#selectionBar'),
    selectedCount: $('#selectedCount'),
    selectAllBtn: $('#selectAllBtn'),
    selectionClearBtn: $('#selectionClearBtn'),
    bulkDownloadBtn: $('#bulkDownloadBtn'),
    bulkArchiveBtn: $('#bulkArchiveBtn'),
    bulkCopyBtn: $('#bulkCopyBtn'),
    bulkCutBtn: $('#bulkCutBtn'),
    bulkDeleteBtn: $('#bulkDeleteBtn'),
    selectionDoneBtn: $('#selectionDoneBtn'),
    actionGroup: $('#actionGroup'),
    pasteBtn: $('#pasteBtn'),
    newFolderBtn: $('#newFolderBtn'),
    uploadBtn: $('#uploadBtn'),
    fileInput: $('#fileInput'),
    loginModal: $('#loginModal'),
    loginForm: $('#loginForm'),
    loginUser: $('#loginUser'),
    loginPass: $('#loginPass'),
    loginError: $('#loginError'),
    loginSubmit: $('#loginSubmit'),
    passToggle: $('#passToggle'),
    settingsModal: $('#settingsModal'),
    settingsTabs: $('#settingsTabs'),
    settingsUsersBadge: $('#settingsUsersBadge'),
    settingsForm: $('#settingsForm'),
    settingsPath: $('#settingsPath'),
    settingsPreview: $('#settingsPreview'),
    settingsStorage: $('#settingsStorage'),
    settingsError: $('#settingsError'),
    settingsSave: $('#settingsSave'),
    settingsBrowse: $('#settingsBrowse'),
    usersCount: $('#usersCount'),
    usersList: $('#usersList'),
    usersPager: $('#usersPager'),
    usersRange: $('#usersRange'),
    usersPageLabel: $('#usersPageLabel'),
    usersPrev: $('#usersPrev'),
    usersNext: $('#usersNext'),
    usersError: $('#usersError'),
    userForm: $('#userForm'),
    userFormError: $('#userFormError'),
    userName: $('#userName'),
    userPass: $('#userPass'),
    userPassToggle: $('#userPassToggle'),
    userAddBtn: $('#userAddBtn'),
    passwordModal: $('#passwordModal'),
    passwordForm: $('#passwordForm'),
    passwordTitle: $('#passwordTitle'),
    passwordSubtitle: $('#passwordSubtitle'),
    passwordCurrentField: $('#passwordCurrentField'),
    passwordCurrent: $('#passwordCurrent'),
    passwordNew: $('#passwordNew'),
    passwordRepeat: $('#passwordRepeat'),
    passwordCurrentToggle: $('#passwordCurrentToggle'),
    passwordNewToggle: $('#passwordNewToggle'),
    passwordRepeatToggle: $('#passwordRepeatToggle'),
    passwordError: $('#passwordError'),
    passwordSubmit: $('#passwordSubmit'),
    folderPicker: $('#folderPicker'),
    pickerUp: $('#pickerUp'),
    pickerCrumbs: $('#pickerCrumbs'),
    pickerList: $('#pickerList'),
    pickerChoose: $('#pickerChoose'),
    previewModal: $('#previewModal'),
    previewIcon: $('#previewIcon'),
    previewName: $('#previewName'),
    previewMeta: $('#previewMeta'),
    previewBody: $('#previewBody'),
    previewDownload: $('#previewDownload'),
    previewCopy: $('#previewCopy'),
    actionModal: $('#actionModal'),
    actionTitle: $('#actionTitle'),
    actionSubtitle: $('#actionSubtitle'),
    actionLabel: $('#actionLabel'),
    actionForm: $('#actionForm'),
    actionInput: $('#actionInput'),
    actionError: $('#actionError'),
    actionSubmit: $('#actionSubmit'),
    confirmModal: $('#confirmModal'),
    confirmTitle: $('#confirmTitle'),
    confirmText: $('#confirmText'),
    confirmOk: $('#confirmOk'),
    uploadPanel: $('#uploadPanel'),
    uploadList: $('#uploadList'),
    uploadSummary: $('#uploadSummary'),
    uploadClose: $('#uploadClose'),
    dropOverlay: $('#dropOverlay'),
    dropHint: $('#dropHint'),
    filesPanel: $('#filesPanel'),
    toasts: $('#toasts'),
  };

  const state = {
    path: '',
    parent: null,
    entries: [],

    disk: null,
    auth: false,
    user: null,
    query: '',
    view: storageGet('hlfs:view') === 'list' ? 'list' : 'grid',
    sort: storageGet('hlfs:sort') || 'name',
    dir: storageGet('hlfs:dir') === 'desc' ? -1 : 1,
    actionMode: null,
    actionTarget: null,
    actionParent: '',
    confirmAction: null,
    previewToken: 0,
    previewText: '',
    previewFile: null,
    loading: false,
    uploadGen: 0,
    uploadsActive: 0,
    settingsPicker: '',
    settingsStorageRoot: '',
    settingsFilesDir: '',
    settingsTab: 'files',
    users: [],
    usersAdmin: '',
    usersPage: 1,
    passwordMode: 'self',
    passwordUser: '',
    role: null,
    clipboard: null,
    selectionMode: false,
    selected: new Set(),
    treeVisible: storageGet('hlfs:tree') !== '0',
    treeExpanded: new Set(['']),
    treeChildren: new Map(),
    treeLoading: new Set(),
  };

  const EXT_GROUPS = [
    {
      kind: 'image',
      icon: 'image',
      labelKey: 'files.type.image',
      exts: ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'ico', 'avif', 'tif', 'tiff', 'heic'],
    },
    { kind: 'video', icon: 'video', labelKey: 'files.type.video', exts: ['mp4', 'webm', 'mov', 'mkv', 'avi', 'm4v', 'ogv', 'wmv', 'flv'] },
    { kind: 'audio', icon: 'audio', labelKey: 'files.type.audio', exts: ['mp3', 'wav', 'ogg', 'flac', 'm4a', 'aac', 'opus', 'wma', 'aiff'] },
    { kind: 'pdf', icon: 'pdf', labelKey: 'files.type.pdf', exts: ['pdf'] },
    { kind: 'doc', icon: 'file-text', labelKey: 'files.type.document', exts: ['doc', 'docx', 'odt', 'rtf', 'pages'] },
    { kind: 'sheet', icon: 'sheet', labelKey: 'files.type.sheet', exts: ['xls', 'xlsx', 'ods', 'csv', 'numbers'] },
    { kind: 'slide', icon: 'slide', labelKey: 'files.type.slides', exts: ['ppt', 'pptx', 'odp', 'key'] },
    { kind: 'archive', icon: 'archive', labelKey: 'files.type.archive', exts: ['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'zst', 'iso'] },
    {
      kind: 'code',
      icon: 'code',
      labelKey: 'files.type.code',
      exts: ['js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'hpp', 'css', 'scss', 'html', 'htm', 'json', 'yml', 'yaml', 'sh', 'bash', 'sql', 'php', 'rb', 'toml', 'xml', 'ini', 'conf', 'env', 'md', 'txt', 'log', 'srt', 'vue', 'svelte', 'dockerfile'],
    },
  ];

  const IMAGE_EXT = new Set(EXT_GROUPS[0].exts);
  const VIDEO_EXT = new Set(EXT_GROUPS[1].exts);
  const AUDIO_EXT = new Set(EXT_GROUPS[2].exts);
  const TEXT_EXT = new Set([
    'txt', 'md', 'markdown', 'log', 'csv', 'tsv', 'json', 'jsonl', 'xml', 'yml', 'yaml',
    'ini', 'conf', 'cfg', 'env', 'js', 'mjs', 'cjs', 'ts', 'jsx', 'tsx', 'css', 'scss',
    'less', 'html', 'htm', 'py', 'go', 'rs', 'java', 'c', 'cpp', 'h', 'hpp', 'sh', 'bash',
    'zsh', 'sql', 'php', 'rb', 'toml', 'srt', 'vue', 'svelte', 'dockerfile', 'gitignore',
  ]);

  const ESC_MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  const USERS_PAGE_SIZE = 8;

  // ------------------------------------------------------------------ utils

  function esc(value) {
    return String(value).replace(/[&<>"']/g, (ch) => ESC_MAP[ch]);
  }

  function icon(name) {
    return `<svg aria-hidden="true"><use href="#i-${name}"></use></svg>`;
  }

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

  function currentTheme() {
    return document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
  }

  function syncThemeButton() {
    const button = $('#themeBtn');
    if (!button) return;
    const light = currentTheme() === 'light';
    const label = t(light ? 'theme.enable_dark' : 'theme.enable_light');
    button.innerHTML = icon(light ? 'moon' : 'sun');
    button.title = label;
    button.setAttribute('aria-label', label);
  }

  function applyTheme(theme, persist = true) {
    const next = theme === 'light' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    if (persist) storageSet('hlfs:theme', next);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', next === 'light' ? '#eff1f5' : '#1e1e2e');
    syncThemeButton();
  }

  function toggleTheme() {
    applyTheme(currentTheme() === 'light' ? 'dark' : 'light');
  }

  function formatBytes(bytes) {
    return i18n.formatBytes(bytes);
  }

  function formatDate(timestamp) {
    return i18n.formatDate(timestamp);
  }

  function formatPercent(value) {
    return i18n.formatPercent(value);
  }

  function joinPath(base, name) {
    return base ? `${base}/${name}` : name;
  }

  function lastSegment(path) {
    const parts = path.split('/').filter(Boolean);
    return parts.length ? parts[parts.length - 1] : t('root.name');
  }

  function encodePath(path) {
    return path.split('/').filter(Boolean).map(encodeURIComponent).join('/');
  }

  function pathFromHash() {
    const raw = location.hash;
    if (!raw.startsWith('#/')) return '';
    return raw
      .slice(2)
      .split('/')
      .filter(Boolean)
      .map((part) => {
        try {
          return decodeURIComponent(part);
        } catch {
          return part;
        }
      })
      .join('/');
  }

  function setHash(path, replace = false) {
    const hash = `#/${encodePath(path)}`;
    if (location.hash === hash) return;
    if (replace) history.replaceState(null, '', hash);
    else location.hash = hash;
  }

  function infoFor(entry) {
    if (entry.type === 'dir') {
      return { kind: 'dir', icon: 'folder', label: t('files.folder') };
    }
    const ext = (entry.ext || '').toLowerCase();
    for (const group of EXT_GROUPS) {
      if (group.exts.includes(ext)) return { ...group, label: t(group.labelKey) };
    }
    return {
      kind: 'file',
      icon: 'file',
      label: ext ? ext.toUpperCase() : t('files.file'),
    };
  }

  function previewKind(entry) {
    const ext = (entry.ext || '').toLowerCase();
    if (entry.type !== 'file') return 'other';
    if (IMAGE_EXT.has(ext)) return 'image';
    if (VIDEO_EXT.has(ext)) return 'video';
    if (AUDIO_EXT.has(ext)) return 'audio';
    if (ext === 'pdf') return 'pdf';
    if (TEXT_EXT.has(ext)) return 'text';
    return 'other';
  }

  function highlight(name, query) {
    if (!query) return esc(name);
    const index = name.toLowerCase().indexOf(query.toLowerCase());
    if (index < 0) return esc(name);
    return (
      esc(name.slice(0, index)) +
      '<mark>' +
      esc(name.slice(index, index + query.length)) +
      '</mark>' +
      esc(name.slice(index + query.length))
    );
  }

  function downloadUrl(path) {
    return `/api/download?path=${encodeURIComponent(path)}`;
  }

  function archiveUrl(paths) {
    const list = Array.isArray(paths) ? paths : [paths];
    return `/api/archive?${list.map((path) => `path=${encodeURIComponent(path)}`).join('&')}`;
  }

  const EXTRACT_SUFFIXES = [
    '.tar.gz',
    '.tar.bz2',
    '.tar.xz',
    '.tgz',
    '.tbz2',
    '.txz',
    '.tar',
    '.zip',
    '.gz',
    '.bz2',
    '.xz',
  ];

  function isExtractableArchive(name) {
    const lower = String(name || '').toLowerCase();
    return EXTRACT_SUFFIXES.some((suffix) => lower.endsWith(suffix));
  }

  function triggerDownload(href) {
    const link = document.createElement('a');
    link.href = href;
    link.setAttribute('download', '');
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();
  }

  function rawUrl(path) {
    return `/api/raw?path=${encodeURIComponent(path)}`;
  }

  function isTypingTarget(target) {
    if (!target) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
  }

  // -------------------------------------------------------------------- API

  async function api(url, options = {}) {
    const headers = { Accept: 'application/json', ...(options.headers || {}) };
    if (options.body) headers['Content-Type'] = 'application/json';
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
    let data = null;
    try {
      data = await response.json();
    } catch {
      /* ignore empty/non-json responses */
    }
    if (!response.ok) {
      const code = data && data.code;
      const params = data && data.params;
      const error = new Error(
        i18n.errorText(
          code,
          params,
          (data && data.error) || t('common.error', { status: response.status })
        )
      );
      error.status = response.status;
      error.code = code;
      error.params = params;
      throw error;
    }
    return data;
  }

  // ----------------------------------------------------------------- toasts

  function toast(message, type = 'info') {
    const icons = { success: 'check', error: 'alert', info: 'info' };
    const element = document.createElement('div');
    element.className = `toast ${type}`;
    element.innerHTML = `<span class="toast-icon">${icon(icons[type] || 'info')}</span><span class="toast-text"></span>`;
    $('.toast-text', element).textContent = message;
    els.toasts.appendChild(element);
    setTimeout(() => {
      element.classList.add('is-out');
      setTimeout(() => element.remove(), 260);
    }, 4300);
  }

  // --------------------------------------------------------------- tooltips

  function setupTooltips() {
    if ($('.app-tooltip')) return;
    const tooltip = document.createElement('div');
    tooltip.className = 'app-tooltip';
    tooltip.setAttribute('role', 'tooltip');
    tooltip.hidden = true;
    document.body.appendChild(tooltip);

    const adopted = new WeakMap();
    let active = null;
    let timer = 0;

    const hide = () => {
      clearTimeout(timer);
      active = null;
      tooltip.classList.remove('is-visible');
      tooltip.hidden = true;
    };

    const place = (target) => {
      const rect = target.getBoundingClientRect();
      const gap = 9;
      const padding = 8;
      tooltip.hidden = false;
      tooltip.classList.remove('is-visible');
      const width = tooltip.offsetWidth;
      const height = tooltip.offsetHeight;
      let placement = 'top';
      let top = rect.top - height - gap;
      if (top < padding) {
        placement = 'bottom';
        top = rect.bottom + gap;
      }
      let left = rect.left + rect.width / 2 - width / 2;
      left = Math.max(padding, Math.min(left, window.innerWidth - width - padding));
      top = Math.max(padding, Math.min(top, window.innerHeight - height - padding));
      tooltip.dataset.placement = placement;
      tooltip.style.left = `${Math.round(left)}px`;
      tooltip.style.top = `${Math.round(top)}px`;
      const arrow = Math.round(
        Math.max(10, Math.min(width - 10, rect.left + rect.width / 2 - left))
      );
      tooltip.style.setProperty('--arrow-x', `${arrow}px`);
      requestAnimationFrame(() => tooltip.classList.add('is-visible'));
    };

    const show = (target) => {
      const text = target.dataset.tooltip;
      if (!text) return;
      active = target;
      tooltip.textContent = text;
      place(target);
    };

    const adopt = (target) => {
      if (!target || !(target instanceof Element)) return null;
      if (!target.dataset.tooltip) {
        const title = target.getAttribute('title');
        if (!title) return null;
        adopted.set(target, title);
        target.dataset.tooltip = title;
        target.removeAttribute('title');
      }
      return target;
    };

    const release = (target) => {
      if (!target || !adopted.has(target)) return;
      const title = adopted.get(target);
      adopted.delete(target);
      target.removeAttribute('data-tooltip');
      if (!target.hasAttribute('title')) target.setAttribute('title', title);
    };

    const schedule = (target) => {
      clearTimeout(timer);
      active = target;
      timer = setTimeout(() => {
        if (active === target) show(target);
      }, 320);
    };

    document.addEventListener('pointerover', (event) => {
      if (event.pointerType === 'touch') return;
      const candidate =
        event.target instanceof Element
          ? event.target.closest('[title], [data-tooltip]')
          : null;
      const target = adopt(candidate);
      if (!target || target === active) return;
      schedule(target);
    });

    document.addEventListener('pointerout', (event) => {
      const candidate =
        event.target instanceof Element
          ? event.target.closest('[title], [data-tooltip]')
          : null;
      if (!candidate) return;
      const related =
        event.relatedTarget instanceof Element
          ? event.relatedTarget.closest('[title], [data-tooltip]')
          : null;
      if (related === candidate) return;
      if (active === candidate) hide();
      release(candidate);
    });

    document.addEventListener('focusin', (event) => {
      const candidate =
        event.target instanceof Element
          ? event.target.closest('[title], [data-tooltip]')
          : null;
      const target = adopt(candidate);
      if (target) show(target);
    });

    document.addEventListener('focusout', (event) => {
      const candidate =
        event.target instanceof Element
          ? event.target.closest('[title], [data-tooltip]')
          : null;
      if (!candidate) return;
      if (active === candidate) hide();
      release(candidate);
    });

    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') hide();
    });
  }

  // ----------------------------------------------------------------- modals

  function updateBodyLock() {
    document.body.classList.toggle('modal-open', $$('.modal-backdrop:not([hidden])').length > 0);
  }

  function openModal(element) {
    const open = $$('.modal-backdrop:not([hidden])');
    const topZ = open.reduce(
      (max, item) => Math.max(max, Number(getComputedStyle(item).zIndex) || 0),
      100
    );
    element.style.zIndex = String(topZ + 1);
    element.hidden = false;
    updateBodyLock();
    setTimeout(() => {
      const target =
        element.id === 'actionModal'
          ? els.actionInput
          : element.querySelector('input:not([type="hidden"]), button:not(.modal-close):not([disabled]), [href]');
      if (target) target.focus({ preventScroll: true });
      if (element.id === 'actionModal') els.actionInput.select();
    }, 70);
  }

  function closeModal(element) {
    if (!element) return;
    element.hidden = true;
    if (element.id === 'previewModal') {
      state.previewToken += 1;
      state.previewFile = null;
      state.previewText = '';
      els.previewBody.innerHTML = '';
    }
    updateBodyLock();
  }

  function openLogin() {
    els.loginError.hidden = true;
    const label = $('.btn-label', els.loginSubmit);
    const spinner = $('.spinner', els.loginSubmit);
    if (label) label.textContent = t('login.submit');
    if (spinner) spinner.hidden = true;
    els.loginSubmit.disabled = false;
    const lastName = storageGet('hlfs:user');
    if (!els.loginUser.value && lastName) els.loginUser.value = lastName;
    openModal(els.loginModal);
    setTimeout(() => {
      if (els.loginUser.value) els.loginPass.focus({ preventScroll: true });
      else els.loginUser.focus({ preventScroll: true });
    }, 90);
  }

  // ------------------------------------------------------------------ auth

  function languageSwitcherHTML() {
    const languages = i18n.languages;
    if (languages.length < 2) return '';
    const active = languages.find((language) => language.code === i18n.locale) || languages[0];
    const options = languages
      .map((language) => {
        const selected = language.code === active.code;
        return `<button class="lang-option${selected ? ' is-active' : ''}" type="button" role="option" data-lang="${esc(language.code)}" aria-selected="${selected ? 'true' : 'false'}" title="${esc(language.englishName)}" tabindex="${selected ? '0' : '-1'}">
          <span class="lang-name">${esc(language.name)}</span>
          <span class="lang-code">${esc(language.code.toUpperCase())}</span>${selected ? icon('check') : ''}
        </button>`;
      })
      .join('');
    const label = esc(t('auth.language'));
    return `<div class="lang-wrap" id="langWrap">
      <button class="icon-btn lang-btn" id="langBtn" type="button" aria-haspopup="listbox" aria-expanded="false" aria-controls="langMenu" title="${label}" aria-label="${label}">
        ${icon('globe')}<span class="lang-code">${esc(active.code.toUpperCase())}</span>
      </button>
      <div class="sort-menu lang-menu" id="langMenu" role="listbox" aria-label="${label}" hidden>${options}</div>
    </div>`;
  }

  function renderAuth() {
    if (state.auth) {
      const isAdmin = state.role === 'admin';
      const initial = (state.user || 'A').slice(0, 1);
      els.authArea.innerHTML = `
        <div class="user-chip" title="${esc(state.user || '')}">
          <span class="avatar">${esc(initial)}</span>
          <span class="user-meta"><b>${esc(state.user || '')}</b><small>${esc(t(isAdmin ? 'auth.admin' : 'auth.user'))}</small></span>
        </div>
        <button class="icon-btn" id="passwordBtn" type="button" title="${esc(t('auth.change_password'))}" aria-label="${esc(t('auth.change_password'))}">${icon('key')}</button>
        ${isAdmin ? `<button class="icon-btn" id="settingsBtn" type="button" title="${esc(t('auth.settings'))}" aria-label="${esc(t('auth.settings'))}">${icon('settings')}</button>` : ''}
        ${languageSwitcherHTML()}
        <button class="icon-btn theme-toggle" id="themeBtn" type="button"></button>
        <button class="icon-btn" id="logoutBtn" type="button" title="${esc(t('auth.logout'))}" aria-label="${esc(t('auth.logout'))}">${icon('logout')}</button>`;
    } else {
      els.authArea.innerHTML = `
        ${languageSwitcherHTML()}
        <button class="icon-btn theme-toggle" id="themeBtn" type="button"></button>
        <button class="btn primary" id="loginBtn" type="button">
          ${icon('login')}<span>${esc(t('auth.login'))}</span>
        </button>`;
    }
    syncThemeButton();
  }

  function closeLanguageMenu(returnFocus = false) {
    const menu = $('#langMenu');
    const button = $('#langBtn');
    if (!menu) return;
    const wasOpen = !menu.hidden;
    menu.hidden = true;
    if (button) {
      button.setAttribute('aria-expanded', 'false');
      button.classList.remove('is-active');
      if (returnFocus && wasOpen) button.focus({ preventScroll: true });
    }
  }

  function openLanguageMenu() {
    const menu = $('#langMenu');
    const button = $('#langBtn');
    if (!menu || !menu.hidden) return;
    menu.hidden = false;
    if (button) {
      button.setAttribute('aria-expanded', 'true');
      button.classList.add('is-active');
    }
    const active = $('.lang-option.is-active', menu) || $('.lang-option', menu);
    if (active) active.focus({ preventScroll: true });
  }

  function toggleLanguageMenu() {
    const menu = $('#langMenu');
    if (!menu) return;
    if (menu.hidden) openLanguageMenu();
    else closeLanguageMenu(true);
  }

  function refreshLanguage() {
    i18n.applyStatic();
    buildSortMenu();
    renderAll();
    renderTree();
    applyTreeVisibility();
    if (state.auth && state.users.length) renderUsersPage();
  }

  function applyAuthState() {
    const clip = state.clipboard;
    const clipCount = clip && Array.isArray(clip.items) ? clip.items.length : 0;
    const clipVerb = t(clip && clip.mode === 'cut' ? 'clip.move' : 'toolbar.paste');
    const clipTarget =
      clipCount === 1
        ? `«${clip.items[0].name}»`
        : t('clip.objects', { count: clipCount });
    els.uploadBtn.hidden = !state.auth;
    els.newFolderBtn.hidden = !state.auth;
    els.pasteBtn.hidden = !state.auth || !clipCount;
    els.pasteBtn.title = clipCount
      ? t('toolbar.paste_items', { verb: clipVerb, target: clipTarget })
      : t('toolbar.paste_hint');
    els.actionGroup.hidden = !state.auth;
    els.bulkArchiveBtn.hidden = !state.auth;
    els.bulkCopyBtn.hidden = !state.auth;
    els.bulkCutBtn.hidden = !state.auth;
    els.bulkDeleteBtn.hidden = !state.auth;
    els.filesPanel.classList.toggle('is-dropzone', state.auth);
    if (!state.auth) {
      els.dropOverlay.hidden = true;
    }
  }

  async function handleLogin(event) {
    event.preventDefault();
    const username = els.loginUser.value.trim();
    const password = els.loginPass.value;
    els.loginError.hidden = true;
    if (!username || !password) {
      els.loginError.textContent = t('login.missing');
      els.loginError.hidden = false;
      return;
    }
    const label = $('.btn-label', els.loginSubmit);
    const spinner = $('.spinner', els.loginSubmit);
    els.loginSubmit.disabled = true;
    if (label) label.textContent = t('login.submitting');
    if (spinner) spinner.hidden = false;
    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      state.auth = true;
      state.user = data.user || username;
      state.role = data.role || 'user';
      storageSet('hlfs:user', state.user);
      els.loginForm.reset();
      closeModal(els.loginModal);
      toast(t('auth.welcome', { name: state.user }), 'success');
      await load(state.path, { silent: true, updateHash: false });
    } catch (error) {
      els.loginError.textContent = error.message;
      els.loginError.hidden = false;
      els.loginPass.select();
    } finally {
      els.loginSubmit.disabled = false;
      if (label) label.textContent = t('login.submit');
      if (spinner) spinner.hidden = true;
    }
  }

  async function logout() {
    try {
      await api('/api/logout', { method: 'POST', body: '{}' });
    } catch {
      /* ignore */
    }
    closeModal(els.settingsModal);
    state.auth = false;
    state.user = null;
    state.role = null;
    state.clipboard = null;
    toast(t('auth.logged_out'), 'info');
    await load(state.path, { silent: true, updateHash: false });
  }

  // ---------------------------------------------------------------- settings

  function settingsPreviewPath(value) {
    const base = state.settingsStorageRoot.replace(/\/+$/, '');
    const rel = String(value || '').trim().replace(/^\/+|\/+$/g, '');
    if (!rel) return base || '/';
    return base ? `${base}/${rel}` : rel;
  }

  function updateSettingsPreview() {
    els.settingsPreview.textContent = settingsPreviewPath(els.settingsPath.value);
  }

  function activateSettingsTab(tab) {
    const target = ['files', 'users', 'user-add'].includes(tab) ? tab : 'files';
    state.settingsTab = target;
    $$('[data-settings-tab]', els.settingsModal).forEach((button) => {
      const active = button.dataset.settingsTab === target;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-selected', active ? 'true' : 'false');
      button.tabIndex = active ? 0 : -1;
    });
    $$('[data-settings-panel]', els.settingsModal).forEach((panel) => {
      panel.hidden = panel.dataset.settingsPanel !== target;
    });
  }

  async function openSettings() {
    els.settingsError.hidden = true;
    els.folderPicker.hidden = true;
    els.settingsSave.disabled = false;
    els.settingsSave.textContent = t('common.save');
    els.settingsPath.value = '';
    updateSettingsPreview();
    openModal(els.settingsModal);
    activateSettingsTab(state.settingsTab);
    state.users = [];
    state.usersAdmin = '';
    state.usersPage = 1;
    els.usersList.innerHTML = '';
    els.usersCount.textContent = '0';
    els.usersPager.hidden = true;
    els.usersError.hidden = true;
    els.userFormError.hidden = true;
    setUserPassVisible(false);
    loadUsers();
    try {
      const data = await api('/api/settings');
      state.settingsStorageRoot = data.storage_root || '';
      state.settingsFilesDir = data.files_dir || '';
      els.settingsStorage.textContent = state.settingsStorageRoot;
      els.settingsPath.value = state.settingsFilesDir;
      updateSettingsPreview();
    } catch (error) {
      toast(error.message, 'error');
      closeModal(els.settingsModal);
    }
  }

  function pickerCrumbsHTML(path) {
    const parts = path ? path.split('/').filter(Boolean) : [];
    let html = `<button class="picker-crumb ${parts.length ? '' : 'is-current'}" type="button" data-picker="" title="${esc(t('root.name'))}">${icon('home')}<span>${esc(t('root.name'))}</span></button>`;
    parts.forEach((part, index) => {
      const target = parts.slice(0, index + 1).join('/');
      const current = index === parts.length - 1;
      html += `<svg class="picker-sep" aria-hidden="true"><use href="#i-chevron-right"></use></svg>`;
      html += `<button class="picker-crumb ${current ? 'is-current' : ''}" type="button" data-picker="${esc(target)}" title="${esc(part)}"><span>${esc(part)}</span></button>`;
    });
    return html;
  }

  async function browseSettings(path) {
    els.settingsError.hidden = true;
    try {
      const data = await api(`/api/settings/browse?path=${encodeURIComponent(path || '')}`);
      state.settingsPicker = data.path || '';
      els.folderPicker.hidden = false;
      els.pickerCrumbs.innerHTML = pickerCrumbsHTML(state.settingsPicker);
      els.pickerCrumbs.scrollLeft = els.pickerCrumbs.scrollWidth;
      els.pickerUp.disabled = data.parent === null;
      els.pickerUp.dataset.path = data.parent === null ? '' : data.parent;
      if (!data.dirs.length) {
        els.pickerList.innerHTML = `<div class="picker-empty">${esc(t(data.path ? 'settings.no_subfolders' : 'settings.no_folders'))}</div>`;
      } else {
        els.pickerList.innerHTML = data.dirs
          .map(
            (dir) => `<button class="picker-item" type="button" data-picker="${esc(dir.path)}" title="${esc(dir.name)}">
              <span class="picker-icon">${icon('folder')}</span>
              <span class="picker-name">${esc(dir.name)}</span>
              ${icon('chevron-right')}
            </button>`
          )
          .join('');
      }
    } catch (error) {
      els.settingsError.textContent = error.message;
      els.settingsError.hidden = false;
    }
  }

  async function saveSettings(event) {
    event.preventDefault();
    els.settingsError.hidden = true;
    const value = els.settingsPath.value.trim().replace(/^\/+|\/+$/g, '');
    const changed = value !== state.settingsFilesDir;
    const label = els.settingsSave.textContent;
    els.settingsSave.disabled = true;
    els.settingsSave.textContent = t('common.saving');
    try {
      const data = await api('/api/settings', {
        method: 'POST',
        body: JSON.stringify({ files_dir: value }),
      });
      state.settingsFilesDir = data.files_dir || '';
      closeModal(els.settingsModal);
      toast(t('settings.saved'), 'success');
      if (changed) {
        state.path = '';
        resetTree();
        await load('', { updateHash: true, replaceHash: true });
      } else {
        await load(state.path, { silent: true, updateHash: false });
      }
    } catch (error) {
      els.settingsError.textContent = error.message;
      els.settingsError.hidden = false;
      els.settingsSave.disabled = false;
      els.settingsSave.textContent = label;
    }
  }

  // ------------------------------------------------------------- user admin

  function setPassVisible(input, button, visible) {
    if (!input || !button) return;
    input.type = visible ? 'text' : 'password';
    button.innerHTML = icon(visible ? 'eye-off' : 'eye');
    button.setAttribute(
      'aria-label',
      t(visible ? 'login.hide_password' : 'login.show_password')
    );
  }

  function setUserPassVisible(visible) {
    setPassVisible(els.userPass, els.userPassToggle, visible);
  }

  function resetPasswordForm() {
    els.passwordForm.reset();
    els.passwordError.hidden = true;
    els.passwordSubmit.disabled = false;
    const label = $('.btn-label', els.passwordSubmit);
    if (label) label.textContent = t('common.save');
    setPassVisible(els.passwordCurrent, els.passwordCurrentToggle, false);
    setPassVisible(els.passwordNew, els.passwordNewToggle, false);
    setPassVisible(els.passwordRepeat, els.passwordRepeatToggle, false);
  }

  function openPassword(mode = 'self', username = '') {
    const isReset = mode === 'reset' && Boolean(username);
    state.passwordMode = isReset ? 'reset' : 'self';
    state.passwordUser = isReset ? username : state.user || '';
    resetPasswordForm();
    if (isReset) {
      els.passwordTitle.textContent = t('password.title_reset');
      els.passwordSubtitle.textContent = t('password.subtitle_reset', {
        name: state.passwordUser,
      });
      els.passwordCurrentField.hidden = true;
      els.passwordCurrent.required = false;
    } else {
      els.passwordTitle.textContent = t('password.title_change');
      els.passwordSubtitle.textContent = t('password.subtitle_change');
      els.passwordCurrentField.hidden = false;
      els.passwordCurrent.required = true;
    }
    openModal(els.passwordModal);
    setTimeout(() => {
      const target = isReset ? els.passwordNew : els.passwordCurrent;
      target.focus({ preventScroll: true });
    }, 90);
  }

  async function submitPassword(event) {
    event.preventDefault();
    els.passwordError.hidden = true;
    const isReset = state.passwordMode === 'reset';
    const current = els.passwordCurrent.value;
    const next = els.passwordNew.value;
    const repeat = els.passwordRepeat.value;
    const fail = (message) => {
      els.passwordError.textContent = message;
      els.passwordError.hidden = false;
    };
    if (!isReset && !current) return fail(t('password.enter_current'));
    if (!next) return fail(t('password.enter_new'));
    if (next.length < MIN_PASSWORD) return fail(t('password.too_short', { min: MIN_PASSWORD }));
    if (next !== repeat) return fail(t('password.mismatch'));
    const label = $('.btn-label', els.passwordSubmit);
    els.passwordSubmit.disabled = true;
    if (label) label.textContent = t('common.saving');
    try {
      if (isReset) {
        const data = await api('/api/users', {
          method: 'POST',
          body: JSON.stringify({
            action: 'reset',
            username: state.passwordUser,
            password: next,
          }),
        });
        renderUsers(data);
        toast(t('password.reset_done', { name: state.passwordUser }), 'success');
      } else {
        await api('/api/password', {
          method: 'POST',
          body: JSON.stringify({ current, new: next }),
        });
        toast(t('password.changed'), 'success');
      }
      closeModal(els.passwordModal);
    } catch (error) {
      fail(error.message);
    } finally {
      els.passwordSubmit.disabled = false;
      if (label) label.textContent = t('common.save');
    }
  }

  function userRowHTML(user) {
    return `<div class="user-row" data-username="${esc(user.username)}">
      <span class="user-avatar">${esc(user.username.slice(0, 1))}</span>
      <span class="user-info"><b>${esc(user.username)}</b><small>${esc(t('users.user'))}</small></span>
      <button class="icon-btn tiny" type="button" data-user-reset="${esc(user.username)}" title="${esc(t('users.reset_password'))}" aria-label="${esc(t('users.reset_aria', { name: user.username }))}">${icon('key')}</button>
      <button class="icon-btn tiny danger" type="button" data-user-delete="${esc(user.username)}" title="${esc(t('users.delete'))}" aria-label="${esc(t('users.delete_aria', { name: user.username }))}">${icon('trash')}</button>
    </div>`;
  }

  function renderUsersPage() {
    const users = state.users;
    const total = users.length;
    const pageCount = Math.max(1, Math.ceil(total / USERS_PAGE_SIZE));
    state.usersPage = Math.min(pageCount, Math.max(1, state.usersPage));
    const start = (state.usersPage - 1) * USERS_PAGE_SIZE;
    const visible = users.slice(start, start + USERS_PAGE_SIZE);
    const admin = state.usersAdmin || state.user || 'admin';
    const adminRow = `<div class="user-row is-admin">
      <span class="user-avatar">${esc(admin.slice(0, 1))}</span>
      <span class="user-info"><b>${esc(admin)}</b><small>${esc(t('auth.admin'))}</small></span>
      <span class="user-badge">${esc(t('users.admin_badge'))}</span>
    </div>`;
    els.usersList.innerHTML =
      adminRow +
      (visible.map(userRowHTML).join('') ||
        `<div class="users-empty">${esc(t('users.empty'))}</div>`);
    if (!els.usersPager) return;
    els.usersPager.hidden = total <= USERS_PAGE_SIZE;
    if (els.usersPager.hidden) return;
    const end = Math.min(start + USERS_PAGE_SIZE, total);
    els.usersRange.textContent = t('users.range', { start: start + 1, end, total });
    els.usersPageLabel.textContent = `${state.usersPage} / ${pageCount}`;
    els.usersPrev.disabled = state.usersPage <= 1;
    els.usersNext.disabled = state.usersPage >= pageCount;
  }

  function renderUsers(data) {
    if (data) {
      state.usersAdmin = data.admin || state.user || 'admin';
      state.users = Array.isArray(data.users) ? data.users : [];
    }
    els.usersCount.textContent = String(state.users.length);
    if (els.settingsUsersBadge) {
      els.settingsUsersBadge.textContent = String(state.users.length);
      els.settingsUsersBadge.hidden = state.users.length === 0;
    }
    renderUsersPage();
    els.usersError.hidden = true;
  }

  function setUsersPage(page) {
    state.usersPage = page;
    renderUsersPage();
  }

  async function loadUsers() {
    try {
      const data = await api('/api/users');
      renderUsers(data);
    } catch (error) {
      els.usersError.textContent = error.message;
      els.usersError.hidden = false;
    }
  }

  async function addUser(event) {
    event.preventDefault();
    els.usersError.hidden = true;
    els.userFormError.hidden = true;
    const username = els.userName.value.trim();
    const password = els.userPass.value;
    const fail = (message) => {
      els.userFormError.textContent = message;
      els.userFormError.hidden = false;
    };
    if (!username) return fail(t('users.enter_login'));
    if (!password) return fail(t('users.enter_password'));
    if (password.length < MIN_PASSWORD) return fail(t('password.too_short', { min: MIN_PASSWORD }));
    els.userAddBtn.disabled = true;
    try {
      const data = await api('/api/users', {
        method: 'POST',
        body: JSON.stringify({ action: 'add', username, password }),
      });
      const index = (data.users || []).findIndex((user) => user.username === username);
      state.usersPage = index >= 0 ? Math.floor(index / USERS_PAGE_SIZE) + 1 : state.usersPage;
      renderUsers(data);
      els.userForm.reset();
      setUserPassVisible(false);
      toast(t('users.added', { name: username }), 'success');
      els.userName.focus();
    } catch (error) {
      fail(error.message);
    } finally {
      els.userAddBtn.disabled = false;
    }
  }

  async function deleteUser(username) {
    const data = await api('/api/users', {
      method: 'POST',
      body: JSON.stringify({ action: 'delete', username }),
    });
    renderUsers(data);
    toast(t('users.deleted', { name: username }), 'success');
  }

  // --------------------------------------------------------------- rendering

  function normalizeTypedPath(raw) {
    return (raw || '')
      .replace(/\\/g, '/')
      .trim()
      .split('/')
      .filter((part) => part.length > 0)
      .join('/');
  }

  function openPathEditor() {
    if (!els.pathEditForm || !els.pathEditInput) return;
    els.pathEditForm.hidden = false;
    els.pathEditForm.classList.remove('has-error');
    els.crumbs.hidden = true;
    els.pathEditInput.value = state.path ? `/${state.path}` : '/';
    els.pathEditInput.focus({ preventScroll: true });
    els.pathEditInput.select();
  }

  function closePathEditor() {
    if (!els.pathEditForm) return;
    els.pathEditForm.hidden = true;
    els.pathEditForm.classList.remove('has-error');
    if (els.crumbs) els.crumbs.hidden = false;
  }

  async function submitPathEditor() {
    if (!els.pathEditInput) return;
    const raw = els.pathEditInput.value;
    if (!raw.trim()) {
      closePathEditor();
      return;
    }
    const path = normalizeTypedPath(raw);
    try {
      const data = await api(`/api/list?path=${encodeURIComponent(path)}`);
      closePathEditor();
      if (data.path === state.path) {
        load(state.path, { silent: true, updateHash: true });
        return;
      }
      await load(data.path);
    } catch (error) {
      els.pathEditForm.classList.add('has-error');
      els.pathEditInput.focus({ preventScroll: true });
      toast(error.message || t('errors.folder_not_found'), 'error');
    }
  }

  function renderCrumbs() {
    const parts = state.path.split('/').filter(Boolean);
    const atRoot = parts.length === 0;
    const rootLabel = esc(t('path.root'));
    let html = `<button class="crumb crumb-root ${atRoot ? 'is-current' : ''}" type="button" data-nav="" ${atRoot ? 'data-edit-path' : ''} aria-label="${rootLabel}" title="${rootLabel}">${icon('home')}</button>`;
    parts.forEach((part, index) => {
      const path = parts.slice(0, index + 1).join('/');
      const current = index === parts.length - 1;
      html += `<svg class="crumb-sep" aria-hidden="true"><use href="#i-chevron-right"></use></svg>`;
      const title = current ? t('path.edit', { name: part }) : part;
      html += `<button class="crumb ${current ? 'is-current' : ''}" type="button" data-nav="${esc(path)}" ${current ? 'data-edit-path' : ''} title="${esc(title)}"><span>${esc(part)}</span></button>`;
    });
    els.crumbs.innerHTML = html;
    els.crumbs.scrollLeft = els.crumbs.scrollWidth;
    els.backBtn.disabled = state.parent === null;
  }

  function renderStats() {
    const storage = state.role === 'admin' && state.disk
      ? (() => {
          const usedPercent = state.disk.total ? Math.min(100, (state.disk.used / state.disk.total) * 100) : 0;
          return `
      <div class="stat storage" title="${esc(t('files.storage_usage', { percent: formatPercent(usedPercent) }))}">
        ${icon('harddrive')}
        <span class="storage-bar"><i style="width:${usedPercent.toFixed(1)}%"></i></span>
        <span>${esc(t('files.storage_free', { free: formatBytes(state.disk.free), total: formatBytes(state.disk.total) }))}</span>
      </div>`;
        })()
      : '';
    els.stats.innerHTML = storage;
    els.stats.hidden = !storage;
  }

  function buildSortMenu() {
    els.sortMenu.innerHTML = Array.from(els.sortSelect.options)
      .map(
        (option) => `
        <button class="sort-option" type="button" role="option" data-value="${esc(option.value)}" aria-selected="false" tabindex="-1">
          <span>${esc(option.textContent)}</span>${icon('check')}
        </button>`
      )
      .join('');
  }

  function syncSortMenu() {
    if (!els.sortMenu) return;
    for (const option of $$('.sort-option', els.sortMenu)) {
      const active = option.dataset.value === state.sort;
      option.classList.toggle('is-active', active);
      option.setAttribute('aria-selected', active ? 'true' : 'false');
      option.tabIndex = active ? 0 : -1;
    }
  }

  function closeSortMenu(returnFocus = false) {
    if (!els.sortMenu || els.sortMenu.hidden) {
      if (returnFocus && els.sortTrigger) els.sortTrigger.focus({ preventScroll: true });
      return;
    }
    els.sortMenu.hidden = true;
    els.sortTrigger.setAttribute('aria-expanded', 'false');
    if (returnFocus) els.sortTrigger.focus({ preventScroll: true });
  }

  function openSortMenu() {
    if (!els.sortMenu || !els.sortMenu.hidden) return;
    els.sortMenu.hidden = false;
    els.sortTrigger.setAttribute('aria-expanded', 'true');
    const active =
      $('.sort-option.is-active', els.sortMenu) || $('.sort-option', els.sortMenu);
    if (active) active.focus({ preventScroll: true });
  }

  function selectSort(value) {
    if (!value) return;
    const changed = els.sortSelect.value !== value;
    closeSortMenu();
    if (changed) {
      els.sortSelect.value = value;
      els.sortSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
    els.sortTrigger.focus({ preventScroll: true });
  }

  function renderToolbar() {
    applyAuthState();
    els.sortSelect.value = state.sort;
    const selected = els.sortSelect.options[els.sortSelect.selectedIndex];
    const sortText = selected ? selected.textContent : t('sort.name');
    els.sortLabel.textContent = sortText;
    els.sortTrigger.setAttribute('aria-label', t('sort.aria_value', { value: sortText }));
    syncSortMenu();
    els.sortDirBtn.innerHTML = icon(state.dir === 1 ? 'arrow-up' : 'arrow-down');
    const dirTitle = t(state.dir === 1 ? 'sort.asc' : 'sort.desc');
    els.sortDirBtn.title = dirTitle;
    els.sortDirBtn.setAttribute('aria-label', dirTitle);
  }

  function applyView() {
    const isList = state.view === 'list';
    els.files.classList.toggle('is-list', isList);
    els.viewBtn.innerHTML = icon(isList ? 'grid' : 'list');
    els.viewBtn.title = t(isList ? 'view.to_grid' : 'view.to_list');
    els.viewBtn.setAttribute('aria-label', els.viewBtn.title);
  }

  function sortEntries(entries) {
    const direction = state.dir;
    const collator = i18n.collator();
    return entries.slice().sort((a, b) => {
      if (a.type !== b.type) return a.type === 'dir' ? -1 : 1;
      let result = 0;
      switch (state.sort) {
        case 'date':
          result = a.mtime - b.mtime;
          break;
        case 'size':
          result = a.size - b.size;
          break;
        case 'type':
          result = collator.compare(a.ext || '', b.ext || '');
          break;
        default:
          result = collator.compare(a.name, b.name);
      }
      if (!result) result = collator.compare(a.name, b.name);
      return result * direction;
    });
  }

  function visibleEntries() {
    const query = state.query.trim().toLowerCase();
    let entries = state.entries;
    if (query) entries = entries.filter((entry) => entry.name.toLowerCase().includes(query));
    return sortEntries(entries);
  }

  function cardHTML(entry, index) {
    const info = infoFor(entry);
    const path = joinPath(state.path, entry.name);
    const isDir = entry.type === 'dir';
    const isSelected = state.selected.has(path);
    const meta = isDir
      ? `<span class="date">${formatDate(entry.mtime)}</span><span class="dot"></span><span class="type-tag">${esc(t('files.folder'))}</span>`
      : `<span>${formatBytes(entry.size)}</span><span class="dot"></span><span class="date">${formatDate(entry.mtime)}</span><span class="dot"></span><span class="type-tag">${esc(info.label)}</span>`;
    const downloadHref = isDir ? archiveUrl([path]) : downloadUrl(path);
    const downloadLabel = t(isDir ? 'files.download_folder' : 'common.download');
    const actions = state.selectionMode
      ? ''
      : [
          `<a class="card-action" data-stop href="${downloadHref}" download title="${esc(downloadLabel)}" aria-label="${esc(downloadLabel)}: ${esc(entry.name)}">${icon('download')}</a>`,
          state.auth && !isDir && isExtractableArchive(entry.name)
            ? `<button class="card-action" type="button" data-stop data-action="extract" data-path="${esc(path)}" data-name="${esc(entry.name)}" title="${esc(t('files.extract'))}" aria-label="${esc(t('files.extract_aria', { name: entry.name }))}">${icon('unarchive')}</button>`
            : '',
          state.auth
            ? `<button class="card-action" type="button" data-stop data-action="copy" data-path="${esc(path)}" data-name="${esc(entry.name)}" data-type="${entry.type}" title="${esc(t('common.copy'))}" aria-label="${esc(t('files.copy_aria', { name: entry.name }))}">${icon('copy')}</button>`
            : '',
          state.auth
            ? `<button class="card-action accent" type="button" data-stop data-action="rename" data-path="${esc(path)}" data-name="${esc(entry.name)}" title="${esc(t('files.rename'))}" aria-label="${esc(t('files.rename_aria', { name: entry.name }))}">${icon('edit')}</button>`
            : '',
          state.auth
            ? `<button class="card-action danger" type="button" data-stop data-action="delete" data-path="${esc(path)}" data-name="${esc(entry.name)}" data-type="${entry.type}" title="${esc(t('common.delete'))}" aria-label="${esc(t('files.delete_aria', { name: entry.name }))}">${icon('trash')}</button>`
            : '',
        ].join('');
    return `<div class="card${state.selectionMode ? ' is-selectable' : ''}${isSelected ? ' is-selected' : ''}" role="listitem" tabindex="0" data-path="${esc(path)}" data-name="${esc(entry.name)}" data-type="${entry.type}" style="--i:${Math.min(index, 14)}" aria-label="${esc(entry.name)}" aria-selected="${isSelected}" title="${esc(entry.name)}">
      ${state.selectionMode ? `<span class="card-check" aria-hidden="true">${icon('check')}</span>` : ''}
      <div class="card-icon kind-${info.kind}">${icon(info.icon)}</div>
      <div class="card-main">
        <span class="file-name">${highlight(entry.name, state.query.trim())}</span>
        <div class="file-meta">${meta}</div>
      </div>
      <div class="card-actions">${actions}</div>
    </div>`;
  }

  function renderEmpty(hasQuery, hasEntries) {
    let title;
    let text;
    let actions = '';
    if (hasQuery) {
      title = t('files.empty_search_title');
      text = t('files.empty_search_text', { query: state.query.trim() });
      actions = `<button class="btn ghost" id="emptyClear" type="button">${icon('close')}<span>${esc(t('files.empty_search_reset'))}</span></button>`;
    } else if (state.auth) {
      title = t('files.empty_auth_title');
      text = t('files.empty_auth_text');
      actions = `<button class="btn primary" id="emptyUpload" type="button">${icon('upload')}<span>${esc(t('files.upload'))}</span></button>
                 <button class="btn ghost" id="emptyNewFolder" type="button">${icon('folder-plus')}<span>${esc(t('files.new_folder'))}</span></button>`;
    } else {
      title = t('files.empty_guest_title');
      text = hasEntries ? t('files.empty_guest_text') : t('files.empty_guest_login');
      actions = `<button class="btn primary" id="emptyLogin" type="button">${icon('login')}<span>${esc(t('files.login'))}</span></button>`;
    }
    els.emptyTitle.textContent = title;
    els.emptyText.textContent = text;
    els.emptyActions.innerHTML = actions;
  }

  function renderFiles() {
    const entries = visibleEntries();

    if (!entries.length) {
      els.files.innerHTML = '';
      els.files.hidden = true;
      renderEmpty(Boolean(state.query.trim()), state.entries.length > 0);
      els.empty.hidden = false;
      updateSelectionUI();
      return;
    }
    els.empty.hidden = true;
    els.files.hidden = false;
    els.files.innerHTML = entries.map((entry, index) => cardHTML(entry, index)).join('');
    updateSelectionUI();
  }

  function selectedEntries() {
    const byPath = new Map(
      state.entries.map((entry) => [joinPath(state.path, entry.name), entry])
    );
    const items = [];
    for (const path of state.selected) {
      const entry = byPath.get(path);
      if (entry) items.push({ path, name: entry.name, type: entry.type });
    }
    return items;
  }

  function updateSelectionUI() {
    const count = state.selected.size;
    const visiblePaths = visibleEntries().map((entry) => joinPath(state.path, entry.name));
    const allVisibleSelected = visiblePaths.length > 0 && visiblePaths.every((path) => state.selected.has(path));

    els.selectBtn.classList.toggle('is-active', state.selectionMode);
    els.selectBtn.setAttribute('aria-pressed', state.selectionMode ? 'true' : 'false');
    els.selectBtn.title = t(state.selectionMode ? 'toolbar.select_done' : 'toolbar.select');
    els.selectBtn.setAttribute('aria-label', els.selectBtn.title);
    els.selectionBar.hidden = !state.selectionMode;
    els.selectedCount.textContent = String(count);
    els.selectAllBtn.disabled = visiblePaths.length === 0;
    els.selectAllBtn.textContent = t(allVisibleSelected ? 'selection.none' : 'selection.all');
    els.selectionClearBtn.disabled = count === 0;
    els.bulkDownloadBtn.disabled = count === 0;
    els.bulkArchiveBtn.disabled = count === 0;
    els.bulkCopyBtn.disabled = count === 0;
    els.bulkCutBtn.disabled = count === 0;
    els.bulkDeleteBtn.disabled = count === 0;
  }

  function toggleSelectionMode(force) {
    state.selectionMode = typeof force === 'boolean' ? force : !state.selectionMode;
    if (!state.selectionMode) state.selected.clear();
    renderFiles();
  }

  function toggleSelection(path) {
    if (!state.selectionMode) return;
    if (state.selected.has(path)) state.selected.delete(path);
    else state.selected.add(path);
    const card = Array.from(els.files.querySelectorAll('.card')).find(
      (element) => element.dataset.path === path
    );
    if (card) {
      card.classList.toggle('is-selected', state.selected.has(path));
      card.setAttribute('aria-selected', state.selected.has(path) ? 'true' : 'false');
    }
    updateSelectionUI();
  }

  function selectAllVisible() {
    const paths = visibleEntries().map((entry) => joinPath(state.path, entry.name));
    if (!paths.length) return;
    const allSelected = paths.every((path) => state.selected.has(path));
    paths.forEach((path) => {
      if (allSelected) state.selected.delete(path);
      else state.selected.add(path);
    });
    renderFiles();
  }

  function downloadSelection() {
    const items = selectedEntries();
    if (!items.length) return;
    if (items.length === 1 && items[0].type !== 'dir') {
      triggerDownload(downloadUrl(items[0].path));
    } else {
      triggerDownload(archiveUrl(items.map((item) => item.path)));
    }
  }

  async function compressSelection() {
    const items = selectedEntries();
    if (!items.length) return;
    els.bulkArchiveBtn.disabled = true;
    try {
      const data = await api('/api/compress', {
        method: 'POST',
        body: JSON.stringify({
          paths: items.map((item) => item.path),
          target: state.path,
        }),
      });
      const name = data && data.name ? data.name : t('archive.default_name');
      toast(t('archive.created', { name }), 'success');
      state.selectionMode = false;
      state.selected.clear();
      await load(state.path, { silent: true, updateHash: false });
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      els.bulkArchiveBtn.disabled = selectedEntries().length === 0;
    }
  }

  // ------------------------------------------------------------ folder tree

  function isTreeDrawerMode() {
    return window.matchMedia('(max-width: 900px)').matches;
  }

  function applyTreeVisibility() {
    els.browser.classList.toggle('is-tree-hidden', !state.treeVisible);
    const active = isTreeDrawerMode()
      ? els.treePanel.classList.contains('is-open')
      : state.treeVisible;
    els.treeBtn.classList.toggle('is-active', active);
    els.treeBtn.setAttribute('aria-pressed', active ? 'true' : 'false');
    const label = isTreeDrawerMode()
      ? t(active ? 'toolbar.tree_close' : 'toolbar.tree_open')
      : t(state.treeVisible ? 'toolbar.tree_hide' : 'toolbar.tree_show');
    els.treeBtn.title = label;
    els.treeBtn.setAttribute('aria-label', label);
  }

  function setTreeDrawer(open) {
    els.treePanel.classList.toggle('is-open', open);
    els.treeBackdrop.hidden = !open;
    document.body.classList.toggle('tree-drawer-open', open);
    applyTreeVisibility();
  }

  function toggleTree() {
    if (isTreeDrawerMode()) {
      setTreeDrawer(!els.treePanel.classList.contains('is-open'));
      return;
    }
    state.treeVisible = !state.treeVisible;
    storageSet('hlfs:tree', state.treeVisible ? '1' : '0');
    applyTreeVisibility();
  }

  function treeNodeHTML(path, name, depth) {
    const expanded = state.treeExpanded.has(path);
    const dirs = state.treeChildren.get(path);
    const hasChildren = expanded || !dirs || (dirs && dirs.length > 0);
    const active = state.path === path;
    const root = path === '';
    const toggle = hasChildren
      ? `<button class="tree-toggle${expanded ? ' is-open' : ''}" type="button" data-tree-toggle="${esc(path)}" aria-label="${esc(t(expanded ? 'tree.collapse' : 'tree.expand', { name }))}" aria-expanded="${expanded}">${icon('chevron-right')}</button>`
      : '<span class="tree-toggle-spacer" aria-hidden="true"></span>';
    let children = '';
    if (expanded) {
      if (!dirs) {
        children = `<div class="tree-hint" style="--depth:${depth + 1}">${esc(t('tree.loading'))}</div>`;
      } else if (!dirs.length) {
        children = `<div class="tree-hint" style="--depth:${depth + 1}">${esc(t('tree.empty'))}</div>`;
      } else {
        children = dirs
          .map((entry) => treeNodeHTML(joinPath(path, entry.name), entry.name, depth + 1))
          .join('');
      }
    }
    return `<div class="tree-node" role="treeitem" aria-expanded="${expanded}">
      <div class="tree-row${active ? ' is-active' : ''}" style="--depth:${depth}">
        ${toggle}
        <button class="tree-label" type="button" data-tree-nav="${esc(path)}" title="${esc(name)}">
          ${icon(root ? 'harddrive' : 'folder')}<span>${esc(name)}</span>
        </button>
      </div>
      ${expanded ? `<div class="tree-children" role="group">${children}</div>` : ''}
    </div>`;
  }

  function renderTree(reveal = false) {
    if (!els.treeList) return;
    els.treeList.innerHTML = treeNodeHTML('', t('root.name'), 0);
    if (reveal) revealActiveTreeRow();
  }

  function revealActiveTreeRow() {
    const list = els.treeList;
    if (!list) return;
    const active = list.querySelector('.tree-row.is-active');
    if (!active) return;
    const listRect = list.getBoundingClientRect();
    const rowRect = active.getBoundingClientRect();
    if (rowRect.top < listRect.top) {
      list.scrollTop -= listRect.top - rowRect.top + 8;
    } else if (rowRect.bottom > listRect.bottom) {
      list.scrollTop += rowRect.bottom - listRect.bottom + 8;
    }
  }

  function loadTreeChildren(path) {
    if (state.treeChildren.has(path) || state.treeLoading.has(path)) return;
    state.treeLoading.add(path);
    renderTree();
    api(`/api/list?path=${encodeURIComponent(path)}`)
      .then((data) => {
        const dirs = (data.entries || [])
          .filter((entry) => entry.type === 'dir')
          .sort((a, b) => i18n.collator().compare(a.name, b.name));
        state.treeChildren.set(path, dirs);
      })
      .catch(() => {
        state.treeChildren.set(path, []);
      })
      .finally(() => {
        state.treeLoading.delete(path);
        renderTree(true);
      });
  }

  function expandTreeFor(path) {
    state.treeExpanded.add('');
    let acc = '';
    for (const part of path.split('/').filter(Boolean)) {
      acc = acc ? `${acc}/${part}` : part;
      state.treeExpanded.add(acc);
    }
    for (const expandedPath of state.treeExpanded) loadTreeChildren(expandedPath);
  }

  function toggleTreeNode(path) {
    if (state.treeExpanded.has(path)) {
      state.treeExpanded.delete(path);
    } else {
      state.treeExpanded.add(path);
      loadTreeChildren(path);
    }
    renderTree(true);
  }

  function treeNavigate(path) {
    if (isTreeDrawerMode()) setTreeDrawer(false);
    if (path === state.path) return;
    load(path);
  }

  function resetTree() {
    state.treeChildren.clear();
    state.treeLoading.clear();
    state.treeExpanded = new Set(['']);
    renderTree();
  }

  function renderAll() {
    document.title = state.path
      ? t('app.document_title', { name: lastSegment(state.path) })
      : t('app.title');
    renderCrumbs();
    renderStats();
    renderAuth();
    renderToolbar();
    applyView();
    renderFiles();
  }

  function showSkeletons() {
    els.skeletons.innerHTML = Array.from({ length: 8 }, () => '<div class="skeleton"><i></i><i></i></div>').join('');
    els.skeletons.hidden = false;
  }

  function hideSkeletons() {
    els.skeletons.hidden = true;
    els.skeletons.innerHTML = '';
  }

  // ------------------------------------------------------------------ load

  async function load(path, options = {}) {
    const token = ++loadToken;
    const previousPath = state.path;
    state.path = path;
    state.loading = true;
    if (options.updateHash) setHash(path);

    if (!options.silent) {
      state.query = '';
      state.entries = [];
      els.searchInput.value = '';
      els.searchClear.hidden = true;
      els.files.innerHTML = '';
      els.files.hidden = true;
      els.empty.hidden = true;
      closePathEditor();
      renderCrumbs();
      showSkeletons();
    } else {
      els.refreshBtn.classList.add('spinning');
    }

    try {
      const data = await api(`/api/list?path=${encodeURIComponent(path)}`);
      if (token !== loadToken) return;
      state.path = data.path;
      state.parent = data.parent;
      state.entries = data.entries;
      state.disk = data.disk;
      state.auth = Boolean(data.auth);
      state.user = data.user;
      state.role = data.role || null;
      if (!state.auth) state.clipboard = null;
      if (data.path !== previousPath) {
        state.selectionMode = false;
        state.selected.clear();
      } else {
        const existing = new Set(
          data.entries.map((entry) => joinPath(data.path, entry.name))
        );
        for (const selectedPath of Array.from(state.selected)) {
          if (!existing.has(selectedPath)) state.selected.delete(selectedPath);
        }
      }
      if (options.updateHash !== false) setHash(data.path, Boolean(options.replaceHash));
      document.title = data.path
        ? t('app.document_title', { name: lastSegment(data.path) })
        : t('app.title');
      hideSkeletons();
      renderAll();
      if (options.silent) {
        // Uploads and other mutations refresh the tree cache as well.
        state.treeChildren.clear();
        state.treeLoading.clear();
      }
      expandTreeFor(data.path);
      renderTree(true);
    } catch (error) {
      if (token !== loadToken) return;
      hideSkeletons();
      if (!options.silent) {
        els.files.innerHTML = '';
        els.files.hidden = true;
      }
      toast(error.message, 'error');
      if ((error.status === 404 || error.status === 403) && path !== '') {
        load('', { silent: true, replaceHash: true });
      }
    } finally {
      if (token === loadToken) {
        state.loading = false;
        els.refreshBtn.classList.remove('spinning');
      }
    }
  }

  let loadToken = 0;

  function refresh() {
    if (state.loading) return;
    load(state.path, { silent: true, updateHash: false });
  }

  // --------------------------------------------------------------- preview

  function openPreview(entry) {
    const path = joinPath(state.path, entry.name);
    const info = infoFor(entry);
    const kind = previewKind(entry);
    const token = ++state.previewToken;
    state.previewFile = entry;
    state.previewText = '';

    els.previewName.textContent = entry.name;
    els.previewMeta.textContent = `${info.label} · ${formatBytes(entry.size)} · ${formatDate(entry.mtime)}`;
    els.previewIcon.className = `preview-icon card-icon kind-${info.kind}`;
    els.previewIcon.innerHTML = icon(info.icon);
    els.previewDownload.href = downloadUrl(path);
    els.previewDownload.setAttribute('download', entry.name);
    els.previewCopy.hidden = true;
    els.previewBody.innerHTML = '';

    if (kind === 'image') {
      const img = document.createElement('img');
      img.src = rawUrl(path);
      img.alt = entry.name;
      img.decoding = 'async';
      els.previewBody.appendChild(img);
    } else if (kind === 'video') {
      const video = document.createElement('video');
      video.src = rawUrl(path);
      video.controls = true;
      video.preload = 'metadata';
      video.playsInline = true;
      els.previewBody.appendChild(video);
    } else if (kind === 'audio') {
      const wrap = document.createElement('div');
      wrap.className = 'audio-preview';
      wrap.innerHTML = `<div class="audio-art">${icon('audio')}</div><div class="audio-name"></div>`;
      $('.audio-name', wrap).textContent = entry.name;
      const audio = document.createElement('audio');
      audio.src = rawUrl(path);
      audio.controls = true;
      audio.preload = 'metadata';
      wrap.appendChild(audio);
      els.previewBody.appendChild(wrap);
    } else if (kind === 'pdf') {
      const frame = document.createElement('iframe');
      frame.src = rawUrl(path);
      frame.title = entry.name;
      els.previewBody.appendChild(frame);
    } else if (kind === 'text') {
      els.previewCopy.hidden = false;
      const loading = document.createElement('div');
      loading.className = 'preview-loading';
      loading.innerHTML = `<span class="spinner"></span><span>${esc(t('preview.loading'))}</span>`;
      els.previewBody.appendChild(loading);
      loadTextPreview(path, entry, token);
    } else {
      els.previewBody.innerHTML = `<div class="unsupported-preview">
        <div class="card-icon kind-${info.kind}">${icon(info.icon)}</div>
        <h3>${esc(t('preview.unsupported_title'))}</h3>
        <p>${esc(t('preview.unsupported_text'))}</p>
        <a class="btn primary" href="${downloadUrl(path)}" download>${icon('download')}<span>${esc(t('preview.download_file'))}</span></a>
      </div>`;
    }
    openModal(els.previewModal);
  }

  async function loadTextPreview(path, entry, token) {
    try {
      const data = await api(`/api/text?path=${encodeURIComponent(path)}`);
      if (token !== state.previewToken || !state.previewFile) return;
      state.previewText = data.text;
      const pre = document.createElement('pre');
      pre.className = 'text-preview';
      pre.textContent = data.text;
      if (data.truncated) {
        const note = document.createElement('span');
        note.className = 'more-note';
        note.textContent = t('preview.truncated', {
          shown: formatBytes(data.text.length),
          total: formatBytes(data.size),
        });
        pre.appendChild(note);
      }
      els.previewBody.innerHTML = '';
      els.previewBody.appendChild(pre);
    } catch (error) {
      if (token !== state.previewToken) return;
      els.previewBody.innerHTML = '';
      const box = document.createElement('div');
      box.className = 'preview-loading';
      box.innerHTML = `<div class="card-icon kind-${infoFor(entry).kind}">${icon(infoFor(entry).icon)}</div><span></span>`;
      $('span', box).textContent = error.message;
      els.previewBody.appendChild(box);
    }
  }

  async function copyPreviewText() {
    if (!state.previewText) return;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(state.previewText);
      } else {
        const area = document.createElement('textarea');
        area.value = state.previewText;
        area.style.position = 'fixed';
        area.style.opacity = '0';
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        area.remove();
      }
      toast(t('preview.copy_done'), 'success');
    } catch {
      toast(t('preview.copy_failed'), 'error');
    }
  }

  // ------------------------------------------------------ folders & deletion

  function openAction(mode, targetPath = '', currentName = '') {
    state.actionMode = mode;
    state.actionTarget = targetPath;
    state.actionParent = state.path;
    const isRename = mode === 'rename';
    els.actionTitle.textContent = t(isRename ? 'action.rename' : 'action.new_folder');
    els.actionSubtitle.textContent = t(
      isRename ? 'action.rename_subtitle' : 'action.mkdir_subtitle'
    );
    els.actionLabel.textContent = t(isRename ? 'action.rename_label' : 'action.name_label');
    els.actionSubmit.textContent = t(isRename ? 'common.save' : 'action.create');
    els.actionInput.value = isRename ? currentName : '';
    els.actionError.hidden = true;
    els.actionSubmit.disabled = false;
    openModal(els.actionModal);
    if (isRename) {
      const dot = currentName.lastIndexOf('.');
      setTimeout(() => {
        if (dot > 0) els.actionInput.setSelectionRange(0, dot);
        else els.actionInput.select();
      }, 80);
    } else {
      setTimeout(() => els.actionInput.select(), 80);
    }
  }

  async function submitAction(event) {
    event.preventDefault();
    const name = els.actionInput.value.trim();
    els.actionError.hidden = true;
    if (!name) {
      els.actionError.textContent = t('action.name_required');
      els.actionError.hidden = false;
      els.actionInput.focus();
      return;
    }
    const mode = state.actionMode;
    const oldLabel = els.actionSubmit.textContent;
    els.actionSubmit.disabled = true;
    els.actionSubmit.textContent = t('common.saving');
    try {
      if (mode === 'mkdir') {
        await api('/api/mkdir', {
          method: 'POST',
          body: JSON.stringify({ path: state.actionParent, name }),
        });
        toast(t('action.created', { name }), 'success');
      } else {
        await api('/api/rename', {
          method: 'POST',
          body: JSON.stringify({ path: state.actionTarget, name }),
        });
        toast(t('action.renamed', { name }), 'success');
      }
      closeModal(els.actionModal);
      await load(state.path, { silent: true, updateHash: false });
    } catch (error) {
      els.actionError.textContent = error.message;
      els.actionError.hidden = false;
    } finally {
      els.actionSubmit.disabled = false;
      els.actionSubmit.textContent = oldLabel;
    }
  }

  function confirmDelete(path, name, type) {
    confirmDeleteItems([{ path, name, type }]);
  }

  function confirmDeleteSelection() {
    const items = selectedEntries();
    if (items.length) confirmDeleteItems(items);
  }

  function confirmDeleteItems(items) {
    if (!items.length) return;
    if (items.length === 1) {
      const item = items[0];
      const isDir = item.type === 'dir';
      els.confirmTitle.textContent = t(
        isDir ? 'confirm.delete_folder' : 'confirm.delete_file'
      );
      els.confirmText.innerHTML = t(
        isDir ? 'confirm.delete_folder_text' : 'confirm.delete_file_text',
        { name: `<b>${esc(item.name)}</b>` }
      );
    } else {
      els.confirmTitle.textContent = t('confirm.delete_selection');
      els.confirmText.innerHTML = t('confirm.delete_selection_text', {
        count: `<b>${items.length}</b>`,
      });
    }
    state.confirmAction = { kind: 'files', items };
    els.confirmOk.disabled = false;
    els.confirmOk.textContent = t('common.delete');
    openModal(els.confirmModal);
  }

  function confirmUserDelete(username) {
    els.confirmTitle.textContent = t('users.confirm_delete_title');
    els.confirmText.innerHTML = t('users.confirm_delete_text', {
      name: `<b>${esc(username)}</b>`,
    });
    state.confirmAction = { kind: 'user', username };
    els.confirmOk.disabled = false;
    els.confirmOk.textContent = t('common.delete');
    openModal(els.confirmModal);
  }

  async function performDelete() {
    if (!state.confirmAction) return;
    const action = state.confirmAction;
    els.confirmOk.disabled = true;
    els.confirmOk.textContent = t('common.deleting');
    try {
      if (action.kind === 'user') {
        await deleteUser(action.username);
      } else {
        const items = action.items || [];
        const body =
          items.length === 1
            ? { path: items[0].path }
            : { paths: items.map((item) => item.path) };
        const data = await api('/api/delete', {
          method: 'POST',
          body: JSON.stringify(body),
        });
        if (items.length === 1) {
          toast(t('delete.done', { name: items[0].name }), 'success');
        } else {
          const deleted = data && typeof data.deleted === 'number' ? data.deleted : items.length;
          const errors = data && Array.isArray(data.errors) ? data.errors : [];
          if (deleted) toast(t('delete.done_many', { count: deleted }), 'success');
          if (errors.length) toast(t('delete.failed_many', { count: errors.length }), 'error');
        }
        state.selected.clear();
        await load(state.path, { silent: true, updateHash: false });
      }
      closeModal(els.confirmModal);
      state.confirmAction = null;
      els.confirmOk.disabled = false;
      els.confirmOk.textContent = t('common.delete');
    } catch (error) {
      els.confirmOk.disabled = false;
      els.confirmOk.textContent = t('common.delete');
      toast(error.message, 'error');
    }
  }

  // --------------------------------------------------------------- clipboard

  function setClipboard(mode, items) {
    if (!state.auth || !items.length) return;
    state.clipboard = {
      mode,
      items: items.map((item) => ({ path: item.path, name: item.name, type: item.type })),
      name: items.length === 1
        ? items[0].name
        : t('clip.objects', { count: items.length }),
    };
    state.selectionMode = false;
    state.selected.clear();
    renderToolbar();
    renderFiles();
    const key =
      mode === 'cut'
        ? items.length === 1
          ? 'clip.cut'
          : 'clip.cut_many'
        : items.length === 1
          ? 'clip.copied'
          : 'clip.copied_many';
    toast(
      t(key, { name: items[0].name, count: items.length }),
      'success'
    );
  }

  function copyEntry(path, name, type) {
    setClipboard('copy', [{ path, name, type }]);
  }

  async function extractArchive(path, name, button) {
    if (button) {
      button.disabled = true;
      button.classList.add('is-busy');
    }
    try {
      const data = await api('/api/extract', {
        method: 'POST',
        body: JSON.stringify({ path }),
      });
      const folder = data && data.name ? data.name : name;
      toast(t('archive.extracted', { name: folder }), 'success');
      await load(state.path, { silent: true, updateHash: false });
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      if (button && button.isConnected) {
        button.disabled = false;
        button.classList.remove('is-busy');
      }
    }
  }

  function copySelection(mode) {
    setClipboard(mode, selectedEntries());
  }

  async function pasteClipboard() {
    const clip = state.clipboard;
    if (!clip || !Array.isArray(clip.items) || !clip.items.length || !state.auth) return;
    els.pasteBtn.disabled = true;
    try {
      const data = await api(clip.mode === 'cut' ? '/api/move' : '/api/copy', {
        method: 'POST',
        body: JSON.stringify({
          paths: clip.items.map((item) => item.path),
          target: state.path,
        }),
      });
      const results = data && Array.isArray(data.results) ? data.results : [];
      const errors = data && Array.isArray(data.errors) ? data.errors : [];
      const single = clip.items.length === 1;
      const params = { name: clip.items[0].name, count: clip.items.length };
      if (results.length) {
        toast(
          t(clip.mode === 'cut' ? (single ? 'clip.moved' : 'clip.moved_many') : single ? 'clip.pasted' : 'clip.pasted_many', params),
          'success'
        );
      }
      if (errors.length) toast(t('clip.failed_many', { count: errors.length }), 'error');
      if (clip.mode === 'cut') state.clipboard = null;
      await load(state.path, { silent: true, updateHash: false });
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      els.pasteBtn.disabled = false;
    }
  }

  // ---------------------------------------------------------------- uploads

  function hasFiles(event) {
    const transfer = event.dataTransfer;
    if (!transfer) return false;
    return Array.from(transfer.types || []).includes('Files');
  }

  function updateUploadSummary() {
    const total = els.uploadList.children.length;
    const done = $$('.upload-item.done, .upload-item.error', els.uploadList).length;
    els.uploadSummary.textContent = total ? t('upload.progress', { done, total }) : '';
  }

  function scheduleUploadHide(generation) {
    setTimeout(() => {
      if (generation === state.uploadGen && state.uploadsActive === 0) {
        els.uploadPanel.hidden = true;
      }
    }, 5200);
  }

  function queueUploads(fileList, targetPath) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const target = targetPath === undefined ? state.path : targetPath;
    if (!state.auth) {
      toast(t('upload.login_required'), 'info');
      openLogin();
      return;
    }
    const generation = ++state.uploadGen;
    els.uploadPanel.hidden = false;
    updateUploadSummary();

    (async () => {
      let success = 0;
      let failed = 0;
      for (const file of files) {
        const info = infoFor({ type: 'file', ext: (file.name.split('.').pop() || '').toLowerCase() });
        const item = document.createElement('div');
        item.className = 'upload-item';
        item.innerHTML = `<span class="u-icon kind-${info.kind}">${icon(info.icon)}</span>
          <div class="u-info"><div class="u-name"></div><div class="u-bar"><i></i></div></div>
          <span class="u-pct">0%</span><span class="u-status">${icon('check')}</span>`;
        $('.u-name', item).textContent = file.name;
        els.uploadList.appendChild(item);
        els.uploadList.scrollTop = els.uploadList.scrollHeight;
        state.uploadsActive += 1;
        updateUploadSummary();
        item.dataset.generation = String(generation);
        try {
          const result = await uploadOne(file, target, item);
          success += 1;
          item.classList.add('done');
          item.querySelector('.u-bar i').style.width = '100%';
          item.querySelector('.u-pct').textContent = '100%';
          if (result && result.files && result.files[0] && result.files[0].name !== file.name) {
            $('.u-name', item).textContent = result.files[0].name;
          }
        } catch (error) {
          failed += 1;
          item.classList.add('error');
          item.querySelector('.u-status').innerHTML = icon('alert');
          item.querySelector('.u-pct').textContent = '!';
          item.title = error.message;
          toast(`${file.name}: ${error.message}`, 'error');
        } finally {
          state.uploadsActive = Math.max(0, state.uploadsActive - 1);
          updateUploadSummary();
          if (generation === state.uploadGen && state.uploadsActive === 0) {
            scheduleUploadHide(generation);
          }
        }
      }
      if (success) {
        toast(tp('upload.uploaded', success), 'success');
        if (state.path === target) {
          await load(state.path, { silent: true, updateHash: false });
        }
      }
      if (failed && generation === state.uploadGen) {
        els.uploadSummary.textContent = t('upload.summary_errors', { done: success, failed });
      }
    })();
  }

  function uploadOne(file, targetPath, item) {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open('POST', `/api/upload?path=${encodeURIComponent(targetPath)}`);
      xhr.withCredentials = true;
      const bar = item.querySelector('.u-bar i');
      const pct = item.querySelector('.u-pct');
      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable) return;
        const percent = Math.min(100, Math.round((event.loaded / event.total) * 100));
        bar.style.width = `${percent}%`;
        pct.textContent = `${percent}%`;
      };
      xhr.onload = () => {
        let data = null;
        try {
          data = JSON.parse(xhr.responseText);
        } catch {
          /* ignore */
        }
        if (xhr.status >= 200 && xhr.status < 300) {
          resolve(data);
        } else {
          const error = new Error(
            i18n.errorText(
              data && data.code,
              data && data.params,
              (data && data.error) || t('common.error', { status: xhr.status })
            )
          );
          error.code = data && data.code;
          error.params = data && data.params;
          error.status = xhr.status;
          reject(error);
        }
      };
      xhr.onerror = () => reject(new Error(t('upload.network')));
      xhr.onabort = () => reject(new Error(t('upload.aborted')));
      xhr.ontimeout = () => reject(new Error(t('upload.timeout')));
      const form = new FormData();
      form.append('files', file, file.name);
      xhr.send(form);
    });
  }

  // ----------------------------------------------------------------- events

  function bindEvents() {
    els.authArea.addEventListener('click', (event) => {
      if (event.target.closest('#langBtn')) {
        toggleLanguageMenu();
        return;
      }
      const langOption = event.target.closest('[data-lang]');
      if (langOption) {
        closeLanguageMenu();
        i18n.setLocale(langOption.dataset.lang);
        return;
      }
      if (event.target.closest('#themeBtn')) toggleTheme();
      if (event.target.closest('#passwordBtn')) openPassword('self');
      if (event.target.closest('#settingsBtn')) openSettings();
      if (event.target.closest('#loginBtn')) openLogin();
      if (event.target.closest('#logoutBtn')) logout();
    });

    els.authArea.addEventListener('keydown', (event) => {
      if (!event.target.closest('#langMenu')) return;
      const options = $$('.lang-option', els.authArea);
      const index = options.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        options[(index + 1) % options.length]?.focus({ preventScroll: true });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        options[(index - 1 + options.length) % options.length]?.focus({ preventScroll: true });
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0]?.focus({ preventScroll: true });
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1]?.focus({ preventScroll: true });
      }
    });

    els.crumbs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-nav]');
      if (!button) return;
      if (button.hasAttribute('data-edit-path')) {
        openPathEditor();
        return;
      }
      load(button.dataset.nav);
    });

    if (els.pathEditForm) {
      els.pathEditForm.addEventListener('submit', (event) => {
        event.preventDefault();
        submitPathEditor();
      });
    }

    if (els.pathEditInput) {
      els.pathEditInput.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closePathEditor();
        }
      });
      els.pathEditInput.addEventListener('blur', () => {
        setTimeout(() => {
          if (document.activeElement !== els.pathEditInput) closePathEditor();
        }, 80);
      });
    }

    els.backBtn.addEventListener('click', () => {
      if (state.parent !== null) load(state.parent);
    });

    els.files.addEventListener('click', (event) => {
      const stopTarget = event.target.closest('[data-stop]');
      if (stopTarget) {
        event.stopPropagation();
        if (stopTarget.dataset.action === 'rename') {
          openAction('rename', stopTarget.dataset.path, stopTarget.dataset.name);
        } else if (stopTarget.dataset.action === 'delete') {
          confirmDelete(stopTarget.dataset.path, stopTarget.dataset.name, stopTarget.dataset.type);
        } else if (stopTarget.dataset.action === 'extract') {
          extractArchive(stopTarget.dataset.path, stopTarget.dataset.name, stopTarget);
        } else if (stopTarget.dataset.action === 'copy') {
          copyEntry(stopTarget.dataset.path, stopTarget.dataset.name, stopTarget.dataset.type);
        }
        return;
      }
      const card = event.target.closest('.card');
      if (!card) return;
      if (state.selectionMode) {
        toggleSelection(card.dataset.path);
        return;
      }
      if (card.dataset.type === 'dir') {
        load(card.dataset.path);
      } else {
        const entry = state.entries.find((item) => item.name === card.dataset.name);
        if (entry) openPreview(entry);
      }
    });

    els.files.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      if (event.target.closest('[data-stop]')) return;
      const card = event.target.closest('.card');
      if (!card) return;
      event.preventDefault();
      if (state.selectionMode) {
        toggleSelection(card.dataset.path);
        return;
      }
      if (card.dataset.type === 'dir') load(card.dataset.path);
      else {
        const entry = state.entries.find((item) => item.name === card.dataset.name);
        if (entry) openPreview(entry);
      }
    });

    // Dropping files directly onto a folder card uploads into that folder.
    els.files.addEventListener('dragover', (event) => {
      const card = event.target.closest('.card[data-type="dir"]');
      if (!card || !state.auth || !hasFiles(event)) return;
      event.preventDefault();
      card.classList.add('is-drop-target');
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });

    els.files.addEventListener('dragleave', (event) => {
      const card = event.target.closest('.card');
      if (card) card.classList.remove('is-drop-target');
    });

    els.files.addEventListener('drop', (event) => {
      const card = event.target.closest('.card[data-type="dir"]');
      if (!card || !state.auth || !hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      card.classList.remove('is-drop-target');
      const files = Array.from(event.dataTransfer.files || []);
      const target = joinPath(state.path, card.dataset.name);
      queueUploads(files, target);
    });

    els.emptyActions.addEventListener('click', (event) => {
      if (event.target.closest('#emptyUpload')) els.fileInput.click();
      else if (event.target.closest('#emptyNewFolder')) openAction('mkdir');
      else if (event.target.closest('#emptyLogin')) openLogin();
      else if (event.target.closest('#emptyClear')) resetSearch();
    });

    els.uploadBtn.addEventListener('click', () => els.fileInput.click());
    els.pasteBtn.addEventListener('click', pasteClipboard);
    els.newFolderBtn.addEventListener('click', () => openAction('mkdir'));
    els.refreshBtn.addEventListener('click', refresh);
    els.selectBtn.addEventListener('click', () => toggleSelectionMode());
    els.selectAllBtn.addEventListener('click', selectAllVisible);
    els.selectionClearBtn.addEventListener('click', () => {
      state.selected.clear();
      renderFiles();
    });
    els.selectionDoneBtn.addEventListener('click', () => toggleSelectionMode(false));
    els.bulkDownloadBtn.addEventListener('click', downloadSelection);
    els.bulkArchiveBtn.addEventListener('click', compressSelection);
    els.bulkCopyBtn.addEventListener('click', () => copySelection('copy'));
    els.bulkCutBtn.addEventListener('click', () => copySelection('cut'));
    els.bulkDeleteBtn.addEventListener('click', confirmDeleteSelection);

    els.viewBtn.addEventListener('click', () => {
      state.view = state.view === 'grid' ? 'list' : 'grid';
      storageSet('hlfs:view', state.view);
      applyView();
    });

    els.treeBtn.addEventListener('click', toggleTree);
    els.treeClose.addEventListener('click', () => setTreeDrawer(false));
    els.treeBackdrop.addEventListener('click', () => setTreeDrawer(false));
    els.treeList.addEventListener('click', (event) => {
      const toggle = event.target.closest('[data-tree-toggle]');
      if (toggle) {
        toggleTreeNode(toggle.dataset.treeToggle);
        return;
      }
      const nav = event.target.closest('[data-tree-nav]');
      if (nav) treeNavigate(nav.dataset.treeNav);
    });

    window.addEventListener('resize', () => {
      if (!isTreeDrawerMode() && els.treePanel.classList.contains('is-open')) {
        setTreeDrawer(false);
      }
      applyTreeVisibility();
    });

    els.sortSelect.addEventListener('change', () => {
      state.sort = els.sortSelect.value;
      storageSet('hlfs:sort', state.sort);
      renderToolbar();
      renderFiles();
    });

    els.sortTrigger.addEventListener('click', (event) => {
      event.stopPropagation();
      if (els.sortMenu.hidden) openSortMenu();
      else closeSortMenu(true);
    });

    els.sortTrigger.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      if (els.sortMenu.hidden) openSortMenu();
      const options = $$('.sort-option', els.sortMenu);
      const current = options.findIndex((option) => option.classList.contains('is-active'));
      const index =
        event.key === 'ArrowUp'
          ? current > 0
            ? current - 1
            : options.length - 1
          : current >= 0
            ? current
            : 0;
      if (options[index]) options[index].focus({ preventScroll: true });
    });

    els.sortMenu.addEventListener('click', (event) => {
      const option = event.target.closest('.sort-option');
      if (option) selectSort(option.dataset.value);
    });

    els.sortMenu.addEventListener('keydown', (event) => {
      const options = $$('.sort-option', els.sortMenu);
      const index = options.indexOf(document.activeElement);
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        options[(index + 1) % options.length]?.focus({ preventScroll: true });
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        options[(index - 1 + options.length) % options.length]?.focus({ preventScroll: true });
      } else if (event.key === 'Home') {
        event.preventDefault();
        options[0]?.focus({ preventScroll: true });
      } else if (event.key === 'End') {
        event.preventDefault();
        options[options.length - 1]?.focus({ preventScroll: true });
      } else if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectSort(document.activeElement?.dataset.value);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        closeSortMenu(true);
      } else if (event.key === 'Tab') {
        closeSortMenu();
      }
    });

    document.addEventListener('click', (event) => {
      if (!event.target.closest('#sortWrap')) closeSortMenu();
      if (!event.target.closest('#langWrap')) closeLanguageMenu();
    });

    els.sortDirBtn.addEventListener('click', () => {
      state.dir = state.dir === 1 ? -1 : 1;
      storageSet('hlfs:dir', state.dir === 1 ? 'asc' : 'desc');
      renderToolbar();
      renderFiles();
    });

    let searchTimer = 0;
    els.searchInput.addEventListener('input', () => {
      clearTimeout(searchTimer);
      const value = els.searchInput.value;
      els.searchClear.hidden = !value;
      searchTimer = setTimeout(() => {
        state.query = value;
        renderFiles();
      }, 90);
    });

    els.searchInput.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        resetSearch();
        els.searchInput.blur();
      }
    });

    els.searchClear.addEventListener('click', () => {
      resetSearch();
      els.searchInput.focus();
    });

    els.loginForm.addEventListener('submit', handleLogin);

    els.passToggle.addEventListener('click', () => {
      const showing = els.loginPass.type === 'text';
      els.loginPass.type = showing ? 'password' : 'text';
      els.passToggle.innerHTML = icon(showing ? 'eye' : 'eye-off');
      els.passToggle.setAttribute(
        'aria-label',
        t(showing ? 'login.show_password' : 'login.hide_password')
      );
      els.loginPass.focus();
    });

    els.actionForm.addEventListener('submit', submitAction);
    els.actionInput.addEventListener('input', () => {
      els.actionError.hidden = true;
    });

    els.settingsTabs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-settings-tab]');
      if (button) activateSettingsTab(button.dataset.settingsTab);
    });

    els.settingsTabs.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      const tabs = $$('[data-settings-tab]', els.settingsTabs);
      const current = tabs.indexOf(event.target.closest('[data-settings-tab]'));
      if (current === -1) return;
      event.preventDefault();
      const next = tabs[(current + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      activateSettingsTab(next.dataset.settingsTab);
      next.focus();
    });

    els.settingsForm.addEventListener('submit', saveSettings);
    els.settingsPath.addEventListener('input', () => {
      els.settingsError.hidden = true;
      updateSettingsPreview();
    });
    els.settingsBrowse.addEventListener('click', () => {
      if (!els.folderPicker.hidden) {
        els.folderPicker.hidden = true;
        return;
      }
      const path = els.settingsPath.value.trim().replace(/^\/+|\/+$/g, '');
      browseSettings(path);
    });
    els.pickerUp.addEventListener('click', () => {
      if (!els.pickerUp.disabled) browseSettings(els.pickerUp.dataset.path || '');
    });
    els.pickerCrumbs.addEventListener('click', (event) => {
      const button = event.target.closest('[data-picker]');
      if (button) browseSettings(button.dataset.picker);
    });
    els.pickerList.addEventListener('click', (event) => {
      const button = event.target.closest('[data-picker]');
      if (button) browseSettings(button.dataset.picker);
    });
    els.pickerChoose.addEventListener('click', () => {
      els.settingsPath.value = state.settingsPicker;
      els.settingsError.hidden = true;
      els.folderPicker.hidden = true;
      updateSettingsPreview();
    });

    els.confirmOk.addEventListener('click', performDelete);
    els.previewCopy.addEventListener('click', copyPreviewText);

    els.userForm.addEventListener('submit', addUser);
    els.userName.addEventListener('input', () => {
      els.userFormError.hidden = true;
    });
    els.userPass.addEventListener('input', () => {
      els.userFormError.hidden = true;
    });
    els.userPassToggle.addEventListener('click', () => {
      const showing = els.userPass.type === 'text';
      setUserPassVisible(!showing);
      els.userPass.focus();
    });
    els.passwordForm.addEventListener('submit', submitPassword);
    const passwordToggles = [
      [els.passwordCurrent, els.passwordCurrentToggle],
      [els.passwordNew, els.passwordNewToggle],
      [els.passwordRepeat, els.passwordRepeatToggle],
    ];
    passwordToggles.forEach(([input, button]) => {
      if (!input || !button) return;
      button.addEventListener('click', () => {
        const showing = input.type === 'text';
        setPassVisible(input, button, !showing);
        input.focus();
      });
      input.addEventListener('input', () => {
        els.passwordError.hidden = true;
      });
    });
    els.usersPrev.addEventListener('click', () => {
      if (state.usersPage > 1) setUsersPage(state.usersPage - 1);
    });
    els.usersNext.addEventListener('click', () => {
      const pageCount = Math.max(1, Math.ceil(state.users.length / USERS_PAGE_SIZE));
      if (state.usersPage < pageCount) setUsersPage(state.usersPage + 1);
    });
    els.usersList.addEventListener('click', (event) => {
      const reset = event.target.closest('[data-user-reset]');
      if (reset) {
        openPassword('reset', reset.dataset.userReset);
        return;
      }
      const button = event.target.closest('[data-user-delete]');
      if (button) confirmUserDelete(button.dataset.userDelete);
    });

    els.uploadClose.addEventListener('click', () => {
      els.uploadPanel.hidden = true;
    });

    els.fileInput.addEventListener('change', () => {
      queueUploads(els.fileInput.files, state.path);
      els.fileInput.value = '';
    });

    // modal closing: buttons and backdrop clicks
    document.addEventListener('click', (event) => {
      const closer = event.target.closest('[data-close]');
      if (closer) {
        closeModal(closer.closest('.modal-backdrop'));
        return;
      }
      if (event.target.classList && event.target.classList.contains('modal-backdrop')) {
        closeModal(event.target);
      }
    });

    // keyboard shortcuts
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        const langMenu = $('#langMenu');
        if (langMenu && !langMenu.hidden) {
          closeLanguageMenu(true);
          event.preventDefault();
          return;
        }
        const open = $$('.modal-backdrop:not([hidden])');
        if (open.length) {
          closeModal(open[open.length - 1]);
          event.preventDefault();
        } else if (state.query) {
          resetSearch();
        } else if (els.treePanel.classList.contains('is-open')) {
          setTreeDrawer(false);
        } else if (state.selectionMode) {
          toggleSelectionMode(false);
        }
        return;
      }
      if (isTypingTarget(event.target)) return;
      if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey) {
        event.preventDefault();
        els.searchInput.focus();
        els.searchInput.select();
        return;
      }
      if ((event.key === 'r' || event.key === 'R' || event.key === 'к' || event.key === 'К') && !event.ctrlKey && !event.metaKey) {
        event.preventDefault();
        refresh();
      }
    });

    // drag & drop overlay (authorized users only)
    let dragDepth = 0;
    window.addEventListener('dragenter', (event) => {
      if (!state.auth || !hasFiles(event)) return;
      event.preventDefault();
      dragDepth += 1;
      els.dropHint.textContent = t('drop.hint');
      els.dropOverlay.hidden = false;
    });

    window.addEventListener('dragover', (event) => {
      if (!state.auth || !hasFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    });

    window.addEventListener('dragleave', () => {
      if (els.dropOverlay.hidden) return;
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) els.dropOverlay.hidden = true;
    });

    window.addEventListener('drop', (event) => {
      if (!state.auth || !hasFiles(event)) return;
      event.preventDefault();
      dragDepth = 0;
      els.dropOverlay.hidden = true;
      const files = Array.from(event.dataTransfer.files || []);
      if (!files.length) return;
      queueUploads(files, state.path);
    });

    window.addEventListener('hashchange', () => {
      const path = pathFromHash();
      if (path !== state.path) load(path, { updateHash: false });
    });

    window.addEventListener('pageshow', (event) => {
      if (event.persisted) refresh();
    });
  }

  function resetSearch() {
    state.query = '';
    els.searchInput.value = '';
    els.searchClear.hidden = true;
    renderFiles();
  }

  // -------------------------------------------------------------------- init

  async function init() {
    await i18n.init();
    i18n.onChange(refreshLanguage);
    const initialTheme = document.documentElement.dataset.theme;
    if (initialTheme !== 'light' && initialTheme !== 'dark') {
      const prefersLight = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches;
      applyTheme(prefersLight ? 'light' : 'dark', false);
    }
    setupTooltips();
    buildSortMenu();
    bindEvents();
    applyView();
    applyTreeVisibility();
    expandTreeFor(pathFromHash());
    renderTree();
    renderToolbar();
    const initial = pathFromHash();
    load(initial, { updateHash: true, replaceHash: true });
  }

  init();
})();
