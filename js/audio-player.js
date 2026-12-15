/**
 * 文章音频全局播放器 + PJAX 无刷新切换
 *
 * 需求（2026-12-14）：
 * 1. 切换其他文章时，正在播放的文章音频不断；
 * 2. 在其他文章点音频，替换当前音频播放；
 * 3. 点文章音频时，关闭（暂停）左下角正在播放的音乐（APlayer）。
 *
 * 做法：文章里的 <audio> 一播放就把播放转移到页面底部的全局播放器，
 * 全局播放器和左下角音乐播放器都在 PJAX 替换区域之外，
 * 站内链接改为 fetch 换内容、不整页刷新，所以音频不会断。
 */
(function () {
  'use strict';

  var SESSION_KEY = 'blog-article-audio';

  /* ---------- 样式 ---------- */
  var style = document.createElement('style');
  style.textContent = [
    '#global-audio-player{position:fixed;right:18px;bottom:18px;z-index:1000;',
    'width:min(520px,calc(100vw - 24px));display:flex;align-items:center;gap:10px;',
    'padding:10px 14px;border-radius:16px;background:var(--theme-bg-high,#fff);',
    'color:var(--theme-text-primary,#3e3e5f);box-shadow:0 8px 30px rgba(0,0,0,.20);',
    'font-size:14px;line-height:1.4;transform:translateY(160%);opacity:0;',
    'transition:transform .3s ease,opacity .3s ease;pointer-events:none}',
    '#global-audio-player.show{transform:translateY(0);opacity:1;pointer-events:auto}',
    '#global-audio-player button{flex:none;width:38px;height:38px;border:none;cursor:pointer;',
    'border-radius:50%;background:var(--theme-text-active,#f857a6);color:#fff;font-size:15px;',
    'display:flex;align-items:center;justify-content:center;padding:0}',
    '#global-audio-player .gap-close{background:transparent;color:var(--theme-text-low,#aeacb1);',
    'width:28px;height:28px;font-size:16px}',
    '#global-audio-player .gap-main{flex:1;min-width:0}',
    '#global-audio-player .gap-title{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;',
    'font-weight:600;margin-bottom:4px}',
    '#global-audio-player .gap-row{display:flex;align-items:center;gap:8px}',
    '#global-audio-player input[type=range]{flex:1;min-width:0;accent-color:var(--theme-text-active,#f857a6);cursor:pointer}',
    '#global-audio-player .gap-time{flex:none;font-size:12px;color:var(--theme-text-low,#aeacb1);',
    'font-variant-numeric:tabular-nums}',
    'body.gap-visible .back-to-top-fixed{bottom:104px}',
    '@media screen and (max-width:767px){#global-audio-player{right:12px;left:12px;width:auto;bottom:84px}',
    'body.gap-visible .back-to-top-fixed{bottom:170px}}',
    'html.pjax-loading .body-container{opacity:.45;transition:opacity .2s ease}'
  ].join('');
  document.head.appendChild(style);

  /* ---------- 全局播放器 DOM ---------- */
  var bar = document.createElement('div');
  bar.id = 'global-audio-player';
  bar.innerHTML =
    '<button type="button" class="gap-toggle" aria-label="播放/暂停">▶</button>' +
    '<div class="gap-main">' +
      '<div class="gap-title"></div>' +
      '<div class="gap-row">' +
        '<input type="range" class="gap-progress" min="0" max="1000" value="0" aria-label="播放进度">' +
        '<span class="gap-time">0:00 / 0:00</span>' +
      '</div>' +
    '</div>' +
    '<button type="button" class="gap-close" aria-label="关闭">✕</button>';

  var audio = document.createElement('audio');
  audio.id = 'global-audio-el';
  audio.preload = 'metadata';

  document.body.appendChild(bar);
  document.body.appendChild(audio);

  var toggleBtn = bar.querySelector('.gap-toggle');
  var closeBtn = bar.querySelector('.gap-close');
  var titleEl = bar.querySelector('.gap-title');
  var progressEl = bar.querySelector('.gap-progress');
  var timeEl = bar.querySelector('.gap-time');

  var currentSrc = '';
  var currentTitle = '';
  var seeking = false;
  var lastSave = 0;

  function fmt(sec) {
    if (!isFinite(sec) || sec < 0) sec = 0;
    sec = Math.floor(sec);
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function showBar() {
    bar.classList.add('show');
    document.body.classList.add('gap-visible');
  }

  function hideBar() {
    bar.classList.remove('show');
    document.body.classList.remove('gap-visible');
  }

  function saveSession() {
    try {
      if (!currentSrc) return;
      sessionStorage.setItem(SESSION_KEY, JSON.stringify({
        src: currentSrc,
        title: currentTitle,
        time: audio.currentTime || 0,
        playing: !audio.paused
      }));
    } catch (e) { /* 忽略 */ }
  }

  function clearSession() {
    try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* 忽略 */ }
  }

  /* ---------- 左下角音乐（APlayer）互斥 ---------- */
  function musicPlayer() {
    try {
      if (typeof ap !== 'undefined' && ap && typeof ap.pause === 'function') return ap;
    } catch (e) { /* 忽略 */ }
    return null;
  }

  function pauseMusic() {
    var ap = musicPlayer();
    if (!ap) return;
    try { ap.pause(); } catch (e) { /* 忽略 */ }
    try { if (typeof ap.setMode === 'function') ap.setMode('mini'); } catch (e) { /* 忽略 */ }
  }

  var apInstance = musicPlayer();
  if (apInstance && typeof apInstance.on === 'function') {
    // 反过来：点左下角音乐时，暂停文章音频，两边不同时响
    apInstance.on('play', function () {
      if (!audio.paused) audio.pause();
    });
  }

  /* ---------- 播放文章音频（替换当前） ---------- */
  function playArticleAudio(src, title) {
    pauseMusic();
    if (src !== currentSrc) {
      currentSrc = src;
      audio.src = src;
      audio.load();
    }
    currentTitle = title || currentTitle || '音频版';
    titleEl.textContent = '🎧 ' + currentTitle;
    showBar();
    var p = audio.play();
    if (p && typeof p.catch === 'function') p.catch(function () { /* 等用户再点 */ });
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({ title: currentTitle });
        navigator.mediaSession.setActionHandler('play', function () { audio.play(); });
        navigator.mediaSession.setActionHandler('pause', function () { audio.pause(); });
      } catch (e) { /* 忽略 */ }
    }
    saveSession();
  }

  // 文章里的 <audio> 一播放，就转移到全局播放器，内嵌的那个立刻停下
  document.addEventListener('play', function (e) {
    var t = e.target;
    if (!t) return;
    // 介绍视频播放时，关掉左下角音乐和全局文章音频，不同时响
    if (t.tagName === 'VIDEO') {
      pauseMusic();
      if (!audio.paused) audio.pause();
      return;
    }
    if (t.tagName !== 'AUDIO' || t.id === 'global-audio-el') return;
    var src = t.currentSrc || t.src;
    if (!src) return;
    t.pause();
    var heading = document.querySelector('.header-container .title-wrap');
    var title = heading ? heading.textContent.trim() : document.title.split(' | ')[0];
    playArticleAudio(new URL(src, location.href).href, title);
  }, true);

  /* ---------- 全局播放器控件 ---------- */
  toggleBtn.addEventListener('click', function () {
    if (audio.paused) {
      pauseMusic();
      audio.play();
    } else {
      audio.pause();
    }
  });

  closeBtn.addEventListener('click', function () {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    currentSrc = '';
    currentTitle = '';
    progressEl.value = 0;
    timeEl.textContent = '0:00 / 0:00';
    hideBar();
    clearSession();
  });

  progressEl.addEventListener('input', function () {
    seeking = true;
    if (isFinite(audio.duration) && audio.duration > 0) {
      timeEl.textContent = fmt(progressEl.value / 1000 * audio.duration) + ' / ' + fmt(audio.duration);
    }
  });
  progressEl.addEventListener('change', function () {
    if (isFinite(audio.duration) && audio.duration > 0) {
      audio.currentTime = progressEl.value / 1000 * audio.duration;
    }
    seeking = false;
    saveSession();
  });

  audio.addEventListener('play', function () {
    toggleBtn.textContent = '⏸';
    saveSession();
  });
  audio.addEventListener('pause', function () {
    toggleBtn.textContent = '▶';
    saveSession();
  });
  audio.addEventListener('ended', function () {
    toggleBtn.textContent = '▶';
    saveSession();
  });
  audio.addEventListener('loadedmetadata', function () {
    timeEl.textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration);
  });
  audio.addEventListener('timeupdate', function () {
    if (!seeking && isFinite(audio.duration) && audio.duration > 0) {
      progressEl.value = Math.round(audio.currentTime / audio.duration * 1000);
    }
    timeEl.textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration);
    var now = Date.now();
    if (now - lastSave > 2000) {
      lastSave = now;
      saveSession();
    }
  });
  window.addEventListener('pagehide', saveSession);

  /* ---------- 整页刷新后恢复（暂停状态，点播放继续） ---------- */
  (function restore() {
    var saved = null;
    try { saved = JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null'); } catch (e) { /* 忽略 */ }
    if (!saved || !saved.src) return;
    currentSrc = saved.src;
    currentTitle = saved.title || '音频版';
    titleEl.textContent = '🎧 ' + currentTitle;
    audio.src = saved.src;
    audio.addEventListener('loadedmetadata', function once() {
      audio.removeEventListener('loadedmetadata', once);
      if (saved.time && saved.time > 1 && saved.time < audio.duration - 2) {
        audio.currentTime = saved.time;
      }
      timeEl.textContent = fmt(audio.currentTime) + ' / ' + fmt(audio.duration);
    });
    showBar();
  })();

  /* ---------- PJAX：站内切换不整页刷新，音频不断 ---------- */
  var abortCtrl = null;

  function isPjaxLink(link, event) {
    if (event.defaultPrevented) return false;
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
    if (!link || !link.getAttribute('href')) return false;
    if (link.target && link.target !== '_self') return false;
    if (link.hasAttribute('download')) return false;
    var url;
    try { url = new URL(link.href, location.href); } catch (e) { return false; }
    if (url.origin !== location.origin) return false;
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return false;
    // 同页锚点（目录跳转等）走浏览器默认
    if (url.pathname === location.pathname && url.search === location.search && url.hash) return false;
    // 文件类链接不拦截
    if (/\.(xml|mp3|m4a|ogg|wav|png|jpe?g|gif|svg|ico|css|js|json|txt|pdf|zip)$/i.test(url.pathname)) return false;
    if (/^\/(audio|music|dist|js|css)\//.test(url.pathname)) return false;
    return true;
  }

  function bindNav() {
    var navBtn = document.querySelector('.navbar-btn');
    var navList = document.querySelector('.navbar-list');
    var html = document.querySelector('html');
    if (navBtn && !navBtn.dataset.gapBound) {
      navBtn.dataset.gapBound = '1';
      navBtn.addEventListener('click', function () {
        html.classList.toggle('show-mobile-nav');
        navBtn.classList.toggle('active');
      });
    }
    if (navList && !navList.dataset.gapBound) {
      navList.dataset.gapBound = '1';
      navList.addEventListener('click', function (e) {
        if (e.target.nodeName === 'A' && html.classList.contains('show-mobile-nav') && navBtn) {
          navBtn.click();
        }
      });
    }
  }

  function loadPage(url, push) {
    if (abortCtrl) abortCtrl.abort();
    abortCtrl = ('AbortController' in window) ? new AbortController() : null;
    document.documentElement.classList.add('pjax-loading');

    fetch(url, {
      credentials: 'same-origin',
      signal: abortCtrl ? abortCtrl.signal : undefined
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.text();
    }).then(function (htmlText) {
      var doc = new DOMParser().parseFromString(htmlText, 'text/html');
      var newHeader = doc.querySelector('.header-container');
      var newBody = doc.querySelector('.body-container');
      var oldHeader = document.querySelector('.header-container');
      var oldBody = document.querySelector('.body-container');
      if (!newHeader || !newBody || !oldHeader || !oldBody) {
        throw new Error('页面结构对不上');
      }

      oldHeader.replaceWith(document.importNode(newHeader, true));
      oldBody.replaceWith(document.importNode(newBody, true));

      // 分页导航：有则换、缺则补、多则删，插在 footer 前
      var newPageNav = doc.querySelector('.page-container');
      var oldPageNav = document.querySelector('.page-container');
      if (newPageNav && oldPageNav) {
        oldPageNav.replaceWith(document.importNode(newPageNav, true));
      } else if (newPageNav && !oldPageNav) {
        var footer = document.querySelector('#footer');
        footer.parentNode.insertBefore(document.importNode(newPageNav, true), footer);
      } else if (!newPageNav && oldPageNav) {
        oldPageNav.remove();
      }

      if (doc.title) document.title = doc.title;
      if (push) history.pushState({ pjax: true }, '', url);

      document.documentElement.classList.remove('show-mobile-nav');
      bindNav();
      if (typeof handleLazyBG === 'function') handleLazyBG();

      var hash = new URL(url, location.href).hash;
      var anchor = hash ? document.getElementById(decodeURIComponent(hash.slice(1))) : null;
      if (anchor) {
        anchor.scrollIntoView();
      } else {
        window.scrollTo(0, 0);
      }
    }).catch(function (err) {
      if (err && err.name === 'AbortError') return;
      // PJAX 失败就整页跳转，音频靠 sessionStorage 恢复到暂停位置
      location.href = url;
    }).finally(function () {
      document.documentElement.classList.remove('pjax-loading');
    });
  }

  document.addEventListener('click', function (e) {
    var link = e.target.closest ? e.target.closest('a') : null;
    if (!isPjaxLink(link, e)) return;
    e.preventDefault();
    loadPage(link.href, true);
  });

  window.addEventListener('popstate', function () {
    loadPage(location.href, false);
  });

  // 标记初始页面，后退回来时走 PJAX
  try { history.replaceState({ pjax: true }, '', location.href); } catch (e) { /* 忽略 */ }
})();
