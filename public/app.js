(() => {
  const socket = io();

  // State
  let myRole = null;
  let currentPin = null;
  let mySessionToken = null;
  let messages = [];
  let peerInfo = { online: false, lastSeen: null, showPresence: true };
  let isPeerTyping = false;
  let typingTimer = null;
  let replyTarget = null;
  let editTarget = null;
  let activeMenuMsg = null;
  let unreadWhileScrolled = 0;

  let galleryType = 'image';
  let galleryTag = '';
  let galleryItems = [];
  let galleryTags = [];
  let galleryTagsSignature = null;
  let galleryFetchSeq = 0;
  const GALLERY_PAGE_SIZE = 36;
  const GALLERY_CACHE_TTL_MS = 25000;
  let galleryHasMore = false;
  let galleryNextOffset = 0;
  let galleryLoadingMore = false;
  let gallerySeenKeys = new Set();
  const galleryCache = new Map();
  let gallerySentinel = null;
  let gallerySentinelObserver = null;
  let galleryMode = { type: 'send', targetMessageId: null };
  let previewItem = null;
  let clearArmedTimer = null;
  let deletePreviewArmedTimer = null;
  let leftRoomLocally = false;

  // Upload page state
  // Developer upload PIN is verified server-side via /api/auth/verify-upload-pin (never stored in client code).
  let uploadPinUnlocked = false;
  let uploadPageType = 'image';
  let uploadPageSelectedTags = [];
  let uploadPageFiles = [];
  let knownTags = [];
  let uploadPageBusy = false;

  let settings = {
    showPresence: true,
    notifications: true,
    darkTheme: true
  };

  // Elements
  const metaThemeColor = document.getElementById('meta-theme-color');
  const lobbyScreen = document.getElementById('lobby-screen');
  const lobbyActions = document.getElementById('lobby-actions');
  const hostPanel = document.getElementById('host-panel');
  const joinPanel = document.getElementById('join-panel');
  const rejoinPanel = document.getElementById('rejoin-panel');
  const rejoinPinText = document.getElementById('rejoin-pin-text');
  const rejoinError = document.getElementById('rejoin-error');
  const btnRejoinRoom = document.getElementById('btn-rejoin-room');
  const btnRejoinLeave = document.getElementById('btn-rejoin-leave');
  const hostPinEl = document.getElementById('host-pin');
  const joinForm = document.getElementById('join-form');
  const otpBoxes = Array.from(document.querySelectorAll('.otp-box'));
  const joinError = document.getElementById('join-error');

  const chatScreen = document.getElementById('chat-screen');
  const peerAvatar = document.getElementById('peer-avatar');
  const presenceDot = document.getElementById('presence-dot');
  const peerName = document.getElementById('peer-name');
  const peerStatus = document.getElementById('peer-status');
  const roomPinText = document.getElementById('room-pin-text');
  const messagesContainer = document.getElementById('messages-container');
  const messagesList = document.getElementById('messages-list');
  const emptyChat = document.getElementById('empty-chat');
  const emptyPinHint = document.getElementById('empty-pin-hint');
  const typingBubble = document.getElementById('typing-bubble');
  const scrollFab = document.getElementById('scroll-fab');
  const unreadBadge = document.getElementById('unread-badge');

  const replyBanner = document.getElementById('reply-banner');
  const replyBannerText = document.getElementById('reply-banner-text');
  const editBanner = document.getElementById('edit-banner');
  const editBannerText = document.getElementById('edit-banner-text');
  const messageInput = document.getElementById('message-input');

  const msgMenuBackdrop = document.getElementById('msg-menu-backdrop');
  const msgMenu = document.getElementById('msg-menu');
  const msgMenuEmojiList = document.getElementById('msg-menu-emoji-list');
  const btnMenuCopy = document.getElementById('btn-menu-copy');
  const btnMenuEdit = document.getElementById('btn-menu-edit');
  const btnMenuUnsend = document.getElementById('btn-menu-unsend');

  const galleryBackdrop = document.getElementById('gallery-backdrop');
  const gallerySheet = document.getElementById('gallery-sheet');
  const galleryHandle = document.getElementById('gallery-handle');
  const galleryModePill = document.getElementById('gallery-mode-pill');
  const galleryTypeTabs = document.getElementById('gallery-type-tabs');
  const galleryTagsEl = document.getElementById('gallery-tags');
  const galleryTagStrip1 = document.getElementById('gallery-tag-strip-1');
  const galleryTagStrip2 = document.getElementById('gallery-tag-strip-2');
  const galleryGrid = document.getElementById('gallery-grid');
  const galleryEmpty = document.getElementById('gallery-empty');
  const galleryEmptyTitle = document.getElementById('gallery-empty-title');
  const galleryEmptyDesc = document.getElementById('gallery-empty-desc');

  const uploadPinModal = document.getElementById('upload-pin-modal');
  const uploadPinForm = document.getElementById('upload-pin-form');
  const uploadPinInput = document.getElementById('upload-pin-input');
  const uploadPinError = document.getElementById('upload-pin-error');
  const btnCloseUploadPin = document.getElementById('btn-close-upload-pin');
  const btnCancelUploadPin = document.getElementById('btn-cancel-upload-pin');

  const uploadPage = document.getElementById('upload-page');
  const btnOpenUploadPage = document.getElementById('btn-open-upload-page');
  const btnCloseUploadPage = document.getElementById('btn-close-upload-page');
  const uploadPageTypes = document.getElementById('upload-page-types');
  const uploadPageTagList = document.getElementById('upload-page-tag-list');
  const uploadPageNewTag = document.getElementById('upload-page-new-tag');
  const btnUploadPageAddTag = document.getElementById('btn-upload-page-add-tag');
  const uploadPageDropzone = document.getElementById('upload-page-dropzone');
  const uploadPageFileInput = document.getElementById('upload-page-file-input');
  const uploadPageFileList = document.getElementById('upload-page-file-list');
  const uploadPageProgress = document.getElementById('upload-page-progress');
  const uploadPageProgressBar = document.getElementById('upload-page-progress-bar');
  const btnUploadPageSubmit = document.getElementById('btn-upload-page-submit');
  const uploadPageSubmitLabel = document.getElementById('upload-page-submit-label');

  const previewModal = document.getElementById('preview-modal');
  const previewTitle = document.getElementById('preview-title');
  const previewMediaWrap = document.getElementById('preview-media-wrap');
  const previewCaption = document.getElementById('preview-caption');
  const previewCategoryGroup = document.getElementById('preview-category-group');
  const previewTagsList = document.getElementById('preview-tags-list');
  const previewTagSelect = document.getElementById('preview-tag-select');
  const btnPreviewAddTag = document.getElementById('btn-preview-add-tag');
  const btnPreviewFav = document.getElementById('btn-preview-fav');
  const btnPreviewDelete = document.getElementById('btn-preview-delete');

  const lightboxModal = document.getElementById('lightbox-modal');
  const lightboxTitle = document.getElementById('lightbox-title');
  const lightboxContent = document.getElementById('lightbox-content');
  const lightboxCaption = document.getElementById('lightbox-caption');
  const lightboxDownload = document.getElementById('lightbox-download');

  const settingsBackdrop = document.getElementById('settings-backdrop');
  const settingsModal = document.getElementById('settings-modal');
  const settingPresence = document.getElementById('setting-presence');
  const settingNotifications = document.getElementById('setting-notifications');
  const settingTheme = document.getElementById('setting-theme');
  const settingsPinValue = document.getElementById('settings-pin-value');
  const settingsHostNote = document.getElementById('settings-host-note');
  const btnClearChat = document.getElementById('btn-clear-chat');
  const clearChatLabel = document.getElementById('clear-chat-label');

  const toastEl = document.getElementById('toast');

  // Sidebar, composer & loading UI elements
  const sidebarOverlay = document.getElementById('sidebar-overlay');
  const btnOpenSidebar = document.getElementById('btn-open-sidebar');
  const btnCloseSidebar = document.getElementById('btn-close-sidebar');
  const btnSideSettings = document.getElementById('btn-side-settings');
  const btnSideMore = document.getElementById('btn-side-more');
  const sidebarMoreMenu = document.getElementById('sidebar-more-menu');
  const btnSideCopyPin = document.getElementById('btn-side-copy-pin');
  const btnSideLeave = document.getElementById('btn-side-leave');

  const searchBar = document.getElementById('search-bar');
  const searchBarText = document.getElementById('search-bar-text');
  const searchCount = document.getElementById('search-count');
  const btnClearSearchBar = document.getElementById('btn-clear-search-bar');
  const searchEmpty = document.getElementById('search-empty');
  const messagesSkeleton = document.getElementById('messages-skeleton');
  const connectionBanner = document.getElementById('connection-banner');

  const btnEmoji = document.getElementById('btn-emoji');
  const emojiPopover = document.getElementById('emoji-popover');
  const emojiGrid = document.getElementById('emoji-grid');
  const emojiFavSection = document.getElementById('emoji-fav-section');
  const emojiFavGrid = document.getElementById('emoji-fav-grid');
  const btnSendMessage = document.getElementById('btn-send-message');

  // UI-only state for search, skeleton fallback and stale-rejoin detection
  let convSearchQuery = '';
  let skeletonPending = false;
  let skeletonFallback = null;
  let rejoinAttempt = 0;

  // ==================== CUSTOM THEME-AWARE SELECTS ====================
  const customSelects = new Map();

  function setupCustomSelect(selectEl) {
    if (!selectEl) return null;

    const wrap = document.createElement('div');
    wrap.className = 'custom-select';

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'custom-select-trigger';
    trigger.setAttribute('aria-haspopup', 'listbox');
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-label', selectEl.getAttribute('aria-label') || 'Select option');

    const valueEl = document.createElement('span');
    valueEl.className = 'custom-select-value';
    const chevron = document.createElement('span');
    chevron.className = 'ico ico-xs icon-chevron-down custom-select-chevron';
    chevron.setAttribute('aria-hidden', 'true');
    trigger.append(valueEl, chevron);

    const menu = document.createElement('div');
    menu.className = 'custom-select-menu hidden';
    menu.setAttribute('role', 'listbox');

    const optionButtons = Array.from(selectEl.options).map((opt) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'custom-select-option';
      btn.dataset.value = opt.value;
      btn.setAttribute('role', 'option');

      const label = document.createElement('span');
      label.textContent = opt.textContent;
      const check = document.createElement('span');
      check.className = 'ico ico-xs icon-check custom-select-check';
      check.setAttribute('aria-hidden', 'true');
      btn.append(label, check);

      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (selectEl.disabled) return;
        selectEl.value = opt.value;
        sync();
        close();
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
        trigger.focus();
      });
      menu.appendChild(btn);
      return btn;
    });

    wrap.append(trigger, menu);
    selectEl.classList.add('native-select-hidden');
    selectEl.setAttribute('tabindex', '-1');
    selectEl.setAttribute('aria-hidden', 'true');
    selectEl.insertAdjacentElement('afterend', wrap);

    function sync() {
      const current = selectEl.options[selectEl.selectedIndex] || selectEl.options[0];
      valueEl.textContent = current ? current.textContent : '';
      optionButtons.forEach((btn) => {
        const selected = btn.dataset.value === selectEl.value;
        btn.classList.toggle('selected', selected);
        btn.setAttribute('aria-selected', selected ? 'true' : 'false');
      });
      trigger.disabled = selectEl.disabled;
      wrap.classList.toggle('disabled', selectEl.disabled);
    }

    function close() {
      menu.classList.add('hidden');
      wrap.classList.remove('open');
      trigger.setAttribute('aria-expanded', 'false');
    }

    function open() {
      if (selectEl.disabled) return;
      customSelects.forEach((other) => { if (other && other.wrap !== wrap) other.close(); });
      menu.classList.remove('hidden');
      wrap.classList.add('open');
      trigger.setAttribute('aria-expanded', 'true');
    }

    trigger.addEventListener('click', (e) => {
      e.stopPropagation();
      if (menu.classList.contains('hidden')) open();
      else close();
    });
    trigger.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        if (menu.classList.contains('hidden')) {
          open();
          const selected = optionButtons.find((b) => b.classList.contains('selected')) || optionButtons[0];
          if (selected) selected.focus();
        }
      } else if (e.key === 'Escape') {
        close();
      }
    });
    menu.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        close();
        trigger.focus();
        return;
      }
      if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
      e.preventDefault();
      const idx = optionButtons.indexOf(document.activeElement);
      const next = e.key === 'ArrowDown'
        ? (idx + 1) % optionButtons.length
        : (idx - 1 + optionButtons.length) % optionButtons.length;
      if (optionButtons[next]) optionButtons[next].focus();
    });
    document.addEventListener('click', (e) => {
      if (!wrap.contains(e.target)) close();
    });

    const controller = { selectEl, wrap, trigger, menu, sync, close };
    customSelects.set(selectEl, controller);
    sync();
    return controller;
  }

  function syncCustomSelect(selectEl) {
    const controller = customSelects.get(selectEl);
    if (controller) controller.sync();
  }

  // Privacy & Clear Chat are host-only; both users can access theme, notifications, room info & leave.
  function updateHostControls() {
    const locked = myRole !== 'host';
    if (btnClearChat) {
      btnClearChat.disabled = locked;
      btnClearChat.classList.toggle('hidden', locked);
    }
    const headerSettingsBtn = document.getElementById('btn-open-settings');
    if (headerSettingsBtn) headerSettingsBtn.classList.remove('hidden');
    if (btnSideSettings) btnSideSettings.classList.remove('hidden');
    document.querySelectorAll('[data-host-row]').forEach((row) => {
      row.classList.toggle('host-locked', locked);
    });
    document.querySelectorAll('[data-host-section]').forEach((section) => {
      section.classList.toggle('hidden', locked);
    });
    if (settingsHostNote) settingsHostNote.classList.toggle('hidden', !locked);
    if (locked && btnClearChat) {
      btnClearChat.classList.remove('armed');
      clearChatLabel.textContent = 'Clear Chat for Both';
    }
  }

  // Helpers
  // Maps legacy sprite ids (used throughout this file) to local SVG icon files.
  const ICON_MAP = {
    'i-check-double': 'check-check',
    'i-check': 'check',
    'i-reply': 'reply',
    'i-vol-off': 'volume-off',
    'i-vol-on': 'volume-on',
    'i-smile': 'smile',
    'i-play': 'play',
    'i-star': 'star'
  };
  function svgIcon(id, cls = 'ico ico-xs') {
    const span = document.createElement('span');
    const name = ICON_MAP[id] || id.replace(/^i-/, '');
    span.className = `${cls} icon-${name}`;
    span.setAttribute('aria-hidden', 'true');
    return span;
  }

  let toastTimer = null;
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add('hidden'), 2400);
  }

  function vibrate(ms = 12) {
    try {
      if (settings.notifications && navigator.vibrate) navigator.vibrate(ms);
    } catch {}
  }

  function copyText(text, label = 'Copied') {
    if (!text) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(
        () => showToast(`${label}!`),
        () => fallbackCopy(text, label)
      );
    } else {
      fallbackCopy(text, label);
    }
  }

  function fallbackCopy(text, label) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(`${label}!`);
    } catch {
      showToast(text);
    }
    ta.remove();
  }

  function playBeep() {
    if (!settings.notifications) return;
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(660, ctx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
      gain.gain.setValueAtTime(0.05, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.16);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        try { osc.stop(); } catch {}
        try {
          const closed = ctx.close();
          if (closed && typeof closed.catch === 'function') closed.catch(() => {});
        } catch {}
      }, 170);
    } catch {}
  }

  function formatTime(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function formatDateLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    const yesterday = new Date();
    yesterday.setDate(today.getDate() - 1);
    if (d.toDateString() === today.toDateString()) return 'Today';
    if (d.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return d.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function formatLastSeen(ts) {
    if (!ts) return 'Offline';
    const d = new Date(ts);
    return `last seen ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
  }

  function updatePeerStatusText() {
    if (isPeerTyping) {
      peerStatus.textContent = 'typing…';
      peerStatus.style.color = 'var(--accent)';
      typingBubble.classList.remove('hidden');
      if (isNearBottom()) scrollToBottom();
    } else {
      typingBubble.classList.add('hidden');
      peerStatus.style.color = 'var(--text-muted)';
      if (!peerInfo.showPresence) {
        peerStatus.textContent = 'Private';
        presenceDot.classList.remove('online');
      } else if (peerInfo.online) {
        peerStatus.textContent = 'Online';
        peerStatus.style.color = 'var(--success)';
        presenceDot.classList.add('online');
      } else {
        peerStatus.textContent = peerInfo.lastSeen
          ? formatLastSeen(peerInfo.lastSeen)
          : (myRole === 'guest' ? 'Waiting for host…' : 'Waiting for joiner…');
        presenceDot.classList.remove('online');
      }
    }
  }

  function isNearBottom() {
    return messagesContainer.scrollHeight - messagesContainer.scrollTop - messagesContainer.clientHeight < 120;
  }

  function scrollToBottom(smooth = false) {
    messagesContainer.scrollTo({
      top: messagesContainer.scrollHeight,
      behavior: smooth ? 'smooth' : 'auto'
    });
    unreadWhileScrolled = 0;
    unreadBadge.classList.add('hidden');
    scrollFab.classList.add('hidden');
  }

  messagesContainer.addEventListener('scroll', () => {
    if (isNearBottom()) {
      scrollFab.classList.add('hidden');
      unreadWhileScrolled = 0;
      unreadBadge.classList.add('hidden');
    } else {
      scrollFab.classList.remove('hidden');
    }
  });
  scrollFab.addEventListener('click', () => scrollToBottom(true));

  // ==================== SIDEBAR / DRAWER / POPOVER ====================
  function isMobileLayout() {
    return window.matchMedia('(max-width: 899px)').matches;
  }
  function openSidebar() {
    chatScreen.classList.add('sidebar-open');
    btnOpenSidebar.setAttribute('aria-expanded', 'true');
  }
  function closeSidebar() {
    chatScreen.classList.remove('sidebar-open');
    btnOpenSidebar.setAttribute('aria-expanded', 'false');
    closeSideMore();
  }

  btnOpenSidebar.addEventListener('click', openSidebar);
  btnCloseSidebar.addEventListener('click', closeSidebar);
  sidebarOverlay.addEventListener('click', closeSidebar);
  if (btnOpenUploadPage) {
    btnOpenUploadPage.addEventListener('click', () => {
      if (isMobileLayout()) closeSidebar();
      openUploadPinModal();
    });
  }

  function openSideMore() {
    sidebarMoreMenu.classList.remove('hidden');
    btnSideMore.setAttribute('aria-expanded', 'true');
  }
  function closeSideMore() {
    sidebarMoreMenu.classList.add('hidden');
    btnSideMore.setAttribute('aria-expanded', 'false');
  }
  btnSideMore.addEventListener('click', (e) => {
    e.stopPropagation();
    if (sidebarMoreMenu.classList.contains('hidden')) openSideMore();
    else closeSideMore();
  });
  document.addEventListener('click', (e) => {
    if (sidebarMoreMenu.classList.contains('hidden')) return;
    if (!e.target.closest('.more-wrap')) closeSideMore();
  });
  btnSideSettings.addEventListener('click', () => {
    closeSidebar();
    openSettings();
  });
  btnSideCopyPin.addEventListener('click', () => {
    copyText(currentPin, 'PIN copied');
    closeSideMore();
  });
  btnSideLeave.addEventListener('click', () => {
    closeSideMore();
    document.getElementById('btn-leave-room').click();
  });

  // Conversation panel was removed from the sidebar; preview helper is kept as a no-op.
  function updateSidebarPreview() {}

  // ---- In-chat message search (kept compatible; sidebar search input was removed) ----
  function applySearch() {
    const q = convSearchQuery.trim().toLowerCase();
    const rows = messagesList.querySelectorAll('.msg-row');
    const seps = messagesList.querySelectorAll('.date-sep');
    if (!q) {
      rows.forEach((r) => r.classList.remove('search-hidden', 'search-match'));
      seps.forEach((s) => s.classList.remove('search-hidden'));
      messagesContainer.classList.remove('searching');
      searchBar.classList.add('hidden');
      searchEmpty.classList.add('hidden');
      emptyChat.classList.remove('search-suppressed');
      return;
    }
    messagesContainer.classList.remove('searching');
    rows.forEach((r) => r.classList.remove('search-hidden', 'search-match'));
    seps.forEach((s) => s.classList.remove('search-hidden'));
    searchBar.classList.add('hidden');
    searchEmpty.classList.add('hidden');
    emptyChat.classList.remove('search-suppressed');
  }

  function resetSearch(scroll = false) {
    convSearchQuery = '';
    applySearch();
    if (scroll) scrollToBottom();
  }

  if (btnClearSearchBar) {
    btnClearSearchBar.addEventListener('click', () => {
      resetSearch(true);
    });
  }

  // ---- Loading skeleton (only for in-flight join / saved-session restore) ----
  function showLobbyAfterLoading() {
    chatScreen.classList.add('hidden');
    chatScreen.classList.remove('sidebar-open');
    lobbyScreen.classList.remove('hidden');
    emptyChat.classList.remove('hidden');
  }
  function showMessageSkeleton(onTimeout) {
    skeletonPending = true;
    clearTimeout(skeletonFallback);
    skeletonFallback = null;
    lobbyScreen.classList.add('hidden');
    chatScreen.classList.remove('hidden');
    emptyChat.classList.add('hidden');
    messagesSkeleton.classList.remove('hidden');
    if (onTimeout) {
      skeletonFallback = setTimeout(() => {
        if (!skeletonPending) return;
        hideMessageSkeleton();
        showLobbyAfterLoading();
        onTimeout();
      }, 9000);
    }
  }
  function hideMessageSkeleton() {
    skeletonPending = false;
    clearTimeout(skeletonFallback);
    skeletonFallback = null;
    messagesSkeleton.classList.add('hidden');
  }

  // ---- Emoji picker (inserts into the textarea without touching send logic) ----
  const EMOJIS = [
    // Hearts & love symbols
    '❤️', '🩷', '🧡', '💛', '💚', '💙', '🩵', '💜', '🖤', '🤍', '🤎', '💔',
    '❣️', '💕', '💞', '💓', '💗', '💖', '💘', '💝', '💟', '♥️', '💌', '💋',
    '🫀', '💍', '💎', '👑', '🎀', '💐',
    // Kisses, faces & flirty expressions
    '😘', '😗', '😙', '😚', '🥰', '😍', '🤩', '😻', '😽', '🫶', '🫰', '🤟',
    '🤗', '🤭', '🥹', '😊', '☺️', '😌', '😉', '😏', '😜', '😝', '🤤', '🫦',
    '👀', '🙈', '🙉', '🙊', '🥺', '😢', '😭', '😔', '😞', '🥲', '😴', '💭',
    '💬', '🫂', '👩‍❤️‍👨', '👨‍❤️‍👨', '👩‍❤️‍👩', '👩‍❤️‍💋‍👨', '👨‍❤️‍💋‍👨',
    '👩‍❤️‍💋‍👩', '👩‍❤️‍🔥', '👨‍❤️‍🔥', '💑', '💏', '👩‍👩‍👧', '👨‍👩‍👧',
    // Romantic gestures & touch
    '🤝', '👫', '👭', '👬', '🤵', '👰', '💃', '🕺', '👶', '🍼', '🫅', '🤴',
    '👸', '🧚', '🧜', '🧜‍♀️', '🧜‍♂️', '🧸', '🐻', '🐰', '🐱', '🐶', '🦢', '🕊️',
    // Flowers, gifts & date night
    '🌹', '🌷', '🌺', '🌸', '🌼', '🏵️', '💮', '🥀', '🍫', '🍓', '🍒', '🍑',
    '🍰', '🧁', '🍬', '🍭', '🍾', '🥂', '🍷', '🍹', '🕯️', '🎁', '🎈', '🎊',
    '🎉', '✨', '🌟', '⭐', '💫', '🌙', '🌠', '☀️', '🌈', '🔥', '💥', '⚡',
    // Cute extras
    '🦋', '🐝', '🌻', '🍀', '🌱', '🫧', '🎶', '🎵', '🎤', '🎧', '📸', '📷',
    '🎬', '🛏️', '🛋️', '🕰️', '⌛', '💯', '♾️'
  ];
  const EMOJI_FAV_KEY = 'local_chat_fav_emojis';
  let favouriteEmojis = [];
  try {
    const savedFavs = JSON.parse(localStorage.getItem(EMOJI_FAV_KEY) || '[]');
    if (Array.isArray(savedFavs)) {
      favouriteEmojis = savedFavs.filter((emoji) => EMOJIS.includes(emoji));
    }
  } catch {}
  let pendingEmojiTap = null;

  function clearPendingEmojiTap() {
    if (!pendingEmojiTap) return;
    clearTimeout(pendingEmojiTap.timer);
    pendingEmojiTap = null;
  }

  const DEFAULT_QUICK_REACTIONS = ['❤️', '🔥', '😂', '👍', '😮', '😢'];

  function renderMsgMenuReactions() {
    if (!msgMenuEmojiList) return;
    msgMenuEmojiList.innerHTML = '';
    const ordered = [];
    const seen = new Set();
    const favSet = new Set(favouriteEmojis);
    for (const emoji of [...favouriteEmojis, ...DEFAULT_QUICK_REACTIONS]) {
      if (!emoji || seen.has(emoji)) continue;
      seen.add(emoji);
      ordered.push(emoji);
    }
    ordered.forEach((emoji) => {
      const isFav = favSet.has(emoji);
      const btn = document.createElement('button');
      btn.className = `emoji-btn${isFav ? ' is-favourite' : ''}`;
      btn.type = 'button';
      btn.dataset.emoji = emoji;
      btn.setAttribute('aria-label', `React with ${emoji}`);
      btn.textContent = emoji;
      msgMenuEmojiList.appendChild(btn);
    });
  }

  function saveFavouriteEmojis() {
    try {
      localStorage.setItem(EMOJI_FAV_KEY, JSON.stringify(favouriteEmojis));
    } catch {}
  }

  function toggleFavouriteEmoji(emoji) {
    const idx = favouriteEmojis.indexOf(emoji);
    if (idx === -1) {
      favouriteEmojis.unshift(emoji);
      showToast('Added to emoji favourites');
      vibrate(12);
    } else {
      favouriteEmojis.splice(idx, 1);
      showToast('Removed from emoji favourites');
      vibrate(8);
    }
    saveFavouriteEmojis();
    renderEmojiPicker();
    renderMsgMenuReactions();
  }

  function handleEmojiTap(emoji) {
    const now = Date.now();
    if (pendingEmojiTap && pendingEmojiTap.emoji === emoji && now - pendingEmojiTap.time < 360) {
      clearTimeout(pendingEmojiTap.timer);
      pendingEmojiTap = null;
      toggleFavouriteEmoji(emoji);
      return;
    }
    if (pendingEmojiTap) {
      clearTimeout(pendingEmojiTap.timer);
      const prev = pendingEmojiTap.emoji;
      pendingEmojiTap = null;
      insertEmoji(prev);
    }
    const entry = { emoji, time: now, timer: null };
    entry.timer = setTimeout(() => {
      if (pendingEmojiTap === entry) {
        pendingEmojiTap = null;
        insertEmoji(emoji);
      }
    }, 300);
    pendingEmojiTap = entry;
  }

  function createEmojiCell(emoji, isFavourite) {
    const cell = document.createElement('button');
    cell.className = `emoji-cell${isFavourite ? ' is-favourite' : ''}`;
    cell.type = 'button';
    cell.textContent = emoji;
    cell.setAttribute('aria-label', `Insert ${emoji}`);
    cell.setAttribute('aria-pressed', isFavourite ? 'true' : 'false');
    cell.addEventListener('click', () => handleEmojiTap(emoji));
    cell.addEventListener('dblclick', (e) => e.preventDefault());
    return cell;
  }

  function renderEmojiPicker() {
    emojiGrid.innerHTML = '';
    emojiFavGrid.innerHTML = '';
    const favSet = new Set(favouriteEmojis);
    if (favouriteEmojis.length) {
      emojiFavSection.classList.remove('hidden');
      favouriteEmojis.forEach((emoji) => {
        emojiFavGrid.appendChild(createEmojiCell(emoji, true));
      });
    } else {
      emojiFavSection.classList.add('hidden');
    }
    EMOJIS.forEach((emoji) => {
      emojiGrid.appendChild(createEmojiCell(emoji, favSet.has(emoji)));
    });
  }
  renderEmojiPicker();
  renderMsgMenuReactions();
  function openEmoji() {
    emojiPopover.classList.remove('hidden');
    btnEmoji.setAttribute('aria-expanded', 'true');
  }
  function closeEmoji() {
    emojiPopover.classList.add('hidden');
    btnEmoji.setAttribute('aria-expanded', 'false');
  }
  btnEmoji.addEventListener('click', (e) => {
    e.stopPropagation();
    if (emojiPopover.classList.contains('hidden')) openEmoji();
    else closeEmoji();
  });
  document.addEventListener('click', (e) => {
    if (emojiPopover.classList.contains('hidden')) return;
    if (!e.target.closest('#emoji-popover') && !e.target.closest('#btn-emoji')) closeEmoji();
  });
  function insertEmoji(emoji) {
    const start = typeof messageInput.selectionStart === 'number' ? messageInput.selectionStart : messageInput.value.length;
    const end = typeof messageInput.selectionEnd === 'number' ? messageInput.selectionEnd : messageInput.value.length;
    const val = messageInput.value;
    messageInput.value = val.slice(0, start) + emoji + val.slice(end);
    const caret = start + emoji.length;
    messageInput.focus();
    try { messageInput.setSelectionRange(caret, caret); } catch {}
    autoResizeInput();
    updateComposerState();
    socket.emit('typing', { isTyping: true });
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => socket.emit('typing', { isTyping: false }), 1200);
  }

  // ==================== AUTOPLAY VIDEO & MEDIA HELPERS ====================
  function releaseVideoElement(video) {
    if (!video) return;
    try { mediaObserver.unobserve(video); } catch {}
    try {
      if (video._bufferTimer) {
        clearTimeout(video._bufferTimer);
        video._bufferTimer = null;
      }
      if (video._retryTimer) {
        clearTimeout(video._retryTimer);
        video._retryTimer = null;
      }
      video.pause();
      video.removeAttribute('src');
      video.load();
    } catch {}
  }

  function safePlayVideo(video, opts = {}) {
    if (!video || !video.isConnected) return;
    const { forceMuted = false } = opts;
    if (forceMuted || video.dataset.userUnmuted !== '1') {
      video.muted = true;
      video.defaultMuted = true;
      video.setAttribute('muted', '');
    }
    if (video._playPromise) return;
    let p;
    try {
      p = video.play();
    } catch {
      return;
    }
    if (p && typeof p.then === 'function') {
      video._playPromise = p;
      p.catch((err) => {
        // Auto-play policy block: mark for unlock on next user gesture
        if (err && err.name === 'NotAllowedError') {
          video.dataset.needsUnlock = '1';
        }
      }).finally(() => {
        video._playPromise = null;
      });
    }
  }

  function resumeVisibleChatVideos() {
    if (!lightboxModal.classList.contains('hidden')) return;
    if (document.visibilityState === 'hidden') return;
    messagesList.querySelectorAll('video').forEach((v) => {
      if (v.dataset.inView === '1' && v.paused && !v.dataset.hasError) {
        safePlayVideo(v);
      }
    });
  }

  // Unlock autoplay on the very first user gesture if a strict browser blocked it
  const unlockAutoplayOnce = () => {
    document.querySelectorAll('video[data-needs-unlock="1"]').forEach((v) => {
      delete v.dataset.needsUnlock;
      if (v.dataset.inView !== '0') safePlayVideo(v, { forceMuted: true });
    });
    resumeVisibleChatVideos();
  };
  ['pointerdown', 'touchstart', 'keydown'].forEach((evt) => {
    document.addEventListener(evt, unlockAutoplayOnce, { passive: true });
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      resumeVisibleChatVideos();
    } else {
      messagesList.querySelectorAll('video').forEach((v) => {
        if (!v.paused) {
          try { v.pause(); } catch {}
        }
      });
    }
  });

  function createAutoplayVideo(src, opts = {}) {
    const {
      poster = null,
      controls = false,
      preload = 'auto',
      wrap = null,
      eager = true,
      retryOnError = true
    } = opts;

    const video = document.createElement('video');
    video.src = src;
    if (poster) video.poster = poster;
    video.loop = true;
    video.muted = true;
    video.defaultMuted = true;
    video.autoplay = true;
    video.playsInline = true;
    video.controls = Boolean(controls);
    video.preload = preload;

    // Explicit HTML attributes are required by iOS Safari & some Android WebViews for reliable autoplay
    video.setAttribute('muted', '');
    video.setAttribute('autoplay', '');
    video.setAttribute('loop', '');
    video.setAttribute('playsinline', '');
    video.setAttribute('webkit-playsinline', '');
    video.setAttribute('preload', preload);
    if (!controls) {
      video.setAttribute('disablepictureinpicture', '');
    }

    let autoRetried = false;
    const clearBufferUi = () => {
      if (video._bufferTimer) {
        clearTimeout(video._bufferTimer);
        video._bufferTimer = null;
      }
      if (wrap) wrap.classList.remove('is-buffering');
    };
    const scheduleBufferUi = () => {
      if (!wrap || video.dataset.hasError) return;
      if (video._bufferTimer) return;
      video._bufferTimer = setTimeout(() => {
        video._bufferTimer = null;
        if (video.paused && !video.dataset.userPaused) return;
        if (video.readyState < 3 && !video.dataset.hasError) {
          wrap.classList.add('is-buffering');
        }
      }, 350);
    };

    const showErrorOverlay = () => {
      if (!wrap) return;
      clearBufferUi();
      wrap.classList.add('has-media-error');
      let errEl = wrap.querySelector('.media-error-overlay');
      if (!errEl) {
        errEl = document.createElement('div');
        errEl.className = 'media-error-overlay';
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'media-retry-btn';
        btn.textContent = 'Tap to retry';
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          delete video.dataset.hasError;
          wrap.classList.remove('has-media-error');
          errEl.remove();
          scheduleBufferUi();
          const sep = src.includes('?') ? '&' : '?';
          video.src = `${src}${sep}_r=${Date.now()}`;
          video.load();
          safePlayVideo(video);
        });
        errEl.appendChild(btn);
        wrap.appendChild(errEl);
      }
    };

    const tryPlayIfAllowed = () => {
      if (video.dataset.hasError) return;
      if (wrap && !lightboxModal.classList.contains('hidden') && !lightboxModal.contains(video)) {
        return;
      }
      if (eager || video.dataset.inView === '1') {
        safePlayVideo(video);
      }
    };

    video.addEventListener('loadedmetadata', tryPlayIfAllowed);
    video.addEventListener('loadeddata', () => {
      clearBufferUi();
      tryPlayIfAllowed();
    });
    video.addEventListener('canplay', () => {
      clearBufferUi();
      tryPlayIfAllowed();
    });
    video.addEventListener('canplaythrough', clearBufferUi);
    video.addEventListener('playing', () => {
      delete video.dataset.hasError;
      delete video.dataset.needsUnlock;
      clearBufferUi();
      if (wrap) {
        wrap.classList.add('is-playing');
        wrap.classList.remove('has-media-error');
        const errEl = wrap.querySelector('.media-error-overlay');
        if (errEl) errEl.remove();
      }
    });
    video.addEventListener('waiting', scheduleBufferUi);
    video.addEventListener('stalled', () => {
      scheduleBufferUi();
      if (video.paused && !video.dataset.hasError && (eager || video.dataset.inView === '1')) {
        tryPlayIfAllowed();
      }
    });
    video.addEventListener('loadstart', scheduleBufferUi);
    video.addEventListener('error', () => {
      if (retryOnError && !autoRetried && video.isConnected) {
        autoRetried = true;
        video._retryTimer = setTimeout(() => {
          video._retryTimer = null;
          if (!video.isConnected) return;
          const sep = src.includes('?') ? '&' : '?';
          video.src = `${src}${sep}_r=${Date.now()}`;
          video.load();
          tryPlayIfAllowed();
        }, 1200);
        return;
      }
      video.dataset.hasError = '1';
      showErrorOverlay();
    });

    if (wrap) {
      let spinner = wrap.querySelector('.media-buffering-spinner');
      if (!spinner) {
        spinner = document.createElement('div');
        spinner.className = 'media-buffering-spinner';
        spinner.setAttribute('aria-hidden', 'true');
        wrap.appendChild(spinner);
      }
    }

    return video;
  }

  function buildMediaPayload(item) {
    if (!item || !item.url) return null;
    return {
      id: item.id || null,
      url: item.url,
      ...(item.thumbUrl ? { thumbUrl: item.thumbUrl } : {}),
      type: item.type || 'image',
      originalName: item.originalName || '',
      ...(item.mimetype ? { mimetype: item.mimetype } : {}),
      ...(item.size ? { size: item.size } : {}),
      ...(item.width && item.height ? { width: item.width, height: item.height } : {}),
      ...(item.duration ? { duration: item.duration } : {})
    };
  }

  // Viewport observer for auto-playing & pausing videos
  // Large rootMargin pre-buffers upcoming videos smoothly; low threshold ensures tall portrait HD videos always autoplay.
  const mediaObserver = new IntersectionObserver(
    (entries) => {
      entries.forEach((entry) => {
        const video = entry.target;
        if (entry.isIntersecting) {
          video.dataset.inView = '1';
          if (lightboxModal.classList.contains('hidden')) {
            safePlayVideo(video);
          }
        } else {
          video.dataset.inView = '0';
          if (!video.paused) {
            try { video.pause(); } catch {}
          }
        }
      });
    },
    { root: messagesContainer, rootMargin: '250px 0px', threshold: 0.05 }
  );

  // Keep chat layout and messages visible when the mobile keyboard opens
  let lastViewportHeight = window.visualViewport ? window.visualViewport.height : window.innerHeight;
  function syncVisualViewport() {
    const vv = window.visualViewport;
    const height = vv ? vv.height : window.innerHeight;
    const offsetTop = vv ? Math.max(0, vv.offsetTop) : 0;
    const wasNear = isNearBottom();
    const shrank = height < lastViewportHeight - 40;
    lastViewportHeight = height;

    document.documentElement.style.setProperty('--app-height', `${Math.round(height)}px`);
    document.documentElement.style.setProperty('--vv-top', `${Math.round(offsetTop)}px`);

    if (vv && (offsetTop > 0 || document.activeElement === messageInput)) {
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    }

    if (shrank && !chatScreen.classList.contains('hidden') && (wasNear || document.activeElement === messageInput)) {
      requestAnimationFrame(() => scrollToBottom(false));
    }
  }
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', syncVisualViewport);
    window.visualViewport.addEventListener('scroll', syncVisualViewport);
  }
  window.addEventListener('resize', syncVisualViewport);
  syncVisualViewport();

  messageInput.addEventListener('focus', () => {
    const wasNear = isNearBottom();
    setTimeout(() => {
      syncVisualViewport();
      if (wasNear) scrollToBottom(false);
    }, 120);
    setTimeout(() => {
      syncVisualViewport();
      if (wasNear) scrollToBottom(false);
    }, 350);
  });
  messageInput.addEventListener('blur', () => {
    setTimeout(syncVisualViewport, 120);
  });

  // Preferences
  try {
    const saved = JSON.parse(localStorage.getItem('local_chat_prefs') || '{}');
    if (typeof saved.darkTheme === 'boolean') settings.darkTheme = saved.darkTheme;
    if (typeof saved.notifications === 'boolean') settings.notifications = saved.notifications;
    if (typeof saved.showPresence === 'boolean') settings.showPresence = saved.showPresence;
  } catch {}
  applyTheme();

  function saveLocalPrefs() {
    localStorage.setItem('local_chat_prefs', JSON.stringify({
      darkTheme: settings.darkTheme,
      notifications: settings.notifications,
      showPresence: settings.showPresence
    }));
  }

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', settings.darkTheme ? 'dark' : 'light');
    metaThemeColor.setAttribute('content', settings.darkTheme ? '#0B0B0F' : '#F2F2F7');
    settingTheme.checked = settings.darkTheme;
    settingNotifications.checked = settings.notifications;
    settingPresence.checked = settings.showPresence;
  }

  // Session persistence: survive tab close, app switch, refresh and lost internet.
  // The server keeps the room for 60 minutes after both people go offline.
  // For safety, if a user is inactive or offline for 30 minutes, prompt them to rejoin.
  const SAVED_SESSION_KEY = 'local_chat_session';
  const LAST_ACTIVE_KEY = 'local_chat_last_active';
  const INACTIVITY_LIMIT_MS = 30 * 60 * 1000;
  let lastActivityAt = Date.now();
  let lastActivityPersistAt = 0;

  function saveSession() {
    if (!currentPin || !myRole) return;
    try {
      localStorage.setItem(SAVED_SESSION_KEY, JSON.stringify({
        pin: currentPin,
        role: myRole,
        token: mySessionToken || undefined
      }));
    } catch {}
  }
  function clearSession() {
    try {
      localStorage.removeItem(SAVED_SESSION_KEY);
      sessionStorage.removeItem(SAVED_SESSION_KEY);
      localStorage.removeItem(LAST_ACTIVE_KEY);
    } catch {}
  }
  function readSavedSession() {
    try {
      const raw = localStorage.getItem(SAVED_SESSION_KEY) || sessionStorage.getItem(SAVED_SESSION_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || !parsed.pin || (parsed.role !== 'host' && parsed.role !== 'guest')) return null;
      return { pin: String(parsed.pin), role: parsed.role, token: parsed.token ? String(parsed.token) : undefined };
    } catch {
      return null;
    }
  }
  function readLastActiveAt() {
    try {
      const raw = Number(localStorage.getItem(LAST_ACTIVE_KEY));
      if (Number.isFinite(raw) && raw > 0) return raw;
    } catch {}
    return 0;
  }
  function persistLastActive(ts) {
    try {
      localStorage.setItem(LAST_ACTIVE_KEY, String(ts));
    } catch {}
  }
  function markUserActive(forcePersist = false) {
    const now = Date.now();
    lastActivityAt = now;
    if (forcePersist || (currentPin && now - lastActivityPersistAt >= 5000)) {
      lastActivityPersistAt = now;
      persistLastActive(now);
    }
  }
  function isInactivePastLimit(usePersisted = false) {
    const ref = usePersisted ? (readLastActiveAt() || lastActivityAt) : lastActivityAt;
    if (!ref) return false;
    return Date.now() - ref >= INACTIVITY_LIMIT_MS;
  }
  function showSafetyRejoinPanel(pin, reasonText) {
    closeSettings();
    closeGallery();
    closePreview();
    closeUploadPinModal();
    closeUploadPage();
    closeSidebar();
    closeEmoji();
    clearPendingEmojiTap();
    closeSideMore();
    closeMsgMenu();
    closeLightbox();
    clearReplyTarget();
    clearEditTarget();
    hideMessageSkeleton();

    isPeerTyping = false;
    chatScreen.classList.add('hidden');
    chatScreen.classList.remove('sidebar-open');
    lobbyActions.classList.add('hidden');
    hostPanel.classList.add('hidden');
    joinPanel.classList.add('hidden');
    if (rejoinPinText) rejoinPinText.textContent = pin || '---';
    const descEl = rejoinPanel ? rejoinPanel.querySelector('.rejoin-copy .panel-label') : null;
    if (descEl && reasonText) descEl.textContent = reasonText;
    if (rejoinError) rejoinError.classList.add('hidden');
    if (rejoinPanel) rejoinPanel.classList.remove('hidden');
    lobbyScreen.classList.remove('hidden');
  }
  function triggerSafetyRejoin(reasonText = 'No activity for 30 minutes. Rejoin your room to continue chatting.') {
    const saved = readSavedSession() || (currentPin && myRole ? { pin: currentPin, role: myRole } : null);
    if (!saved) return;
    if (currentPin) {
      saveSession();
      socket.emit('leave-room');
      currentPin = null;
      myRole = null;
      mySessionToken = null;
    }
    leftRoomLocally = true;
    rejoinAttempt += 1;
    showSafetyRejoinPanel(saved.pin, reasonText);
  }
  function resetToLobbyState() {
    closeSettings();
    closeGallery();
    closePreview();
    closeUploadPinModal();
    closeUploadPage();
    closeSidebar();
    closeEmoji();
    clearPendingEmojiTap();
    closeSideMore();
    closeMsgMenu();
    closeLightbox();
    clearReplyTarget();
    clearEditTarget();
    hideMessageSkeleton();
    currentPin = null;
    myRole = null;
    mySessionToken = null;
    rejoinAttempt += 1;
    messages = [];
    messagesList.querySelectorAll('video').forEach(releaseVideoElement);
    mediaObserver.disconnect();
    messagesList.innerHTML = '';
    resetSearch();
    isPeerTyping = false;
    peerInfo = { online: false, lastSeen: null, showPresence: true };
    updateHostControls();
    updateSidebarPreview();
    chatScreen.classList.add('hidden');
    chatScreen.classList.remove('sidebar-open');
    hostPanel.classList.add('hidden');
    joinPanel.classList.add('hidden');
    if (rejoinPanel) rejoinPanel.classList.add('hidden');
    lobbyActions.classList.remove('hidden');
    lobbyScreen.classList.remove('hidden');
    connectionBanner.classList.toggle('hidden', Boolean(socket.connected));
  }

  // Track real user activity to trigger the 30-minute safety rejoin prompt.
  const handleActivity = () => {
    if (!currentPin || chatScreen.classList.contains('hidden')) return;
    if (isInactivePastLimit(false)) {
      triggerSafetyRejoin();
      return;
    }
    markUserActive(false);
  };
  ['pointerdown', 'keydown', 'touchstart', 'input', 'mousemove'].forEach((evt) => {
    document.addEventListener(evt, handleActivity, { passive: true });
  });
  messagesContainer.addEventListener('scroll', handleActivity, { passive: true });

  setInterval(() => {
    if (!currentPin || chatScreen.classList.contains('hidden') || uploadPageBusy) return;
    if (isInactivePastLimit(false)) {
      triggerSafetyRejoin();
    }
  }, 10000);

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (currentPin && !chatScreen.classList.contains('hidden') && isInactivePastLimit(true)) {
        triggerSafetyRejoin('You were away for 30 minutes. Rejoin your room to continue chatting.');
      }
    } else if (currentPin) {
      persistLastActive(lastActivityAt);
    }
  });
  window.addEventListener('focus', () => {
    if (currentPin && !chatScreen.classList.contains('hidden') && isInactivePastLimit(true)) {
      triggerSafetyRejoin('You were away for 30 minutes. Rejoin your room to continue chatting.');
    }
  });

  // Offline / reconnecting banner
  socket.on('disconnect', () => {
    connectionBanner.classList.remove('hidden');
  });
  socket.on('connect_error', () => {
    connectionBanner.classList.remove('hidden');
  });

  socket.on('connect', () => {
    connectionBanner.classList.add('hidden');
    const saved = readSavedSession();

    if (!currentPin) {
      if (!saved || leftRoomLocally) return;
      if (isInactivePastLimit(true)) {
        leftRoomLocally = true;
        showSafetyRejoinPanel(saved.pin, 'You were away for 30 minutes. Rejoin your room to continue chatting.');
        return;
      }
      const attempt = ++rejoinAttempt;
      // Restoring a saved session on app open: show the chat shell with a skeleton until rejoin settles
      if (chatScreen.classList.contains('hidden')) {
        showMessageSkeleton(() => {
          if (attempt !== rejoinAttempt || currentPin) return;
          clearSession();
          showLobbyAfterLoading();
          showToast('Previous room expired');
        });
      }
      socket.emit('rejoin-room', saved, (res) => {
        if (attempt !== rejoinAttempt) return;
        if (res && res.ok) {
          myRole = res.role;
          currentPin = res.pin;
          if (res.token) mySessionToken = res.token;
          leftRoomLocally = false;
          markUserActive(true);
          saveSession();
          if (myRole === 'host' && !settings.showPresence) {
            socket.emit('update-presence-setting', { showPresence: false });
          }
          enterRoom(res.room, true);
        } else {
          if (currentPin) return;
          clearSession();
          showLobbyAfterLoading();
          showToast('Previous room expired after 60 minutes');
        }
      });
      return;
    }

    if (isInactivePastLimit(true)) {
      triggerSafetyRejoin('You were offline for 30 minutes. Rejoin your room to continue chatting.');
      return;
    }

    const attempt = ++rejoinAttempt;
    socket.emit('rejoin-room', { pin: currentPin, role: myRole, token: mySessionToken || undefined }, (res) => {
      if (attempt !== rejoinAttempt) return;
      if (res && res.ok) {
        if (res.token) mySessionToken = res.token;
        markUserActive(true);
        if (myRole === 'host' && !settings.showPresence) {
          socket.emit('update-presence-setting', { showPresence: false });
        }
        enterRoom(res.room, true);
      } else {
        clearSession();
        resetToLobbyState();
        showToast('Room closed after 60 minutes offline');
      }
    });
  });

  // ==================== OTP PIN INPUT ====================
  function getOtpPin() {
    return otpBoxes.map((b) => b.value.replace(/\D/g, '')).join('');
  }
  function clearOtp() {
    otpBoxes.forEach((b) => { b.value = ''; });
  }

  otpBoxes.forEach((box, idx) => {
    box.addEventListener('input', () => {
      const cleaned = box.value.replace(/\D/g, '');
      box.value = cleaned.slice(-1);
      joinError.classList.add('hidden');
      if (box.value && idx < otpBoxes.length - 1) {
        otpBoxes[idx + 1].focus();
      }
      if (getOtpPin().length === 3) {
        joinForm.requestSubmit();
      }
    });

    box.addEventListener('keydown', (e) => {
      if (e.key === 'Backspace' && !box.value && idx > 0) {
        otpBoxes[idx - 1].focus();
      }
    });

    box.addEventListener('paste', (e) => {
      e.preventDefault();
      const digits = (e.clipboardData.getData('text') || '').replace(/\D/g, '').slice(0, 3);
      digits.split('').forEach((d, i) => {
        if (otpBoxes[i]) otpBoxes[i].value = d;
      });
      const focusIdx = Math.min(digits.length, otpBoxes.length - 1);
      otpBoxes[focusIdx].focus();
      if (digits.length === 3) {
        joinForm.requestSubmit();
      }
    });
  });

  // ==================== LOBBY ACTIONS ====================
  const btnHost = document.getElementById('btn-host');
  const btnJoinSubmit = document.getElementById('btn-join-submit');
  btnHost.addEventListener('click', () => {
    if (btnHost.disabled) return;
    btnHost.disabled = true;
    const attempt = ++rejoinAttempt;
    socket.emit('host-room', {}, (res) => {
      btnHost.disabled = false;
      if (attempt !== rejoinAttempt) return;
      if (!res || !res.ok) {
        showToast((res && res.error) || 'Could not create room');
        return;
      }
      leftRoomLocally = false;
      myRole = 'host';
      currentPin = res.pin;
      mySessionToken = res.token || null;
      markUserActive(true);
      saveSession();
      if (!settings.showPresence) {
        socket.emit('update-presence-setting', { showPresence: false });
      }
      hostPinEl.textContent = res.pin;
      lobbyActions.classList.add('hidden');
      if (rejoinPanel) rejoinPanel.classList.add('hidden');
      hostPanel.classList.remove('hidden');
      enterRoom(res.room, false);
    });
  });

  document.getElementById('btn-copy-pin').addEventListener('click', () => copyText(currentPin, 'PIN copied'));
  document.getElementById('room-pin-badge').addEventListener('click', () => copyText(currentPin, 'PIN copied'));
  document.getElementById('btn-settings-copy-pin').addEventListener('click', () => copyText(currentPin, 'PIN copied'));

  document.getElementById('btn-cancel-host').addEventListener('click', () => {
    socket.emit('leave-room');
    clearSession();
    leftRoomLocally = true;
    currentPin = null;
    myRole = null;
    mySessionToken = null;
    rejoinAttempt += 1;
    hostPanel.classList.add('hidden');
    lobbyActions.classList.remove('hidden');
  });

  document.getElementById('btn-show-join').addEventListener('click', () => {
    lobbyActions.classList.add('hidden');
    joinPanel.classList.remove('hidden');
    joinError.classList.add('hidden');
    clearOtp();
    setTimeout(() => otpBoxes[0].focus(), 60);
  });

  document.getElementById('btn-cancel-join').addEventListener('click', () => {
    joinPanel.classList.add('hidden');
    lobbyActions.classList.remove('hidden');
  });

  if (btnRejoinRoom) {
    btnRejoinRoom.addEventListener('click', () => {
      const saved = readSavedSession();
      if (!saved) {
        resetToLobbyState();
        return;
      }
      if (!socket.connected) {
        if (rejoinError) {
          rejoinError.textContent = 'Offline — waiting to reconnect…';
          rejoinError.classList.remove('hidden');
        }
        return;
      }
      if (rejoinError) rejoinError.classList.add('hidden');
      btnRejoinRoom.disabled = true;
      const attempt = ++rejoinAttempt;
      socket.emit('rejoin-room', saved, (res) => {
        btnRejoinRoom.disabled = false;
        if (attempt !== rejoinAttempt) return;
        if (res && res.ok) {
          myRole = res.role;
          currentPin = res.pin;
          if (res.token) mySessionToken = res.token;
          leftRoomLocally = false;
          markUserActive(true);
          saveSession();
          if (myRole === 'host' && !settings.showPresence) {
            socket.emit('update-presence-setting', { showPresence: false });
          }
          if (rejoinPanel) rejoinPanel.classList.add('hidden');
          enterRoom(res.room, true);
          showToast('Rejoined room!');
        } else {
          clearSession();
          resetToLobbyState();
          showToast('Room expired after 60 minutes');
        }
      });
    });
  }

  if (btnRejoinLeave) {
    btnRejoinLeave.addEventListener('click', () => {
      socket.emit('leave-room');
      clearSession();
      leftRoomLocally = true;
      resetToLobbyState();
    });
  }

  joinForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const pin = getOtpPin();
    if (!/^\d{3}$/.test(pin)) {
      joinError.textContent = 'Enter all 3 digits of the room PIN.';
      joinError.classList.remove('hidden');
      return;
    }

    joinError.classList.add('hidden');
    if (btnJoinSubmit) btnJoinSubmit.disabled = true;
    const attempt = ++rejoinAttempt; // invalidate any pending saved-session restore UI
    // Show the chat shell with a loading skeleton while the join request is in flight
    showMessageSkeleton(() => {
      if (attempt !== rejoinAttempt) return;
      if (btnJoinSubmit) btnJoinSubmit.disabled = false;
      showLobbyAfterLoading();
      joinError.textContent = 'Could not reach the room. Please try again.';
      joinError.classList.remove('hidden');
    });

    socket.emit('join-room', { pin }, (res) => {
      if (btnJoinSubmit) btnJoinSubmit.disabled = false;
      if (attempt !== rejoinAttempt) return;
      if (!res || !res.ok) {
        hideMessageSkeleton();
        showLobbyAfterLoading();
        joinError.textContent = (res && res.error) || 'Unable to join room.';
        joinError.classList.remove('hidden');
        return;
      }
      myRole = 'guest';
      currentPin = res.pin;
      mySessionToken = res.token || null;
      leftRoomLocally = false;
      markUserActive(true);
      saveSession();
      enterRoom(res.room, true);
      showToast('Connected!');
    });
  });

  function enterRoom(room, forceShowChat = false) {
    hideMessageSkeleton();
    connectionBanner.classList.toggle('hidden', Boolean(socket.connected));
    saveSession();
    messages = room.messages || [];
    updateHostControls();

    roomPinText.textContent = room.pin;
    settingsPinValue.textContent = room.pin;
    emptyPinHint.textContent = `Room PIN: ${room.pin}`;
    peerName.textContent = myRole === 'host' ? 'Joiner' : 'Host';
    peerAvatar.textContent = myRole === 'host' ? 'J' : 'H';

    const peerRole = myRole === 'host' ? 'guest' : 'host';
    const foundPeer = (room.members || []).find((m) => m.role === peerRole);
    if (foundPeer) {
      peerInfo = {
        online: foundPeer.online,
        lastSeen: foundPeer.lastSeen,
        showPresence: foundPeer.showPresence
      };
      if (!peerInfo.online) isPeerTyping = false;
    }

    updatePeerStatusText();
    renderAllMessages();
    updateSidebarPreview();

    if (forceShowChat || room.memberCount >= 2 || myRole === 'guest') {
      const wasHidden = chatScreen.classList.contains('hidden');
      markUserActive(true);
      if (rejoinPanel) rejoinPanel.classList.add('hidden');
      lobbyScreen.classList.add('hidden');
      chatScreen.classList.remove('hidden');
      scrollToBottom();
      socket.emit('mark-seen');
      if (wasHidden && myRole === 'host' && room.memberCount >= 2) {
        playBeep();
        vibrate(25);
        showToast('Joiner joined the room!');
      }
    }
  }

  // ==================== SOCKET EVENTS ====================
  socket.on('room-updated', ({ room }) => {
    enterRoom(room, true);
  });

  socket.on('peer-status', (data) => {
    if (!data || data.role === myRole) return;
    peerInfo = {
      online: data.online,
      lastSeen: data.lastSeen,
      showPresence: data.showPresence
    };
    if (!peerInfo.online) isPeerTyping = false;
    updatePeerStatusText();
  });

  socket.on('peer-typing', ({ role, isTyping }) => {
    if (role === myRole) return;
    isPeerTyping = isTyping;
    updatePeerStatusText();
  });

  socket.on('new-message', ({ message }) => {
    if (!message || !message.id) return;
    if (messages.some((m) => m.id === message.id)) return;
    const wasNearBottom = isNearBottom();
    const prevMsg = messages[messages.length - 1];
    messages.push(message);
    appendMessageElement(message, prevMsg);
    emptyChat.classList.add('hidden');
    if (convSearchQuery.trim()) applySearch();
    updateSidebarPreview();

    if (message.senderRole === myRole || wasNearBottom) {
      scrollToBottom(true);
    } else {
      unreadWhileScrolled += 1;
      unreadBadge.textContent = unreadWhileScrolled > 99 ? '99+' : String(unreadWhileScrolled);
      unreadBadge.classList.remove('hidden');
      scrollFab.classList.remove('hidden');
    }

    if (message.senderRole !== myRole) {
      playBeep();
      vibrate(14);
      socket.emit('mark-seen');
    }
  });

  socket.on('messages-status', ({ ids, status }) => {
    if (!Array.isArray(ids)) return;
    ids.forEach((id) => {
      const m = messages.find((x) => x.id === id);
      if (m) m.status = status;
      const statusEl = document.querySelector(`[data-status-id="${id}"]`);
      if (statusEl) {
        updateStatusIcon(statusEl, status);
      }
    });
  });

  socket.on('message-reactions-updated', ({ messageId, reactions }) => {
    const m = messages.find((x) => x.id === messageId);
    if (m) m.reactions = reactions;
    const container = document.querySelector(`[data-reactions-id="${messageId}"]`);
    if (container) renderReactions(container, messageId, reactions);
  });

  function cleanupOrphanDateSeps() {
    const seps = Array.from(messagesList.querySelectorAll('.date-sep'));
    seps.forEach((sep) => {
      const next = sep.nextElementSibling;
      if (!next || next.classList.contains('date-sep')) {
        sep.remove();
      }
    });
  }

  function applyEditedMessage(messageId, text, editedAt) {
    const m = messages.find((x) => x.id === messageId);
    if (m) {
      m.text = text;
      m.editedAt = editedAt;
    }
    const row = document.querySelector(`[data-msg-id="${messageId}"]`);
    if (!row) return;
    const bubble = row.querySelector('.msg-bubble');
    if (!bubble) return;
    const meta = bubble.querySelector('.msg-meta');
    let textEl = bubble.querySelector('.msg-text');

    if (text) {
      if (!textEl) {
        textEl = document.createElement('div');
        textEl.className = 'msg-text';
        bubble.insertBefore(textEl, meta || null);
      }
      textEl.textContent = text;
      bubble.classList.remove('media-only');
    } else if (textEl) {
      textEl.remove();
      if (m && m.media) {
        if (m.replyTo) bubble.classList.add('reply-media', 'media-no-text');
        else bubble.classList.add('media-only');
      }
    }
    if (text && m && m.media && m.replyTo) {
      bubble.classList.remove('media-no-text');
    }

    if (meta && editedAt) {
      let editedEl = meta.querySelector('.msg-edited-label');
      if (!editedEl) {
        editedEl = document.createElement('span');
        editedEl.className = 'msg-edited-label';
        editedEl.textContent = 'edited';
        meta.insertBefore(editedEl, meta.firstChild);
      }
    }

    if (m) {
      row.dataset.search = [m.text || '', m.media ? (m.media.originalName || m.media.type || '') : ''].join(' ');
    }
    applySearch();
  }

  socket.on('message-edited', ({ messageId, text, editedAt }) => {
    applyEditedMessage(messageId, text, editedAt);
  });

  socket.on('message-deleted', ({ ids }) => {
    if (!Array.isArray(ids)) return;
    const idSet = new Set(ids);
    if (editTarget && idSet.has(editTarget.id)) {
      clearEditTarget();
    }
    if (replyTarget && idSet.has(replyTarget.id)) {
      clearReplyTarget();
    }
    if (activeMenuMsg && idSet.has(activeMenuMsg.id)) {
      closeMsgMenu();
    }
    messages = messages.filter((m) => !idSet.has(m.id));
    ids.forEach((id) => {
      const row = document.querySelector(`[data-msg-id="${id}"]`);
      if (row) {
        row.querySelectorAll('video').forEach(releaseVideoElement);
        row.remove();
      }
    });
    cleanupOrphanDateSeps();
    // Recompute grouping after removals so top-of-group bubbles aren't stuck with .grouped
    messages.forEach((m, i) => {
      const row = document.querySelector(`[data-msg-id="${m.id}"]`);
      if (!row) return;
      const prev = i > 0 ? messages[i - 1] : null;
      const grouped = Boolean(
        prev &&
        formatDateLabel(prev.createdAt) === formatDateLabel(m.createdAt) &&
        prev.senderRole === m.senderRole &&
        (m.createdAt - prev.createdAt < 180000)
      );
      row.classList.toggle('grouped', grouped);
    });
    if (!messages.length) {
      mediaObserver.disconnect();
      messagesList.innerHTML = '';
      emptyChat.classList.remove('hidden');
    }
    applySearch();
    updateSidebarPreview();
  });

  socket.on('chat-cleared', () => {
    clearEditTarget();
    clearReplyTarget();
    closeMsgMenu();
    messages = [];
    messagesList.querySelectorAll('video').forEach(releaseVideoElement);
    mediaObserver.disconnect();
    messagesList.innerHTML = '';
    emptyChat.classList.remove('hidden');
    resetSearch();
    updateSidebarPreview();
    showToast('Chat cleared');
  });

  socket.on('media-library-updated', () => {
    galleryCache.clear();
    refreshKnownTags().then(() => {
      if (uploadPage && !uploadPage.classList.contains('hidden')) {
        renderUploadTagList();
      }
      if (previewModal && !previewModal.classList.contains('hidden') && previewItem) {
        renderPreviewTags();
      }
    });
    if (!gallerySheet.classList.contains('hidden') && (!tagDragState || !tagDragState.active)) {
      fetchGallery({ force: true, preserveScroll: true });
    }
  });

  // ==================== RENDERING MESSAGES ====================
  function updateStatusIcon(el, status) {
    el.innerHTML = '';
    el.classList.toggle('seen', status === 'seen');
    if (status === 'seen' || status === 'delivered') {
      el.appendChild(svgIcon('i-check-double', 'ico ico-xxs'));
    } else {
      el.appendChild(svgIcon('i-check', 'ico ico-xxs'));
    }
  }

  function renderAllMessages() {
    messagesList.querySelectorAll('video').forEach(releaseVideoElement);
    mediaObserver.disconnect();
    messagesList.innerHTML = '';
    if (!messages.length) {
      emptyChat.classList.remove('hidden');
      applySearch();
      return;
    }
    emptyChat.classList.add('hidden');
    messages.forEach((m, i) => appendMessageElement(m, i > 0 ? messages[i - 1] : null));
    scrollToBottom();
    applySearch();
  }

  function appendMessageElement(msg, prevMsg) {
    // Date separator
    const dateStr = formatDateLabel(msg.createdAt);
    const prevDateStr = prevMsg ? formatDateLabel(prevMsg.createdAt) : null;
    if (dateStr !== prevDateStr) {
      const sep = document.createElement('div');
      sep.className = 'date-sep';
      sep.textContent = dateStr;
      messagesList.appendChild(sep);
    }

    const isMe = msg.senderRole === myRole;
    const isGrouped = prevMsg && prevDateStr === dateStr && prevMsg.senderRole === msg.senderRole && (msg.createdAt - prevMsg.createdAt < 180000);

    const row = document.createElement('div');
    const isMediaMsg = Boolean(msg.media && msg.media.url);
    row.className = `msg-row ${isMe ? 'me' : 'peer'}${isGrouped ? ' grouped' : ''}${isMediaMsg ? ' media-row' : ''}`;
    row.dataset.msgId = msg.id;
    row.dataset.search = [msg.text || '', msg.media ? (msg.media.originalName || msg.media.type || '') : ''].join(' ');

    // Swipe right to reply hint
    const swipeHint = document.createElement('span');
    swipeHint.className = 'swipe-hint';
    swipeHint.appendChild(svgIcon('i-reply', 'ico ico-sm'));
    row.appendChild(swipeHint);

    const wrap = document.createElement('div');
    wrap.className = 'msg-bubble-wrap';

    const bubble = document.createElement('div');
    bubble.className = 'msg-bubble';
    if (msg.media && msg.media.type === 'sticker') {
      bubble.classList.add('sticker-msg');
    }
    if (msg.media && msg.replyTo) {
      bubble.classList.add('reply-media');
      if (!msg.text) bubble.classList.add('media-no-text');
    }
    if (msg.media && !msg.text && !msg.replyTo) {
      bubble.classList.add('media-only');
    }

    if (msg.replyTo) {
      const quote = document.createElement('div');
      quote.className = 'msg-reply-quote';
      const author = document.createElement('span');
      author.className = 'msg-reply-author';
      author.textContent = msg.replyTo.author || 'Reply';
      const preview = document.createElement('span');
      preview.className = 'msg-reply-preview';
      preview.textContent = msg.replyTo.preview || (msg.replyTo.mediaType ? `[${msg.replyTo.mediaType.toUpperCase()}]` : 'Message');
      quote.appendChild(author);
      quote.appendChild(preview);
      bubble.appendChild(quote);
    }

    if (msg.media && msg.media.url) {
      const mediaWrap = document.createElement('div');
      mediaWrap.className = 'media-wrap';
      const isLatestMsg = messages.length > 0 && messages[messages.length - 1].id === msg.id;

      const applyMediaDisplaySize = (natW, natH) => {
        if (!natW || !natH) return;
        if (msg.media && msg.media.type === 'sticker') return;
        const isMobile = isMobileLayout();
        const maxW = isMobile
          ? Math.min(360, Math.round(window.innerWidth * 0.80))
          : Math.min(420, Math.round(window.innerWidth * 0.56));
        const maxH = Math.round(window.innerHeight * 0.58);
        const ratio = natW / natH;

        // Avoid aggressively upscaling tiny media so crispness stays high
        let targetW = natW < 180 ? natW : Math.max(natW, Math.min(maxW, 280));
        targetW = Math.min(targetW, maxW);
        let targetH = targetW / ratio;
        if (targetH > maxH) {
          targetH = maxH;
          targetW = Math.round(targetH * ratio);
        }
        mediaWrap.style.width = `${Math.max(120, Math.round(targetW))}px`;
        mediaWrap.style.aspectRatio = `${natW} / ${natH}`;
        mediaWrap.dataset.sized = '1';
      };

      const keepLatestInView = () => {
        if (isLatestMsg || isNearBottom()) {
          requestAnimationFrame(() => scrollToBottom(false));
        }
      };

      // Reserve exact aspect ratio immediately before bytes finish downloading (prevents layout shift & fixes autoplay observer)
      if (msg.media.width && msg.media.height) {
        applyMediaDisplaySize(msg.media.width, msg.media.height);
      }

      if (msg.media.type === 'video') {
        const video = createAutoplayVideo(msg.media.url, {
          poster: msg.media.thumbUrl || null,
          preload: 'auto',
          wrap: mediaWrap,
          eager: true
        });
        video.dataset.inView = isLatestMsg ? '1' : '0';
        video.addEventListener('loadedmetadata', () => {
          applyMediaDisplaySize(video.videoWidth, video.videoHeight);
          keepLatestInView();
        });
        if (video.readyState >= 1 && video.videoWidth) {
          applyMediaDisplaySize(video.videoWidth, video.videoHeight);
        }
        mediaWrap.insertBefore(video, mediaWrap.firstChild);
        mediaObserver.observe(video);
        if (isLatestMsg && lightboxModal.classList.contains('hidden')) {
          safePlayVideo(video);
        }

        const soundBtn = document.createElement('button');
        soundBtn.className = 'sound-btn';
        soundBtn.type = 'button';
        const setSoundUi = () => {
          soundBtn.innerHTML = '';
          soundBtn.classList.toggle('unmuted', !video.muted);
          soundBtn.setAttribute('aria-label', video.muted ? 'Unmute audio' : 'Mute audio');
          soundBtn.title = video.muted ? 'Unmute' : 'Mute';
          soundBtn.appendChild(svgIcon(video.muted ? 'i-vol-off' : 'i-vol-on', 'ico ico-xs'));
        };
        setSoundUi();
        soundBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          video.muted = !video.muted;
          video.dataset.userUnmuted = video.muted ? '0' : '1';
          if (!video.muted && video.paused) safePlayVideo(video);
          setSoundUi();
        });
        mediaWrap.appendChild(soundBtn);

        video.addEventListener('click', (e) => {
          e.stopPropagation();
          openLightbox(msg);
        });
      } else {
        const img = document.createElement('img');
        img.src = msg.media.url;
        img.alt = msg.media.originalName || 'media';
        // Eager loading & auto decoding ensure large GIFs, stickers & high-res images render & animate immediately in chat
        img.loading = 'eager';
        img.decoding = 'auto';
        if (isLatestMsg) img.fetchPriority = 'high';
        if (!msg.media.width && msg.media.type !== 'sticker') {
          mediaWrap.classList.add('is-img-loading');
        }
        img.addEventListener('load', () => {
          mediaWrap.classList.remove('is-img-loading');
          applyMediaDisplaySize(img.naturalWidth, img.naturalHeight);
          keepLatestInView();
        }, { once: true });
        img.addEventListener('error', () => {
          mediaWrap.classList.remove('is-img-loading');
          if (!img.dataset.retried) {
            img.dataset.retried = '1';
            setTimeout(() => {
              const sep = msg.media.url.includes('?') ? '&' : '?';
              img.src = `${msg.media.url}${sep}_r=${Date.now()}`;
            }, 1000);
          }
        });
        if (img.complete && img.naturalWidth) {
          mediaWrap.classList.remove('is-img-loading');
          applyMediaDisplaySize(img.naturalWidth, img.naturalHeight);
        }
        mediaWrap.appendChild(img);

        if (msg.media.type === 'gif' || msg.media.type === 'sticker') {
          const topTag = document.createElement('div');
          topTag.className = 'media-overlay-top';
          const tag = document.createElement('span');
          tag.className = 'media-tag';
          tag.textContent = msg.media.type === 'sticker' ? 'STICKER' : 'GIF';
          topTag.appendChild(tag);
          mediaWrap.appendChild(topTag);
        }

        img.addEventListener('click', (e) => {
          e.stopPropagation();
          openLightbox(msg);
        });
      }

      bubble.appendChild(mediaWrap);
    }

    if (msg.text) {
      const textEl = document.createElement('div');
      textEl.className = 'msg-text';
      textEl.textContent = msg.text;
      bubble.appendChild(textEl);
    }

    const meta = document.createElement('div');
    meta.className = 'msg-meta';
    if (msg.editedAt) {
      const editedSpan = document.createElement('span');
      editedSpan.className = 'msg-edited-label';
      editedSpan.textContent = 'edited';
      meta.appendChild(editedSpan);
    }
    const timeSpan = document.createElement('span');
    timeSpan.textContent = formatTime(msg.createdAt);
    meta.appendChild(timeSpan);

    if (isMe) {
      const statusSpan = document.createElement('span');
      statusSpan.className = 'status-ico';
      statusSpan.dataset.statusId = msg.id;
      updateStatusIcon(statusSpan, msg.status);
      meta.appendChild(statusSpan);
    }

    bubble.appendChild(meta);
    wrap.appendChild(bubble);

    // Desktop hover trigger
    const hoverBtn = document.createElement('button');
    hoverBtn.className = 'msg-hover-trigger';
    hoverBtn.type = 'button';
    hoverBtn.title = 'React / Reply';
    hoverBtn.setAttribute('aria-label', 'React or reply to message');
    hoverBtn.appendChild(svgIcon('i-smile', 'ico ico-xs'));
    hoverBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      openMsgMenu(msg);
    });
    wrap.appendChild(hoverBtn);

    row.appendChild(wrap);

    // Tap/long-press on bubble opens action menu
    let lpTimer = null;
    let longPressed = false;
    bubble.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      openMsgMenu(msg);
    });
    bubble.addEventListener('click', (e) => {
      if (longPressed) {
        longPressed = false;
        return;
      }
      if (e.target.closest('button') || e.target.tagName === 'IMG' || e.target.tagName === 'VIDEO') return;
      openMsgMenu(msg);
    });

    // Swipe right to reply (mobile touch gesture)
    let startX = 0;
    let startY = 0;
    let swiping = false;
    let swipeDist = 0;
    row.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
      swiping = false;
      swipeDist = 0;
      longPressed = false;
      lpTimer = setTimeout(() => {
        if (!swiping) {
          longPressed = true;
          vibrate(18);
          openMsgMenu(msg);
        }
      }, 500);
    }, { passive: true });

    row.addEventListener('touchmove', (e) => {
      if (!e.touches || !e.touches.length) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (Math.abs(dy) > 12 && !swiping) {
        clearTimeout(lpTimer);
        return;
      }
      if (dx > 12 && dx > Math.abs(dy)) {
        clearTimeout(lpTimer);
        swiping = true;
        swipeDist = Math.min(dx * 0.65, 68);
        row.style.transition = 'none';
        row.style.transform = `translateX(${swipeDist}px)`;
        swipeHint.style.opacity = String(Math.min(swipeDist / 50, 1));
      } else if (swiping && dx <= 0) {
        swipeDist = 0;
        row.style.transform = 'translateX(0)';
        swipeHint.style.opacity = '0';
      }
    }, { passive: true });

    const finishSwipe = (shouldReply) => {
      clearTimeout(lpTimer);
      if (swiping) {
        const finalDist = swipeDist;
        row.style.transition = 'transform 0.2s cubic-bezier(0.22, 1, 0.36, 1)';
        row.style.transform = 'translateX(0)';
        swipeHint.style.opacity = '0';
        if (shouldReply && finalDist >= 48) {
          vibrate(16);
          setReplyTarget(msg);
        }
      }
      swiping = false;
      swipeDist = 0;
    };
    row.addEventListener('touchend', () => finishSwipe(true));
    row.addEventListener('touchcancel', () => finishSwipe(false));

    // Reactions
    const reactionsDiv = document.createElement('div');
    reactionsDiv.className = 'msg-reactions';
    reactionsDiv.dataset.reactionsId = msg.id;
    renderReactions(reactionsDiv, msg.id, msg.reactions || []);
    row.appendChild(reactionsDiv);

    messagesList.appendChild(row);
  }

  function renderReactions(container, messageId, reactions) {
    container.innerHTML = '';
    reactions.forEach((r) => {
      const chip = document.createElement('button');
      chip.className = `reaction-chip${r.by === myRole ? ' mine' : ''}`;
      if (r.media && r.media.url) {
        if (r.media.type === 'video') {
          const v = document.createElement('video');
          v.src = r.media.url;
          if (r.media.thumbUrl) v.poster = r.media.thumbUrl;
          v.muted = true;
          v.defaultMuted = true;
          v.loop = true;
          v.autoplay = true;
          v.playsInline = true;
          v.preload = 'auto';
          v.setAttribute('muted', '');
          v.setAttribute('autoplay', '');
          v.setAttribute('loop', '');
          v.setAttribute('playsinline', '');
          v.setAttribute('webkit-playsinline', '');
          v.addEventListener('canplay', () => safePlayVideo(v, { forceMuted: true }), { once: true });
          chip.appendChild(v);
          safePlayVideo(v, { forceMuted: true });
        } else {
          const img = document.createElement('img');
          img.src = r.media.url;
          img.loading = 'eager';
          img.alt = 'reaction';
          chip.appendChild(img);
        }
      } else {
        chip.textContent = r.emoji;
      }
      chip.addEventListener('click', () => {
        socket.emit('toggle-reaction', { messageId, emoji: r.emoji, media: r.media });
      });
      container.appendChild(chip);
    });
  }

  // ==================== MESSAGE ACTION MENU ====================
  function openMsgMenu(msg) {
    closeEmoji();
    activeMenuMsg = msg;
    renderMsgMenuReactions();
    btnMenuCopy.classList.toggle('hidden', !msg.text);
    if (btnMenuEdit) {
      btnMenuEdit.classList.remove('hidden');
      const editLabel = btnMenuEdit.querySelector('span:last-child');
      if (editLabel) {
        editLabel.textContent = msg.media ? (msg.text ? 'Edit Caption' : 'Add Caption') : 'Edit Message';
      }
    }
    if (btnMenuUnsend) btnMenuUnsend.classList.remove('hidden');
    msgMenuBackdrop.classList.remove('hidden');
    msgMenu.classList.remove('hidden');
  }
  function closeMsgMenu() {
    msgMenuBackdrop.classList.add('hidden');
    msgMenu.classList.add('hidden');
    activeMenuMsg = null;
  }
  msgMenuBackdrop.addEventListener('click', closeMsgMenu);

  document.getElementById('msg-menu-reactions').addEventListener('click', (e) => {
    const emojiBtn = e.target.closest('[data-emoji]');
    if (!emojiBtn || !activeMenuMsg) return;
    socket.emit('toggle-reaction', {
      messageId: activeMenuMsg.id,
      emoji: emojiBtn.dataset.emoji
    });
    vibrate(10);
    closeMsgMenu();
  });

  document.getElementById('btn-menu-react-media').addEventListener('click', () => {
    if (!activeMenuMsg) return;
    const id = activeMenuMsg.id;
    closeMsgMenu();
    openGallery({ type: 'react', targetMessageId: id });
  });

  document.getElementById('btn-menu-reply').addEventListener('click', () => {
    if (!activeMenuMsg) return;
    setReplyTarget(activeMenuMsg);
    closeMsgMenu();
  });

  document.getElementById('btn-menu-reply-media').addEventListener('click', () => {
    if (!activeMenuMsg) return;
    const msg = activeMenuMsg;
    setReplyTarget(msg);
    closeMsgMenu();
    openGallery({ type: 'reply', targetMessageId: msg.id });
  });

  btnMenuCopy.addEventListener('click', () => {
    if (!activeMenuMsg || !activeMenuMsg.text) return;
    copyText(activeMenuMsg.text, 'Message copied');
    closeMsgMenu();
  });

  if (btnMenuEdit) {
    btnMenuEdit.addEventListener('click', () => {
      if (!activeMenuMsg) return;
      const msg = activeMenuMsg;
      closeMsgMenu();
      startEditMessage(msg);
    });
  }

  if (btnMenuUnsend) {
    btnMenuUnsend.addEventListener('click', () => {
      if (!activeMenuMsg) return;
      socket.emit('unsend-message', { messageId: activeMenuMsg.id });
      closeMsgMenu();
      showToast('Message unsent');
    });
  }

  // ==================== LIGHTBOX ====================
  function openLightbox(msg) {
    if (!msg.media) return;
    // Pause inline chat videos so audio cannot double-play behind the lightbox
    messagesList.querySelectorAll('video').forEach((v) => {
      if (!v.paused) v.pause();
    });
    lightboxContent.innerHTML = '';
    lightboxTitle.textContent = msg.media.originalName || (msg.media.type === 'video' ? 'Video' : 'Image');
    const dlName = encodeURIComponent(msg.media.originalName || 'media');
    lightboxDownload.href = msg.media.url.includes('?')
      ? `${msg.media.url}&download=1&name=${dlName}`
      : `${msg.media.url}?download=1&name=${dlName}`;
    lightboxDownload.download = msg.media.originalName || 'media';

    if (msg.media.type === 'video') {
      const v = createAutoplayVideo(msg.media.url, {
        poster: msg.media.thumbUrl || null,
        controls: true,
        preload: 'auto',
        wrap: lightboxContent,
        eager: true
      });
      lightboxContent.appendChild(v);
      safePlayVideo(v);
    } else {
      const img = document.createElement('img');
      img.src = msg.media.url;
      img.alt = msg.media.originalName || '';
      img.loading = 'eager';
      img.decoding = 'auto';
      img.fetchPriority = 'high';
      lightboxContent.appendChild(img);
    }

    if (msg.text) {
      lightboxCaption.textContent = msg.text;
      lightboxCaption.classList.remove('hidden');
    } else {
      lightboxCaption.classList.add('hidden');
    }

    lightboxModal.classList.remove('hidden');
  }
  function closeLightbox() {
    lightboxModal.classList.add('hidden');
    lightboxContent.querySelectorAll('video').forEach(releaseVideoElement);
    lightboxContent.classList.remove('is-buffering', 'has-media-error');
    lightboxContent.innerHTML = '';
    resumeVisibleChatVideos();
  }
  document.getElementById('btn-close-lightbox').addEventListener('click', closeLightbox);
  lightboxModal.addEventListener('click', (e) => {
    if (e.target === lightboxModal || e.target === lightboxContent) closeLightbox();
  });

  // ==================== REPLY, EDIT & COMPOSER ====================
  function setSendButtonMode(isEditing) {
    if (!btnSendMessage) return;
    btnSendMessage.classList.toggle('is-editing', Boolean(isEditing));
    btnSendMessage.title = isEditing ? 'Save edit' : 'Send';
    btnSendMessage.setAttribute('aria-label', isEditing ? 'Save edited message' : 'Send message');
    btnSendMessage.innerHTML = '';
    btnSendMessage.appendChild(svgIcon(isEditing ? 'i-check' : 'i-send', 'ico'));
  }

  function startEditMessage(msg) {
    clearReplyTarget();
    editTarget = {
      id: msg.id,
      hasMedia: Boolean(msg.media && msg.media.url)
    };
    if (editBannerText) editBannerText.textContent = msg.text || (msg.media ? `[${msg.media.type.toUpperCase()}]` : '');
    if (editBanner) editBanner.classList.remove('hidden');
    messageInput.value = msg.text || '';
    autoResizeInput();
    updateComposerState();
    setSendButtonMode(true);
    messageInput.focus();
    try {
      const len = messageInput.value.length;
      messageInput.setSelectionRange(len, len);
    } catch {}
  }

  function clearEditTarget() {
    if (!editTarget) return;
    editTarget = null;
    if (editBanner) editBanner.classList.add('hidden');
    if (editBannerText) editBannerText.textContent = '';
    messageInput.value = '';
    autoResizeInput();
    setSendButtonMode(false);
    updateComposerState();
  }

  const btnCancelEdit = document.getElementById('btn-cancel-edit');
  if (btnCancelEdit) btnCancelEdit.addEventListener('click', clearEditTarget);

  function setReplyTarget(msg) {
    if (editTarget) clearEditTarget();
    const author = msg.senderRole === myRole ? 'You' : (myRole === 'host' ? 'Joiner' : 'Host');
    replyTarget = {
      id: msg.id,
      author,
      preview: msg.text || (msg.media ? `[${msg.media.type.toUpperCase()}] ${msg.media.originalName || ''}` : 'Message'),
      mediaType: msg.media ? msg.media.type : null
    };
    replyBannerText.textContent = replyTarget.preview;
    replyBanner.classList.remove('hidden');
    messageInput.focus();
  }

  function clearReplyTarget() {
    replyTarget = null;
    replyBanner.classList.add('hidden');
  }
  document.getElementById('btn-cancel-reply').addEventListener('click', clearReplyTarget);

  function autoResizeInput() {
    messageInput.style.height = 'auto';
    const next = Math.min(messageInput.scrollHeight, 112);
    // While the chat is hidden scrollHeight is 0 — fall back to the CSS height instead of collapsing.
    messageInput.style.height = next > 0 ? `${next}px` : '';
  }

  function updateComposerState() {
    if (editTarget && editTarget.hasMedia) {
      btnSendMessage.disabled = false;
      return;
    }
    btnSendMessage.disabled = messageInput.value.trim().length === 0;
  }

  function sendTextMessage() {
    if (!currentPin) return;
    const text = messageInput.value.trim();
    if (editTarget) {
      if (!text && !editTarget.hasMedia) return;
      const targetId = editTarget.id;
      socket.emit('edit-message', { messageId: targetId, text }, (res) => {
        if (!editTarget || editTarget.id !== targetId) return;
        if (!res || !res.ok) {
          showToast((res && res.error) || 'Could not edit message');
          return;
        }
        clearEditTarget();
        showToast('Message edited');
        vibrate(8);
      });
      return;
    }
    if (!text) return;
    socket.emit('send-message', { text, replyTo: replyTarget });
    messageInput.value = '';
    autoResizeInput();
    updateComposerState();
    clearReplyTarget();
    closeEmoji();
    socket.emit('typing', { isTyping: false });
    vibrate(8);
  }

  btnSendMessage.addEventListener('click', sendTextMessage);
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendTextMessage();
    }
  });
  messageInput.addEventListener('input', (e) => {
    if (e && e.dataTransfer) {
      const files = collectMediaFiles(e.dataTransfer);
      if (files.length) {
        sendUploadedMedia(files, messageInput.value);
        return;
      }
    }
    autoResizeInput();
    updateComposerState();
    socket.emit('typing', { isTyping: Boolean(messageInput.value.trim()) });
    clearTimeout(typingTimer);
    typingTimer = setTimeout(() => socket.emit('typing', { isTyping: false }), 1200);
    if (isNearBottom()) scrollToBottom(false);
  });

  // Mobile keyboards (Gboard / Samsung / iOS) can insert GIFs & stickers as files
  messageInput.addEventListener('beforeinput', (e) => {
    if (!e.dataTransfer) return;
    const files = collectMediaFiles(e.dataTransfer);
    if (!files.length) return;
    e.preventDefault();
    sendUploadedMedia(files, messageInput.value);
  });

  document.addEventListener('paste', (e) => {
    if (chatScreen.classList.contains('hidden') || !currentPin) return;
    const target = e.target;
    if (target && target.closest && target.closest('.modal, .bottom-sheet, .lightbox')) return;
    const files = collectMediaFiles(e.clipboardData);
    if (!files.length) return;
    e.preventDefault();
    const caption = target === messageInput ? messageInput.value : '';
    sendUploadedMedia(files, caption);
  });

  let dragCounter = 0;
  chatScreen.addEventListener('dragenter', (e) => {
    if (!e.dataTransfer || !Array.from(e.dataTransfer.types || []).includes('Files')) return;
    dragCounter += 1;
    chatScreen.classList.add('drag-over');
  });
  chatScreen.addEventListener('dragover', (e) => {
    if (e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files')) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
    }
  });
  chatScreen.addEventListener('dragleave', () => {
    dragCounter = Math.max(0, dragCounter - 1);
    if (dragCounter === 0) chatScreen.classList.remove('drag-over');
  });
  chatScreen.addEventListener('drop', (e) => {
    dragCounter = 0;
    chatScreen.classList.remove('drag-over');
    const hasFiles = e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    if (hasFiles) e.preventDefault();
    const files = collectMediaFiles(e.dataTransfer);
    if (!files.length) {
      if (hasFiles) showToast('Only image, GIF, video, or sticker files are supported');
      return;
    }
    e.preventDefault();
    sendUploadedMedia(files, '');
  });

  autoResizeInput();
  updateComposerState();

  // ==================== MEDIA FILE HELPERS ====================
  const UPLOAD_ACCEPT = {
    image: 'image/png,image/jpeg,image/webp,image/apng,image/avif,image/heic,image/heif,.png,.jpg,.jpeg,.webp,.apng,.avif,.heic,.heif,.bmp',
    gif: 'image/gif,.gif',
    video: 'video/*,.mp4,.webm,.mov,.m4v,.3gp,.3g2,.mkv,.ogv,.ogg,.mpeg,.mpg',
    sticker: 'image/*,image/gif,.gif,.png,.jpg,.jpeg,.webp,.apng,.avif,.heic,.heif'
  };

  function isMediaFile(file) {
    if (!file) return false;
    const type = String(file.type || '').toLowerCase();
    const name = String(file.name || '').toLowerCase();
    if (type.startsWith('image/') || type.startsWith('video/')) return true;
    return /\.(gif|png|jpe?g|webp|apng|avif|heic|heif|bmp|jfif|mp4|m4v|webm|mov|3gp|3g2|mkv|ogv|ogg|mpeg|mpg)$/i.test(name);
  }

  function collectMediaFiles(transfer) {
    if (!transfer) return [];
    const raw = [];
    if (transfer.files && transfer.files.length) {
      raw.push(...Array.from(transfer.files));
    }
    if (transfer.items && transfer.items.length) {
      Array.from(transfer.items).forEach((item) => {
        if (item && item.kind === 'file') {
          const file = item.getAsFile && item.getAsFile();
          if (file) raw.push(file);
        }
      });
    }
    const seen = new Set();
    return raw.filter((file) => {
      if (!isMediaFile(file)) return false;
      const key = `${file.name || 'clipboard'}|${file.size}|${file.type}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function sendUploadedMedia(files, caption = '') {
    if (!files || !files.length || !currentPin) return;
    const text = String(caption || '').trim();
    const pendingReply = replyTarget;
    uploadFiles(files, (added) => {
      if (!added || !added.length) return;
      added.forEach((item, index) => {
        socket.emit('send-message', {
          text: index === 0 ? text : '',
          media: buildMediaPayload(item),
          replyTo: index === 0 ? pendingReply : null
        });
      });
      if (text && !editTarget && messageInput.value.trim() === text) {
        messageInput.value = '';
        autoResizeInput();
        updateComposerState();
      }
      if (pendingReply && replyTarget === pendingReply) {
        clearReplyTarget();
      }
      vibrate(10);
      showToast(`Sent ${added.length} media item(s)`);
    });
  }

  // ==================== DEDICATED UPLOAD PAGE ====================
  function renderUploadTypeButtons() {
    if (!uploadPageTypes) return;
    uploadPageTypes.querySelectorAll('.upload-tag').forEach((btn) => {
      const active = btn.dataset.type === uploadPageType;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    if (uploadPageFileInput) {
      uploadPageFileInput.accept = UPLOAD_ACCEPT[uploadPageType] || UPLOAD_ACCEPT.image;
    }
  }

  function renderUploadTagList() {
    if (!uploadPageTagList) return;
    uploadPageTagList.innerHTML = '';
    if (!knownTags.length) {
      const empty = document.createElement('span');
      empty.className = 'upload-page-tag-empty';
      empty.textContent = 'No custom tags yet — create one below.';
      uploadPageTagList.appendChild(empty);
      return;
    }
    knownTags.forEach((tag) => {
      const wrap = document.createElement('div');
      wrap.className = 'upload-tag-wrap';

      const btn = document.createElement('button');
      btn.type = 'button';
      const active = uploadPageSelectedTags.some((t) => t.toLowerCase() === tag.toLowerCase());
      btn.className = `upload-tag upload-page-tag-chip${active ? ' active' : ''}`;
      btn.dataset.tag = tag;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
      btn.textContent = `#${tag}`;
      btn.addEventListener('click', () => {
        const idx = uploadPageSelectedTags.findIndex((t) => t.toLowerCase() === tag.toLowerCase());
        if (idx === -1) uploadPageSelectedTags.push(tag);
        else uploadPageSelectedTags.splice(idx, 1);
        renderUploadTagList();
        vibrate(6);
      });

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'upload-tag-delete';
      delBtn.dataset.deleteTag = tag;
      delBtn.title = `Delete tag #${tag}`;
      delBtn.setAttribute('aria-label', `Delete tag ${tag}`);
      delBtn.appendChild(svgIcon('i-x', 'ico ico-xxs'));
      delBtn.addEventListener('click', async (e) => {
        e.stopPropagation();
        if (delBtn.disabled) return;
        const confirmed = window.confirm(
          `Delete tag "#${tag}" from the app?\nMedia using this tag will be kept without this tag.`
        );
        if (!confirmed) return;
        delBtn.disabled = true;
        try {
          const res = await fetch(`/api/tags/${encodeURIComponent(tag)}`, { method: 'DELETE' });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            showToast(data.error || 'Could not delete tag');
            delBtn.disabled = false;
            return;
          }
          if (Array.isArray(data.tags)) knownTags = data.tags;
          else knownTags = knownTags.filter((t) => t.toLowerCase() !== tag.toLowerCase());

          uploadPageSelectedTags = uploadPageSelectedTags.filter((t) => t.toLowerCase() !== tag.toLowerCase());
          if (galleryTag && galleryTag.toLowerCase() === tag.toLowerCase()) {
            galleryTag = knownTags.length ? knownTags[0] : '';
          }
          galleryTagsSignature = '';
          if (previewItem && Array.isArray(previewItem.tags)) {
            previewItem.tags = previewItem.tags.filter((t) => String(t).toLowerCase() !== tag.toLowerCase());
            if (!previewItem.tags.length && previewItem.type) previewItem.tags = [previewItem.type];
            if (previewModal && !previewModal.classList.contains('hidden')) {
              renderPreviewTags();
            }
          }
          renderUploadTagList();
          fetchGallery();
          const count = Number(data.affectedCount) || 0;
          showToast(
            count > 0
              ? `Deleted tag "#${tag}" (removed from ${count} item${count > 1 ? 's' : ''})`
              : `Deleted tag "#${tag}"`
          );
          vibrate(10);
        } catch {
          showToast('Could not delete tag');
          delBtn.disabled = false;
        }
      });

      wrap.append(btn, delBtn);
      uploadPageTagList.appendChild(wrap);
    });
  }

  function renderUploadFileList() {
    if (!uploadPageFileList) return;
    uploadPageFileList.innerHTML = '';
    uploadPageFiles.forEach((file, index) => {
      const row = document.createElement('div');
      row.className = 'upload-page-file-item';
      const info = document.createElement('div');
      info.className = 'upload-page-file-info';
      const name = document.createElement('span');
      name.className = 'upload-page-file-name';
      name.textContent = file.name || 'media';
      const size = document.createElement('span');
      size.className = 'upload-page-file-size';
      const kb = (file.size || 0) / 1024;
      size.textContent = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(kb))} KB`;
      info.append(name, size);
      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.className = 'icon-btn icon-btn-sm upload-page-file-remove';
      removeBtn.title = 'Remove file';
      removeBtn.setAttribute('aria-label', `Remove ${file.name || 'file'}`);
      removeBtn.appendChild(svgIcon('i-x', 'ico ico-xs'));
      removeBtn.addEventListener('click', () => {
        uploadPageFiles.splice(index, 1);
        renderUploadFileList();
      });
      row.append(info, removeBtn);
      uploadPageFileList.appendChild(row);
    });
    updateUploadSubmitState();
  }

  function updateUploadSubmitState() {
    if (!btnUploadPageSubmit) return;
    const count = uploadPageFiles.length;
    const disabled = !count || uploadPageBusy;
    btnUploadPageSubmit.disabled = disabled;
    if (uploadPageSubmitLabel) {
      if (uploadPageBusy) uploadPageSubmitLabel.textContent = 'Uploading…';
      else if (count) uploadPageSubmitLabel.textContent = `Upload ${count} file${count > 1 ? 's' : ''}`;
      else uploadPageSubmitLabel.textContent = 'Upload';
    }
  }

  async function refreshKnownTags() {
    try {
      const res = await fetch('/api/tags');
      const data = await res.json();
      if (Array.isArray(data.tags)) knownTags = data.tags;
    } catch {}
    return knownTags;
  }

  function openUploadPinModal() {
    if (!uploadPinModal) return;
    closeEmoji();
    closeSideMore();
    uploadPinUnlocked = false;
    if (uploadPinInput) {
      uploadPinInput.value = '';
      uploadPinInput.classList.remove('shake');
    }
    if (uploadPinError) uploadPinError.classList.add('hidden');
    uploadPinModal.classList.remove('hidden');
    setTimeout(() => {
      if (uploadPinInput) uploadPinInput.focus();
    }, 50);
  }

  function closeUploadPinModal() {
    if (!uploadPinModal) return;
    uploadPinModal.classList.add('hidden');
    if (uploadPinInput) {
      uploadPinInput.value = '';
      uploadPinInput.classList.remove('shake');
    }
    if (uploadPinError) uploadPinError.classList.add('hidden');
  }

  if (btnCloseUploadPin) btnCloseUploadPin.addEventListener('click', closeUploadPinModal);
  if (btnCancelUploadPin) btnCancelUploadPin.addEventListener('click', closeUploadPinModal);
  if (uploadPinModal) {
    uploadPinModal.addEventListener('click', (e) => {
      if (e.target === uploadPinModal) closeUploadPinModal();
    });
  }
  if (uploadPinInput) {
    uploadPinInput.addEventListener('input', () => {
      uploadPinInput.value = uploadPinInput.value.replace(/\D/g, '').slice(0, 4);
      if (uploadPinError) uploadPinError.classList.add('hidden');
      uploadPinInput.classList.remove('shake');
    });
  }
  if (uploadPinForm) {
    uploadPinForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const entered = uploadPinInput ? uploadPinInput.value.trim() : '';
      if (!entered) {
        if (uploadPinError) {
          uploadPinError.textContent = 'Enter the 4-digit PIN.';
          uploadPinError.classList.remove('hidden');
        }
        return;
      }
      const submitBtn = document.getElementById('btn-submit-upload-pin');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await fetch('/api/auth/verify-upload-pin', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pin: entered })
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data && data.ok) {
          uploadPinUnlocked = true;
          closeUploadPinModal();
          openUploadPage();
          vibrate(10);
          return;
        }
        if (uploadPinError) {
          uploadPinError.textContent = (data && data.error) || 'Incorrect PIN. Access denied.';
          uploadPinError.classList.remove('hidden');
        }
        if (uploadPinInput) {
          uploadPinInput.value = '';
          uploadPinInput.classList.remove('shake');
          void uploadPinInput.offsetWidth;
          uploadPinInput.classList.add('shake');
          uploadPinInput.focus();
        }
        vibrate(25);
      } catch {
        if (uploadPinError) {
          uploadPinError.textContent = 'Could not verify PIN. Check connection.';
          uploadPinError.classList.remove('hidden');
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });
  }

  function openUploadPage() {
    if (!uploadPage || !uploadPinUnlocked) return;
    closeEmoji();
    closeSideMore();
    uploadPage.classList.remove('hidden');
    renderUploadTypeButtons();
    renderUploadTagList();
    renderUploadFileList();
    refreshKnownTags().then(() => renderUploadTagList());
  }

  function closeUploadPage() {
    if (!uploadPage) return;
    uploadPinUnlocked = false;
    uploadPage.classList.add('hidden');
    uploadPageFiles = [];
    if (uploadPageFileInput) uploadPageFileInput.value = '';
    renderUploadFileList();
  }

  if (btnCloseUploadPage) btnCloseUploadPage.addEventListener('click', closeUploadPage);

  if (uploadPageTypes) {
    uploadPageTypes.addEventListener('click', (e) => {
      const btn = e.target.closest('.upload-tag');
      if (!btn) return;
      uploadPageType = btn.dataset.type || 'image';
      renderUploadTypeButtons();
      vibrate(8);
    });
  }

  if (btnUploadPageAddTag) {
    btnUploadPageAddTag.addEventListener('click', async () => {
      if (btnUploadPageAddTag.disabled) return;
      const raw = uploadPageNewTag ? uploadPageNewTag.value : '';
      const name = raw.replace(/^#+/, '').replace(/\s+/g, ' ').trim();
      if (!name) {
        showToast('Enter a tag name first');
        return;
      }
      if (['image', 'gif', 'video', 'sticker'].includes(name.toLowerCase())) {
        showToast('Use the media type buttons for that');
        return;
      }
      btnUploadPageAddTag.disabled = true;
      try {
        const res = await fetch('/api/tags', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, type: uploadPageType })
        });
        const data = await res.json();
        if (!res.ok) {
          showToast(data.error || 'Could not create tag');
          return;
        }
        if (Array.isArray(data.tags)) knownTags = data.tags;
        const tag = data.tag || name;
        if (!uploadPageSelectedTags.some((t) => t.toLowerCase() === tag.toLowerCase())) {
          uploadPageSelectedTags.push(tag);
        }
        if (uploadPageNewTag) uploadPageNewTag.value = '';
        renderUploadTagList();
        showToast(data.folder ? `Tag "${tag}" & folder created` : `Tag "${tag}" ready`);
        vibrate(10);
      } catch {
        showToast('Could not create tag');
      } finally {
        btnUploadPageAddTag.disabled = false;
      }
    });
  }

  if (uploadPageNewTag) {
    uploadPageNewTag.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (btnUploadPageAddTag) btnUploadPageAddTag.click();
      }
    });
  }

  if (uploadPageFileInput) {
    uploadPageFileInput.addEventListener('change', () => {
      const picked = Array.from(uploadPageFileInput.files || []);
      const files = picked.filter(isMediaFile);
      if (files.length) {
        uploadPageFiles = files;
      } else if (picked.length) {
        uploadPageFileInput.value = '';
        showToast('Only image, GIF, video, or sticker files are supported');
      }
      renderUploadFileList();
    });
  }

  if (uploadPageDropzone) {
    uploadPageDropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      uploadPageDropzone.classList.add('drag-over');
    });
    uploadPageDropzone.addEventListener('dragleave', () => {
      uploadPageDropzone.classList.remove('drag-over');
    });
    uploadPageDropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      uploadPageDropzone.classList.remove('drag-over');
      const files = collectMediaFiles(e.dataTransfer);
      if (!files.length) {
        showToast('Only image, GIF, video, or sticker files are supported');
        return;
      }
      uploadPageFiles = files;
      renderUploadFileList();
    });
  }

  if (btnUploadPageSubmit) {
    btnUploadPageSubmit.addEventListener('click', () => {
      if (uploadPageBusy) return;
      if (!uploadPageFiles.length) {
        showToast('Choose files to upload first');
        return;
      }
      uploadPageBusy = true;
      updateUploadSubmitState();
      const filesToUpload = uploadPageFiles.slice();
      uploadFiles(filesToUpload, (added) => {
        uploadPageBusy = false;
        uploadPageFiles = [];
        if (uploadPageFileInput) uploadPageFileInput.value = '';
        renderUploadFileList();
        refreshKnownTags().then(() => renderUploadTagList());
        if (added && added.length) {
          vibrate(12);
        }
      }, {
        type: uploadPageType,
        tags: uploadPageSelectedTags.slice(),
        progressEl: uploadPageProgress,
        progressBarEl: uploadPageProgressBar,
        onError: () => {
          uploadPageBusy = false;
          updateUploadSubmitState();
        }
      });
    });
  }

  // ==================== GALLERY BOTTOM SHEET ====================
  function openGallery(mode = { type: 'send', targetMessageId: null }) {
    closeEmoji();
    galleryMode = mode;
    if (mode.type === 'react') {
      galleryModePill.textContent = 'React with Media';
      galleryModePill.classList.remove('hidden');
    } else if (mode.type === 'reply') {
      galleryModePill.textContent = 'Reply with Media';
      galleryModePill.classList.remove('hidden');
    } else {
      galleryModePill.classList.add('hidden');
    }
    galleryBackdrop.classList.remove('hidden');
    gallerySheet.classList.remove('hidden');
    gallerySheet.style.transform = '';
    fetchGallery();
  }

  function closeGallery() {
    galleryBackdrop.classList.add('hidden');
    gallerySheet.classList.add('hidden');
    gallerySheet.style.transform = '';
    galleryMode = { type: 'send', targetMessageId: null };
  }

  document.getElementById('btn-open-gallery').addEventListener('click', () => openGallery());
  document.getElementById('btn-close-gallery').addEventListener('click', closeGallery);
  galleryBackdrop.addEventListener('click', closeGallery);

  // Drag down handle to dismiss Gallery
  let sheetStartY = 0;
  galleryHandle.addEventListener('touchstart', (e) => {
    sheetStartY = e.touches[0].clientY;
    gallerySheet.style.transition = 'none';
  }, { passive: true });
  galleryHandle.addEventListener('touchmove', (e) => {
    if (!e.touches || !e.touches.length) return;
    const dy = e.touches[0].clientY - sheetStartY;
    if (dy > 0) gallerySheet.style.transform = `translateY(${dy}px)`;
  }, { passive: true });
  galleryHandle.addEventListener('touchend', (e) => {
    const dy = (e.changedTouches && e.changedTouches[0] ? e.changedTouches[0].clientY : sheetStartY) - sheetStartY;
    gallerySheet.style.transition = 'transform 0.22s ease';
    if (dy > 110) {
      closeGallery();
    } else {
      gallerySheet.style.transform = '';
    }
  });
  galleryHandle.addEventListener('touchcancel', () => {
    gallerySheet.style.transition = 'transform 0.22s ease';
    gallerySheet.style.transform = '';
  });

  galleryTypeTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('.gallery-type-btn');
    if (!btn || !btn.dataset.type) return;
    galleryType = btn.dataset.type;
    galleryTypeTabs.querySelectorAll('.gallery-type-btn').forEach((t) => {
      const active = t === btn;
      t.classList.toggle('active', active);
      t.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    vibrate(6);
    fetchGallery();
  });

  function createGalleryTagChip(label, tag) {
    const chip = document.createElement('button');
    chip.type = 'button';
    chip.className = 'gallery-tag-chip';
    chip.dataset.tag = tag || '';
    chip.textContent = label;
    chip.setAttribute('aria-pressed', 'false');
    chip.addEventListener('contextmenu', (e) => e.preventDefault());
    return chip;
  }

  function updateGalleryTagStates() {
    const activeKey = String(galleryTag || '').toLowerCase();
    document.querySelectorAll('.gallery-tag-chip').forEach((chip) => {
      const isActive = Boolean(activeKey) && String(chip.dataset.tag || '').toLowerCase() === activeKey;
      chip.classList.toggle('active', isActive);
      chip.setAttribute('aria-pressed', isActive ? 'true' : 'false');
    });
  }

  function renderGalleryTags() {
    const signature = galleryTags.map((t) => String(t).toLowerCase()).join('|');
    if (signature === galleryTagsSignature) {
      updateGalleryTagStates();
      return;
    }
    galleryTagsSignature = signature;
    const scroll1 = galleryTagStrip1.scrollLeft;
    const scroll2 = galleryTagStrip2.scrollLeft;
    galleryTagStrip1.innerHTML = '';
    galleryTagStrip2.innerHTML = '';
    if (galleryTags.length <= 2) {
      galleryTags.forEach((tag) => {
        galleryTagStrip1.appendChild(createGalleryTagChip(`#${tag}`, tag));
      });
    } else {
      galleryTags.forEach((tag, index) => {
        const chip = createGalleryTagChip(`#${tag}`, tag);
        (index % 2 === 0 ? galleryTagStrip1 : galleryTagStrip2).appendChild(chip);
      });
    }
    galleryTagStrip2.classList.toggle('hidden', galleryTagStrip2.children.length === 0);
    galleryTagStrip1.scrollLeft = scroll1;
    galleryTagStrip2.scrollLeft = scroll2;
    updateGalleryTagStates();
  }

  // ==================== HOLD & DRAG REORDER FOR GALLERY TAG SLIDES ====================
  let tagDragState = null;
  let suppressNextTagClick = false;

  function clearTagDragIndicators() {
    document.querySelectorAll('.gallery-tag-chip.drag-over-left, .gallery-tag-chip.drag-over-right, .gallery-tag-chip.drag-placeholder').forEach((el) => {
      el.classList.remove('drag-over-left', 'drag-over-right', 'drag-placeholder');
    });
  }

  function cancelTagDrag() {
    if (!tagDragState) return;
    clearTimeout(tagDragState.holdTimer);
    if (tagDragState.ghost) tagDragState.ghost.remove();
    clearTagDragIndicators();
    if (galleryTagsEl) galleryTagsEl.classList.remove('is-reordering');
    tagDragState = null;
  }

  function startTagReorderDrag(state, clientX, clientY) {
    state.active = true;
    suppressNextTagClick = true;
    vibrate(20);
    if (galleryTagsEl) galleryTagsEl.classList.add('is-reordering');

    const rect = state.chip.getBoundingClientRect();
    const ghost = state.chip.cloneNode(true);
    ghost.className = 'gallery-tag-chip tag-drag-ghost';
    if (state.chip.classList.contains('active')) ghost.classList.add('active');
    ghost.style.width = `${Math.round(rect.width)}px`;
    ghost.style.height = `${Math.round(rect.height)}px`;
    ghost.style.left = `${Math.round(clientX - rect.width / 2)}px`;
    ghost.style.top = `${Math.round(clientY - rect.height / 2)}px`;
    document.body.appendChild(ghost);
    state.ghost = ghost;
    state.offsetX = rect.width / 2;
    state.offsetY = rect.height / 2;
    state.chip.classList.add('drag-placeholder');
  }

  function updateTagReorderTarget(state, clientX, clientY) {
    if (!state.ghost) return;
    state.ghost.style.left = `${Math.round(clientX - state.offsetX)}px`;
    state.ghost.style.top = `${Math.round(clientY - state.offsetY)}px`;

    // Auto-scroll horizontal strip when dragging close to left/right edges
    [galleryTagStrip1, galleryTagStrip2].forEach((strip) => {
      if (!strip || strip.classList.contains('hidden')) return;
      const sr = strip.getBoundingClientRect();
      if (clientY >= sr.top - 12 && clientY <= sr.bottom + 12) {
        if (clientX < sr.left + 36) strip.scrollLeft -= 8;
        else if (clientX > sr.right - 36) strip.scrollLeft += 8;
      }
    });

    document.querySelectorAll('.gallery-tag-chip.drag-over-left, .gallery-tag-chip.drag-over-right').forEach((el) => {
      el.classList.remove('drag-over-left', 'drag-over-right');
    });

    const elUnder = document.elementFromPoint(clientX, clientY);
    const targetChip = elUnder ? elUnder.closest('.gallery-tag-chip:not(.tag-drag-ghost)') : null;
    if (!targetChip || targetChip === state.chip || !targetChip.dataset.tag) {
      state.targetTag = null;
      state.insertBefore = true;
      return;
    }
    const tr = targetChip.getBoundingClientRect();
    const insertBefore = clientX < tr.left + tr.width / 2;
    targetChip.classList.add(insertBefore ? 'drag-over-left' : 'drag-over-right');
    state.targetTag = targetChip.dataset.tag;
    state.insertBefore = insertBefore;
  }

  async function finishTagReorderDrag(state) {
    const draggedTag = state.tag;
    const targetTag = state.targetTag;
    const insertBefore = state.insertBefore;
    cancelTagDrag();

    if (!targetTag || targetTag.toLowerCase() === draggedTag.toLowerCase()) return;

    const nextOrder = galleryTags.slice();
    const fromIdx = nextOrder.findIndex((t) => t.toLowerCase() === draggedTag.toLowerCase());
    if (fromIdx === -1) return;
    const [moved] = nextOrder.splice(fromIdx, 1);
    let toIdx = nextOrder.findIndex((t) => t.toLowerCase() === targetTag.toLowerCase());
    if (toIdx === -1) return;
    if (!insertBefore) toIdx += 1;
    nextOrder.splice(toIdx, 0, moved);

    galleryTags = nextOrder;
    knownTags = nextOrder.slice();
    galleryTagsSignature = '';
    renderGalleryTags();
    if (uploadPage && !uploadPage.classList.contains('hidden')) {
      renderUploadTagList();
    }
    vibrate(12);

    try {
      const res = await fetch('/api/tags/reorder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ order: nextOrder })
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && Array.isArray(data.tags)) {
        galleryTags = data.tags;
        knownTags = data.tags;
        galleryTagsSignature = '';
        renderGalleryTags();
        showToast('Tag order saved');
      } else {
        showToast(data.error || 'Could not save tag order');
      }
    } catch {
      showToast('Could not save tag order');
    }
  }

  function handleGalleryTagPointerDown(e) {
    const chip = e.target.closest('.gallery-tag-chip:not(.tag-drag-ghost)');
    if (!chip || !chip.dataset.tag) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cancelTagDrag();
    const state = {
      chip,
      tag: chip.dataset.tag,
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      ghost: null,
      offsetX: 0,
      offsetY: 0,
      targetTag: null,
      insertBefore: true,
      holdTimer: null
    };
    state.holdTimer = setTimeout(() => {
      if (tagDragState === state && !state.active) {
        startTagReorderDrag(state, state.startX, state.startY);
      }
    }, 320);
    tagDragState = state;
  }

  if (galleryTagStrip1) galleryTagStrip1.addEventListener('pointerdown', handleGalleryTagPointerDown);
  if (galleryTagStrip2) galleryTagStrip2.addEventListener('pointerdown', handleGalleryTagPointerDown);

  document.addEventListener('pointermove', (e) => {
    if (!tagDragState || e.pointerId !== tagDragState.pointerId) return;
    if (!tagDragState.active) {
      if (Math.abs(e.clientX - tagDragState.startX) > 8 || Math.abs(e.clientY - tagDragState.startY) > 8) {
        cancelTagDrag();
      }
      return;
    }
    e.preventDefault();
    updateTagReorderTarget(tagDragState, e.clientX, e.clientY);
  }, { passive: false });

  document.addEventListener('pointerup', (e) => {
    if (!tagDragState || e.pointerId !== tagDragState.pointerId) return;
    if (tagDragState.active) {
      finishTagReorderDrag(tagDragState);
      setTimeout(() => { suppressNextTagClick = false; }, 120);
    } else {
      cancelTagDrag();
    }
  });
  document.addEventListener('pointercancel', (e) => {
    if (!tagDragState || e.pointerId !== tagDragState.pointerId) return;
    cancelTagDrag();
    suppressNextTagClick = false;
  });
  window.addEventListener('blur', () => {
    cancelTagDrag();
    suppressNextTagClick = false;
  });

  function handleGalleryTagClick(e) {
    if (suppressNextTagClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressNextTagClick = false;
      return;
    }
    const chip = e.target.closest('.gallery-tag-chip');
    if (!chip) return;
    galleryTag = chip.dataset.tag || '';
    updateGalleryTagStates();
    vibrate(6);
    fetchGallery();
  }
  galleryTagStrip1.addEventListener('click', handleGalleryTagClick);
  galleryTagStrip2.addEventListener('click', handleGalleryTagClick);

  function galleryItemKey(item) {
    return item.hash ? `hash:${item.hash}` : (item.url ? `url:${item.url}` : `id:${item.id}`);
  }

  function galleryCacheKey(type, tag) {
    return `${String(type || 'image').toLowerCase()}|${String(tag || '').toLowerCase()}`;
  }

  function ensureGallerySentinel() {
    if (!gallerySentinel) {
      gallerySentinel = document.createElement('div');
      gallerySentinel.className = 'gallery-sentinel';
      gallerySentinel.setAttribute('aria-hidden', 'true');
    }
    if (!gallerySentinelObserver && typeof IntersectionObserver !== 'undefined') {
      gallerySentinelObserver = new IntersectionObserver(
        (entries) => {
          if (entries.some((e) => e.isIntersecting)) {
            loadMoreGallery();
          }
        },
        { root: galleryGrid, rootMargin: '420px 0px' }
      );
    }
    return gallerySentinel;
  }

  function updateGallerySentinel() {
    if (gallerySentinelObserver && gallerySentinel) {
      gallerySentinelObserver.unobserve(gallerySentinel);
    }
    if (!galleryHasMore || !galleryItems.length) {
      if (gallerySentinel && gallerySentinel.parentNode) {
        gallerySentinel.parentNode.removeChild(gallerySentinel);
      }
      return;
    }
    const sentinel = ensureGallerySentinel();
    galleryGrid.appendChild(sentinel);
    if (gallerySentinelObserver) {
      gallerySentinelObserver.observe(sentinel);
    }
  }

  async function fetchGallery(options = {}) {
    const { force = false, preserveScroll = false } = options;
    const seq = ++galleryFetchSeq;
    try {
      // Ensure we always have a valid user-created tag selected (no "All" category)
      if (!galleryTags.length) {
        const tagRes = await fetch('/api/tags');
        const tagData = await tagRes.json();
        if (seq !== galleryFetchSeq) return;
        galleryTags = Array.isArray(tagData.tags) ? tagData.tags : [];
      }
      if (!galleryTags.length) {
        galleryTag = '';
        galleryItems = [];
        galleryHasMore = false;
        galleryNextOffset = 0;
        renderGalleryTags();
        renderGallery({ resetScroll: !preserveScroll });
        return;
      }
      if (!galleryTag || !galleryTags.some((t) => t.toLowerCase() === galleryTag.toLowerCase())) {
        galleryTag = galleryTags[0];
      }

      const key = galleryCacheKey(galleryType, galleryTag);
      const cached = !force ? galleryCache.get(key) : null;
      if (cached && (Date.now() - cached.ts) < GALLERY_CACHE_TTL_MS) {
        galleryItems = cached.items.slice();
        galleryHasMore = cached.hasMore;
        galleryNextOffset = cached.nextOffset;
        renderGalleryTags();
        renderGallery({ resetScroll: !preserveScroll });
        return;
      }
      if (cached && cached.items.length) {
        galleryItems = cached.items.slice();
        galleryHasMore = cached.hasMore;
        galleryNextOffset = cached.nextOffset;
        renderGalleryTags();
        renderGallery({ resetScroll: !preserveScroll });
      }

      const params = new URLSearchParams({
        filter: galleryType,
        tag: galleryTag,
        requireTag: '1',
        limit: String(GALLERY_PAGE_SIZE),
        offset: '0'
      });
      const res = await fetch(`/api/media?${params}`);
      const data = await res.json();
      if (seq !== galleryFetchSeq) return;

      galleryTags = Array.isArray(data.tags) ? data.tags : galleryTags;
      const stillValid = galleryTags.some((t) => t.toLowerCase() === String(galleryTag || '').toLowerCase());
      if (!stillValid) {
        galleryTag = galleryTags.length ? galleryTags[0] : '';
        if (galleryTag) {
          renderGalleryTags();
          const retryParams = new URLSearchParams({
            filter: galleryType,
            tag: galleryTag,
            requireTag: '1',
            limit: String(GALLERY_PAGE_SIZE),
            offset: '0'
          });
          const retryRes = await fetch(`/api/media?${retryParams}`);
          const retryData = await retryRes.json();
          if (seq !== galleryFetchSeq) return;
          galleryItems = Array.isArray(retryData.items) ? retryData.items : [];
          galleryHasMore = Boolean(retryData.hasMore);
          galleryNextOffset = Number(retryData.nextOffset) || galleryItems.length;
          galleryCache.set(galleryCacheKey(galleryType, galleryTag), {
            items: galleryItems.slice(),
            hasMore: galleryHasMore,
            nextOffset: galleryNextOffset,
            ts: Date.now()
          });
          renderGallery({ resetScroll: !preserveScroll });
          return;
        }
        galleryItems = [];
        galleryHasMore = false;
        galleryNextOffset = 0;
      } else {
        galleryItems = Array.isArray(data.items) ? data.items : [];
        galleryHasMore = Boolean(data.hasMore);
        galleryNextOffset = Number(data.nextOffset) || galleryItems.length;
        galleryCache.set(key, {
          items: galleryItems.slice(),
          hasMore: galleryHasMore,
          nextOffset: galleryNextOffset,
          ts: Date.now()
        });
      }
      renderGalleryTags();
      renderGallery({ resetScroll: !preserveScroll });
    } catch {
      if (seq !== galleryFetchSeq) return;
      galleryItems = [];
      galleryHasMore = false;
      galleryNextOffset = 0;
      renderGallery({ resetScroll: !preserveScroll });
    }
  }

  async function loadMoreGallery() {
    if (galleryLoadingMore || !galleryHasMore || !galleryTag || gallerySheet.classList.contains('hidden')) return;
    galleryLoadingMore = true;
    const seq = galleryFetchSeq;
    const reqType = galleryType;
    const reqTag = galleryTag;
    const reqOffset = galleryNextOffset;
    try {
      const params = new URLSearchParams({
        filter: reqType,
        tag: reqTag,
        requireTag: '1',
        limit: String(GALLERY_PAGE_SIZE),
        offset: String(reqOffset)
      });
      const res = await fetch(`/api/media?${params}`);
      const data = await res.json();
      if (seq !== galleryFetchSeq) return;
      const incoming = Array.isArray(data.items) ? data.items : [];
      const toAppend = [];
      for (const item of incoming) {
        const key = galleryItemKey(item);
        if (gallerySeenKeys.has(key)) continue;
        gallerySeenKeys.add(key);
        galleryItems.push(item);
        toAppend.push(item);
      }
      galleryHasMore = Boolean(data.hasMore) && incoming.length > 0;
      galleryNextOffset = Number(data.nextOffset) || (reqOffset + incoming.length);
      if (toAppend.length) {
        const frag = document.createDocumentFragment();
        toAppend.forEach((item) => frag.appendChild(createGalleryCard(item)));
        if (gallerySentinel && gallerySentinel.parentNode === galleryGrid) {
          galleryGrid.insertBefore(frag, gallerySentinel);
        } else {
          galleryGrid.appendChild(frag);
        }
      }
      galleryCache.set(galleryCacheKey(reqType, reqTag), {
        items: galleryItems.slice(),
        hasMore: galleryHasMore,
        nextOffset: galleryNextOffset,
        ts: Date.now()
      });
      updateGallerySentinel();
    } catch {
      // Keep current items visible; next scroll will retry cleanly
    } finally {
      galleryLoadingMore = false;
    }
  }

  function repositionGalleryCard(card, item) {
    if (!card || card.parentNode !== galleryGrid) return;
    const refNode = gallerySentinel && gallerySentinel.parentNode === galleryGrid ? gallerySentinel : null;
    if (item.favourite) {
      galleryGrid.insertBefore(card, galleryGrid.firstChild);
    } else {
      const favCards = Array.from(galleryGrid.querySelectorAll('.gallery-item')).filter((el) =>
        el !== card && el.querySelector('.gallery-fav-btn.is-fav')
      );
      const lastFav = favCards.length ? favCards[favCards.length - 1] : null;
      if (lastFav && lastFav.nextSibling) {
        galleryGrid.insertBefore(card, lastFav.nextSibling);
      } else if (lastFav) {
        galleryGrid.insertBefore(card, refNode);
      } else {
        galleryGrid.insertBefore(card, galleryGrid.firstChild);
      }
    }
    galleryItems.sort((a, b) =>
      (Number(Boolean(b.favourite)) - Number(Boolean(a.favourite))) || ((b.createdAt || 0) - (a.createdAt || 0))
    );
  }

  function createGalleryCard(item) {
    const isSticker =
      item.type === 'sticker' ||
      (Array.isArray(item.tags) && item.tags.some((t) => String(t).toLowerCase() === 'sticker'));

    const card = document.createElement('div');
    card.className = `gallery-item is-loading${isSticker ? ' is-sticker' : ''}`;
    card.title = Array.isArray(item.tags) && item.tags.length ? item.tags.map((t) => `#${t}`).join(' ') : '';

    // Always render crisp lightweight thumbnail in gallery grid; preview/chat/lightbox keep full original `item.url`
    const img = document.createElement('img');
    img.src = item.thumbUrl || item.url;
    img.alt = item.originalName || '';
    img.loading = 'lazy';
    img.decoding = 'async';
    img.fetchPriority = 'low';
    if (img.complete && img.naturalWidth > 0) {
      card.classList.remove('is-loading');
    } else {
      img.addEventListener('load', () => card.classList.remove('is-loading'), { once: true });
      img.addEventListener('error', () => {
        if (!img.dataset.fallback && item.url) {
          img.dataset.fallback = '1';
          img.src = item.url;
        } else {
          card.classList.remove('is-loading');
        }
      });
    }
    card.appendChild(img);

    if (item.type === 'video' || item.type === 'gif' || item.type === 'sticker') {
      const badge = document.createElement('span');
      badge.className = 'gallery-item-badge';
      if (item.type === 'video') badge.appendChild(svgIcon('i-play', 'ico ico-xxs'));
      const txt = document.createElement('span');
      txt.textContent = item.type === 'gif' ? 'GIF' : item.type === 'sticker' ? 'STICKER' : 'VID';
      badge.appendChild(txt);
      card.appendChild(badge);
    }

    const favBtn = document.createElement('button');
    favBtn.className = `gallery-fav-btn${item.favourite ? ' is-fav' : ''}`;
    favBtn.type = 'button';
    favBtn.title = item.favourite ? 'Remove from Favourites' : 'Add to Favourites';
    favBtn.setAttribute('aria-label', favBtn.title);
    favBtn.setAttribute('aria-pressed', item.favourite ? 'true' : 'false');
    favBtn.appendChild(svgIcon('i-star', 'ico ico-xs'));
    favBtn.addEventListener('pointerdown', (e) => e.stopPropagation());
    favBtn.addEventListener('click', async (e) => {
      e.stopPropagation();
      vibrate(10);
      try {
        const res = await fetch(`/api/media/${item.id}/favourite`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok || !data || !data.item) {
          showToast((data && data.error) || 'Could not update favourite');
          return;
        }
        item.favourite = Boolean(data.item.favourite);
        favBtn.classList.toggle('is-fav', item.favourite);
        favBtn.title = item.favourite ? 'Remove from Favourites' : 'Add to Favourites';
        favBtn.setAttribute('aria-label', favBtn.title);
        favBtn.setAttribute('aria-pressed', item.favourite ? 'true' : 'false');
        galleryCache.clear();
        repositionGalleryCard(card, item);
        showToast(item.favourite ? 'Added to Favourites' : 'Removed from Favourites');
      } catch {
        showToast('Could not update favourite');
      }
    });
    card.appendChild(favBtn);

    let pressTimer = null;
    let longPressed = false;
    let pressStartX = 0;
    let pressStartY = 0;
    card.addEventListener('pointerdown', (e) => {
      longPressed = false;
      pressStartX = e.clientX;
      pressStartY = e.clientY;
      pressTimer = setTimeout(() => {
        longPressed = true;
        vibrate(18);
        openPreview(item);
      }, 450);
    });
    card.addEventListener('pointermove', (e) => {
      if (!pressTimer) return;
      if (Math.abs(e.clientX - pressStartX) > 10 || Math.abs(e.clientY - pressStartY) > 10) {
        clearTimeout(pressTimer);
        pressTimer = null;
      }
    });
    card.addEventListener('pointerup', () => { clearTimeout(pressTimer); pressTimer = null; });
    card.addEventListener('pointercancel', () => { clearTimeout(pressTimer); pressTimer = null; });
    card.addEventListener('pointerleave', () => { clearTimeout(pressTimer); pressTimer = null; });
    card.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      clearTimeout(pressTimer);
      pressTimer = null;
      openPreview(item);
    });
    card.addEventListener('click', () => {
      if (longPressed) {
        longPressed = false;
        return;
      }
      sendGalleryItem(item, '');
    });

    return card;
  }

  function renderGallery(options = {}) {
    const { resetScroll = false } = options;
    if (gallerySentinelObserver && gallerySentinel) {
      gallerySentinelObserver.unobserve(gallerySentinel);
    }
    galleryGrid.innerHTML = '';
    gallerySeenKeys = new Set();
    if (!galleryItems.length) {
      galleryGrid.classList.add('hidden');
      galleryEmpty.classList.remove('hidden');
      if (galleryEmptyTitle && galleryEmptyDesc) {
        if (!galleryTags.length) {
          galleryEmptyTitle.textContent = 'No tags yet';
          galleryEmptyDesc.innerHTML = 'Create a tag in <strong>Upload Media</strong> to organize your media folders.';
        } else {
          galleryEmptyTitle.textContent = `No media in #${galleryTag}`;
          galleryEmptyDesc.innerHTML = 'Upload or add media to this tag folder to see it here.';
        }
      }
      return;
    }
    galleryGrid.classList.remove('hidden');
    galleryEmpty.classList.add('hidden');

    // Defensive deduplication + Favourites always first, then newest first.
    galleryItems = galleryItems.filter((item) => {
      const key = galleryItemKey(item);
      if (gallerySeenKeys.has(key)) return false;
      gallerySeenKeys.add(key);
      return true;
    }).sort((a, b) =>
      (Number(Boolean(b.favourite)) - Number(Boolean(a.favourite))) || ((b.createdAt || 0) - (a.createdAt || 0))
    );

    const frag = document.createDocumentFragment();
    galleryItems.forEach((item) => frag.appendChild(createGalleryCard(item)));
    galleryGrid.appendChild(frag);
    updateGallerySentinel();
    if (resetScroll) galleryGrid.scrollTop = 0;
  }

  function sendGalleryItem(item, caption) {
    if (galleryMode.type === 'react' && galleryMode.targetMessageId) {
      socket.emit('toggle-reaction', {
        messageId: galleryMode.targetMessageId,
        media: buildMediaPayload(item)
      });
      fetch(`/api/media/${item.id}/used`, { method: 'POST' }).catch(() => {});
      closeGallery();
      return;
    }
    socket.emit('send-message', {
      text: caption || '',
      media: buildMediaPayload(item),
      replyTo: replyTarget
    });
    vibrate(10);
    clearReplyTarget();
    closeGallery();
  }

  function uploadFiles(files, onDone, options) {
    const opts = typeof options === 'string' ? { type: options } : (options || {});
    const formData = new FormData();
    files.forEach((f) => formData.append('files', f));
    if (opts.type) formData.append('type', opts.type);
    if (opts.tag) formData.append('tag', opts.tag);
    if (Array.isArray(opts.tags) && opts.tags.length) {
      formData.append('tags', JSON.stringify(opts.tags));
    }

    const progressEl = opts.progressEl || null;
    const progressBarEl = opts.progressBarEl || null;
    if (progressEl) progressEl.classList.remove('hidden');
    if (progressBarEl) progressBarEl.style.width = '5%';
    if (!opts.progressEl && isMobileLayout() && !chatScreen.classList.contains('sidebar-open')) {
      showToast('Uploading media…');
    }

    const xhr = new XMLHttpRequest();
    xhr.open('POST', '/api/media/upload');
    xhr.upload.addEventListener('progress', (e) => {
      if (e.lengthComputable && progressBarEl) {
        progressBarEl.style.width = `${Math.round((e.loaded / e.total) * 100)}%`;
      }
    });
    xhr.addEventListener('load', () => {
      if (progressEl) progressEl.classList.add('hidden');
      if (progressBarEl) progressBarEl.style.width = '0%';
      try {
        const data = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300) {
          const added = Array.isArray(data.added) ? data.added : [];
          const dupCount = Number(data.duplicateCount) || 0;
          const typeLabels = { image: 'Image', gif: 'GIF', video: 'Video', sticker: 'Sticker' };
          const typeLabel = opts.type ? (typeLabels[opts.type] || opts.type) : '';
          const tagCount = Array.isArray(opts.tags) ? opts.tags.length : 0;
          let msg = '';
          if (added.length > 0) {
            msg = `Saved ${added.length} item${added.length > 1 ? 's' : ''}`;
            if (typeLabel) msg += ` as ${typeLabel}`;
            if (tagCount) msg += ` with ${tagCount} tag${tagCount > 1 ? 's' : ''}`;
            if (dupCount > 0) msg += ` (${dupCount} duplicate skipped)`;
          } else if (dupCount > 0) {
            msg = tagCount
              ? `${dupCount} already exists — tag${tagCount > 1 ? 's' : ''} merged`
              : `${dupCount} duplicate file${dupCount > 1 ? 's' : ''} skipped`;
          } else {
            msg = 'Nothing saved';
          }
          showToast(msg);
          fetchGallery();
          if (onDone) onDone(added);
        } else {
          showToast(data.error || 'Upload failed');
          if (opts.onError) opts.onError();
        }
      } catch {
        showToast('Upload failed');
        if (opts.onError) opts.onError();
      }
    });
    const handleUploadFail = () => {
      if (progressEl) progressEl.classList.add('hidden');
      if (progressBarEl) progressBarEl.style.width = '0%';
      showToast('Upload failed');
      if (opts.onError) opts.onError();
    };
    xhr.addEventListener('error', handleUploadFail);
    xhr.addEventListener('abort', handleUploadFail);
    xhr.send(formData);
  }

  // ==================== PREVIEW MODAL ====================
  function renderPreviewTags() {
    if (!previewTagsList) return;
    previewTagsList.innerHTML = '';
    const item = previewItem;
    const tags = item && Array.isArray(item.tags) ? item.tags : [];
    const baseTypes = ['image', 'gif', 'video', 'sticker'];

    if (!tags.length) {
      const empty = document.createElement('span');
      empty.className = 'preview-tags-empty';
      empty.textContent = 'No tags assigned';
      previewTagsList.appendChild(empty);
    } else {
      tags.forEach((tag) => {
        const chip = document.createElement('span');
        chip.className = 'preview-tag-chip';
        const label = document.createElement('span');
        label.textContent = `#${tag}`;
        chip.appendChild(label);
        if (!baseTypes.includes(String(tag).toLowerCase())) {
          const removeBtn = document.createElement('button');
          removeBtn.type = 'button';
          removeBtn.className = 'preview-tag-remove';
          removeBtn.title = `Remove #${tag}`;
          removeBtn.setAttribute('aria-label', `Remove tag ${tag}`);
          removeBtn.appendChild(svgIcon('i-x', 'ico ico-xxs'));
          removeBtn.addEventListener('click', () => updatePreviewTags({ remove: [tag] }));
          chip.appendChild(removeBtn);
        }
        previewTagsList.appendChild(chip);
      });
    }

    if (previewTagSelect) {
      const current = previewTagSelect.value;
      previewTagSelect.innerHTML = '';
      const placeholder = document.createElement('option');
      placeholder.value = '';
      placeholder.textContent = 'Add a tag…';
      previewTagSelect.appendChild(placeholder);
      knownTags
        .filter((tag) => !tags.some((t) => String(t).toLowerCase() === tag.toLowerCase()))
        .forEach((tag) => {
          const opt = document.createElement('option');
          opt.value = tag;
          opt.textContent = `#${tag}`;
          previewTagSelect.appendChild(opt);
        });
      if (current && Array.from(previewTagSelect.options).some((o) => o.value === current)) {
        previewTagSelect.value = current;
      }
    }
  }

  async function updatePreviewTags(payload) {
    if (!previewItem) return;
    try {
      const res = await fetch(`/api/media/${previewItem.id}/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not update tags');
        return;
      }
      previewItem = data.item;
      renderPreviewTags();
      fetchGallery();
      showToast('Tags updated');
      vibrate(8);
    } catch {
      showToast('Could not update tags');
    }
  }

  function isRealVideoItem(item) {
    if (!item) return false;
    const mime = String(item.mimetype || '').toLowerCase();
    if (mime.startsWith('video/')) return true;
    const name = String(item.originalName || item.filename || '').toLowerCase();
    return /\.(mp4|webm|mov|m4v|3gp|3g2|mkv|ogv|ogg|mpeg|mpg|avi)$/i.test(name);
  }

  function renderPreviewCategories() {
    if (!previewCategoryGroup || !previewItem) return;
    const currentType = previewItem.type || 'image';
    const isVideoFile = isRealVideoItem(previewItem);
    previewCategoryGroup.querySelectorAll('.preview-category-btn').forEach((btn) => {
      const cat = btn.dataset.category;
      const active = cat === currentType;
      const incompatible = (isVideoFile && cat !== 'video') || (!isVideoFile && cat === 'video');
      btn.classList.toggle('active', active);
      btn.disabled = incompatible;
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  async function updatePreviewCategory(nextCategory) {
    if (!previewItem || !nextCategory) return;
    if (previewItem.type === nextCategory) return;
    try {
      const res = await fetch(`/api/media/${previewItem.id}/category`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: nextCategory })
      });
      const data = await res.json();
      if (!res.ok) {
        showToast(data.error || 'Could not change category');
        return;
      }
      previewItem = data.item;
      previewMediaWrap.classList.toggle('is-sticker', previewItem.type === 'sticker');
      renderPreviewCategories();
      renderPreviewTags();
      fetchGallery();
      const labels = { image: 'Image', video: 'Video', gif: 'GIF', sticker: 'Sticker' };
      showToast(`Moved to ${labels[previewItem.type] || previewItem.type}`);
      vibrate(10);
    } catch {
      showToast('Could not change category');
    }
  }

  if (previewCategoryGroup) {
    previewCategoryGroup.addEventListener('click', (e) => {
      const btn = e.target.closest('.preview-category-btn');
      if (!btn || btn.disabled || !btn.dataset.category) return;
      updatePreviewCategory(btn.dataset.category);
    });
  }

  function openPreview(item) {
    previewItem = item;
    previewTitle.textContent = item.originalName || 'Preview';
    previewCaption.value = '';
    previewMediaWrap.innerHTML = '';

    btnPreviewDelete.classList.remove('armed');
    btnPreviewDelete.querySelector('.btn-label').textContent = 'Delete';

    previewMediaWrap.classList.toggle('is-sticker', item.type === 'sticker');
    if (item.type === 'video') {
      const v = createAutoplayVideo(item.url, {
        poster: item.thumbUrl || null,
        controls: true,
        preload: 'auto',
        wrap: previewMediaWrap,
        eager: true
      });
      previewMediaWrap.appendChild(v);
      safePlayVideo(v);
    } else {
      const img = document.createElement('img');
      img.src = item.url;
      img.alt = item.originalName || '';
      img.loading = 'eager';
      img.decoding = 'auto';
      img.fetchPriority = 'high';
      previewMediaWrap.appendChild(img);
    }

    btnPreviewFav.querySelector('.btn-label').textContent = item.favourite ? 'Favourited' : 'Favourite';
    renderPreviewCategories();
    renderPreviewTags();
    refreshKnownTags().then(() => {
      if (previewItem && previewItem.id === item.id) renderPreviewTags();
    });
    previewModal.classList.remove('hidden');
  }

  if (btnPreviewAddTag) {
    btnPreviewAddTag.addEventListener('click', () => {
      if (!previewItem || !previewTagSelect) return;
      const tag = previewTagSelect.value;
      if (!tag) {
        showToast('Choose a tag to add');
        return;
      }
      updatePreviewTags({ add: [tag] });
    });
  }

  function closePreview() {
    previewModal.classList.add('hidden');
    previewMediaWrap.querySelectorAll('video').forEach(releaseVideoElement);
    previewMediaWrap.classList.remove('is-buffering', 'has-media-error');
    previewMediaWrap.innerHTML = '';
    clearTimeout(deletePreviewArmedTimer);
    deletePreviewArmedTimer = null;
    btnPreviewDelete.classList.remove('armed');
    const lbl = btnPreviewDelete.querySelector('.btn-label');
    if (lbl) lbl.textContent = 'Delete';
    previewItem = null;
  }

  document.getElementById('btn-close-preview').addEventListener('click', closePreview);
  previewModal.addEventListener('click', (e) => {
    if (e.target === previewModal) closePreview();
  });

  btnPreviewFav.addEventListener('click', async () => {
    if (!previewItem) return;
    try {
      const res = await fetch(`/api/media/${previewItem.id}/favourite`, { method: 'POST' });
      const data = await res.json();
      if (!res.ok || !data || !data.item) {
        showToast((data && data.error) || 'Could not update favourite');
        return;
      }
      previewItem = data.item;
      btnPreviewFav.querySelector('.btn-label').textContent = previewItem.favourite ? 'Favourited' : 'Favourite';
      fetchGallery();
    } catch {
      showToast('Could not update favourite');
    }
  });

  btnPreviewDelete.addEventListener('click', async () => {
    if (!previewItem) return;
    if (!btnPreviewDelete.classList.contains('armed')) {
      btnPreviewDelete.classList.add('armed');
      btnPreviewDelete.querySelector('.btn-label').textContent = 'Confirm?';
      clearTimeout(deletePreviewArmedTimer);
      deletePreviewArmedTimer = setTimeout(() => {
        btnPreviewDelete.classList.remove('armed');
        btnPreviewDelete.querySelector('.btn-label').textContent = 'Delete';
      }, 3000);
      return;
    }
    try {
      const res = await fetch(`/api/media/${previewItem.id}`, { method: 'DELETE' });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        showToast((data && data.error) || 'Could not delete media');
        return;
      }
      closePreview();
      showToast('Deleted from library');
      fetchGallery();
    } catch {
      showToast('Could not delete media');
    }
  });

  document.getElementById('btn-preview-send').addEventListener('click', () => {
    if (!previewItem) return;
    const item = previewItem;
    const caption = previewCaption.value.trim();
    closePreview();
    sendGalleryItem(item, caption);
  });

  // ==================== SETTINGS SHEET ====================
  function openSettings() {
    closeEmoji();
    closeSideMore();
    updateHostControls();
    settingsBackdrop.classList.remove('hidden');
    settingsModal.classList.remove('hidden');
  }
  function closeSettings() {
    settingsBackdrop.classList.add('hidden');
    settingsModal.classList.add('hidden');
    clearTimeout(clearArmedTimer);
    clearArmedTimer = null;
    btnClearChat.classList.remove('armed');
    clearChatLabel.textContent = 'Clear Chat for Both';
  }
  document.getElementById('btn-open-settings').addEventListener('click', openSettings);
  document.getElementById('btn-close-settings').addEventListener('click', closeSettings);
  settingsBackdrop.addEventListener('click', closeSettings);

  settingPresence.addEventListener('change', () => {
    settings.showPresence = settingPresence.checked;
    saveLocalPrefs();
    socket.emit('update-presence-setting', { showPresence: settings.showPresence });
  });
  settingNotifications.addEventListener('change', () => {
    settings.notifications = settingNotifications.checked;
    saveLocalPrefs();
  });
  settingTheme.addEventListener('change', () => {
    settings.darkTheme = settingTheme.checked;
    saveLocalPrefs();
    applyTheme();
  });

  btnClearChat.addEventListener('click', () => {
    if (myRole !== 'host') {
      showToast('Only the host can clear the chat');
      return;
    }
    if (!btnClearChat.classList.contains('armed')) {
      btnClearChat.classList.add('armed');
      clearChatLabel.textContent = 'Tap again to clear chat';
      clearTimeout(clearArmedTimer);
      clearArmedTimer = setTimeout(() => {
        btnClearChat.classList.remove('armed');
        clearChatLabel.textContent = 'Clear Chat for Both';
      }, 3200);
      return;
    }
    clearTimeout(clearArmedTimer);
    clearArmedTimer = null;
    btnClearChat.classList.remove('armed');
    clearChatLabel.textContent = 'Clear Chat for Both';
    socket.emit('clear-chat', {}, (res) => {
      if (res && !res.ok) {
        showToast(res.error || 'Only the host can clear the chat');
        return;
      }
      closeSettings();
    });
  });

  document.getElementById('btn-leave-room').addEventListener('click', () => {
    socket.emit('leave-room');
    // The server keeps the room alive for 60 minutes, so reopening the webapp
    // restores this room and all its messages. After 60 minutes it is deleted.
    leftRoomLocally = true;
    resetToLobbyState();
    showToast('Left room — reopen within 60 minutes to rejoin');
  });

  // Escape key closes overlays on desktop (existing order kept; new overlays appended)
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (!lightboxModal.classList.contains('hidden')) closeLightbox();
    else if (!previewModal.classList.contains('hidden')) closePreview();
    else if (!msgMenu.classList.contains('hidden')) closeMsgMenu();
    else if (uploadPinModal && !uploadPinModal.classList.contains('hidden')) closeUploadPinModal();
    else if (!gallerySheet.classList.contains('hidden')) closeGallery();
    else if (uploadPage && !uploadPage.classList.contains('hidden')) closeUploadPage();
    else if (!settingsModal.classList.contains('hidden')) closeSettings();
    else if (!emojiPopover.classList.contains('hidden')) closeEmoji();
    else if (!sidebarMoreMenu.classList.contains('hidden')) closeSideMore();
    else if (chatScreen.classList.contains('sidebar-open')) closeSidebar();
    else if (editTarget) clearEditTarget();
  });
})();
