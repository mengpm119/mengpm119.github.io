(() => {
  const icons = {
    play: 'M8 5v14l11-7z',
    pause: 'M6 5h4v14H6zm8 0h4v14h-4z',
    muted: 'M3 9v6h4l5 5v-6l-5-5zm9-5L9.8 6.2 12 8.4zm4 8c0 .3 0 .6-.1.9l-2-2V8.1A4.4 4.4 0 0 1 16 12zm-2-9v2.1A7 7 0 0 1 18 15l1.5 1.5A9 9 0 0 0 14 3zM3.3 2 22 20.7 20.7 22 2 3.3z',
    volume: 'M3 9v6h4l5 5V4L7 9zm11-1v8a4.5 4.5 0 0 0 0-8zm0-5v2.1a7.1 7.1 0 0 1 0 13.8V21a9.2 9.2 0 0 0 0-18z',
    expand: 'M5 5h6v2H7v4H5zm8 0h6v6h-2V7h-4zM5 13h2v4h4v2H5zm12 0h2v6h-6v-2h4z',
    shrink: 'M5 9h4V5h2v6H5zm8-4h2v4h4v2h-6zM5 13h6v6H9v-4H5zm8 0h6v2h-4v4h-2z',
    more: 'M12 2a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4m0 8a2 2 0 1 0 0 4 2 2 0 0 0 0-4',
  };
  const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[key] + '"/></svg>';
  const stamp = value => Math.floor(value / 60) + ':' + String(Math.floor(value % 60)).padStart(2, '0');
  let keyboard = false;
  let openBar;
  document.addEventListener('keydown', e => {
    if (e.key === 'Tab') keyboard = true;
    // In an offline file iframe the parent cannot inspect the fullscreen element.
    if (e.key === 'Escape' && document.fullscreenElement) {
      e.preventDefault();
      document.exitFullscreen().catch(() => {});
    }
  }, true);
  document.addEventListener('pointermove', e => {
    if (keyboard && e.pointerType === 'mouse') {
      keyboard = false;
      if (!openBar?.contains(e.target)) openBar?.classList.remove('is-open');
    }
  }, true);
  document.addEventListener('pointerdown', e => {
    keyboard = false;
    if (!openBar?.parentElement?.contains(e.target)) openBar?.classList.remove('is-open');
  }, true);

  // Case players keep ownership of lazy loading, synchronized playback and loop boundaries.
  window.attachVideoControls = (video, options = {}) => {
    const host = options.host || video.parentElement;
    const members = options.members || (() => [video]);
    const title = video.getAttribute('aria-label') || options.title || '视频';
    const bar = document.createElement('div');
    bar.className = 'video-controls';
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', title + '播放控制');
    bar.innerHTML = `
      <div class="vc-row">
        <button type="button" data-action="play"></button>
        <span class="vc-time" aria-hidden="true"></span>
        <button class="sound" type="button" data-action="mute"></button>
        <button type="button" data-action="fullscreen"></button>
        <label class="vc-speed">${icon('more')}
          <select aria-label="播放速度">
            ${[0.5, 0.75, 1, 1.25, 1.5, 2].map(n => '<option value="' + n + '">' + n + '×</option>').join('')}
          </select>
        </label>
      </div>
      <input type="range" min="0" max="1" step="any" value="0" class="vc-seek" aria-label="播放进度">`;
    const [play, mute, expand] = bar.querySelectorAll('button');
    const speed = bar.querySelector('select');
    const seek = bar.querySelector('input');
    const time = bar.querySelector('.vc-time');
    function setIcon(button, key, label) {
      if (button.dataset.icon === key) return;
      button.dataset.icon = key;
      button.innerHTML = icon(key);
      button.title = label;
      button.setAttribute('aria-label', label + '：' + title);
    }
    function refresh() {
      const paused = members().every(v => v.paused);
      setIcon(play, paused ? 'play' : 'pause', paused ? '播放' : '暂停');
      setIcon(mute, video.muted ? 'muted' : 'volume', video.muted ? '取消静音' : '静音');
      speed.value = video.playbackRate;
      speed.title = '播放速度 · ' + speed.value + '×';
      const full = document.fullscreenElement === host;
      setIcon(expand, full ? 'shrink' : 'expand', options.expand ? '放大' : full ? '退出全屏' : '全屏');
    }
    function timeline() {
      const period = options.period?.() || Number(video.dataset.loopSeconds);
      const duration = period || (Number.isFinite(video.duration) ? video.duration : 0);
      const current = period ? video.currentTime % period : video.currentTime;
      const label = stamp(current) + ' / ' + stamp(duration);
      time.textContent = label;
      seek.disabled = !duration;
      seek.value = duration ? current / duration : 0;
      seek.style.setProperty('--played', (100 * seek.value) + '%');
      seek.setAttribute('aria-valuetext', label);
    }
    function toggle() {
      const start = members().every(v => v.paused);
      if (options.toggle) options.toggle(start);
      else if (start) video.play().catch(refresh);
      else video.pause();
    }
    play.addEventListener('click', toggle);
    mute.addEventListener('click', () => {
      const muted = !video.muted;
      for (const v of members()) v.muted = muted;
    });
    speed.addEventListener('change', () => {
      for (const v of members()) v.defaultPlaybackRate = v.playbackRate = Number(speed.value);
    });
    seek.addEventListener('input', () => {
      const fraction = Number(seek.value);
      if (options.seek) options.seek(fraction);
      else for (const v of members()) {
        if (Number.isFinite(v.duration)) v.currentTime = Math.min(fraction * video.duration, v.duration);
      }
      timeline();
    });
    // On iPhones the native video player can go fullscreen even when the
    // surrounding iframe cannot request fullscreen for a custom element.
    const nativeFullscreen = !document.fullscreenEnabled && typeof video.webkitEnterFullscreen === 'function';
    expand.hidden = !options.expand && (options.fullscreen === false || (!document.fullscreenEnabled && !nativeFullscreen));
    expand.addEventListener('click', () => {
      if (options.expand) options.expand(expand);
      else if (nativeFullscreen) {
        if (video.readyState >= HTMLMediaElement.HAVE_METADATA) video.webkitEnterFullscreen();
      }
      else if (document.fullscreenElement) document.exitFullscreen().catch(refresh);
      else host.requestFullscreen().catch(refresh);
    });
    document.addEventListener('fullscreenchange', refresh);
    for (const event of ['play', 'pause', 'ended', 'volumechange', 'ratechange', 'error']) video.addEventListener(event, refresh);
    for (const event of ['timeupdate', 'durationchange', 'loadedmetadata', 'emptied']) video.addEventListener(event, timeline);

    let timer;
    function show(touch = false) {
      if (openBar !== bar) openBar?.classList.remove('is-open');
      openBar = bar;
      bar.classList.add('is-open');
      clearTimeout(timer);
      if (touch) timer = setTimeout(hide, 3000);
    }
    function hide() {
      clearTimeout(timer);
      bar.classList.remove('is-open');
    }
    bar.addEventListener('pointerenter', e => { if (e.pointerType !== 'touch') show(); });
    bar.addEventListener('pointerleave', e => { if (e.pointerType !== 'touch') hide(); });
    bar.addEventListener('focusin', () => { if (keyboard) show(); });
    bar.addEventListener('focusout', e => {
      if (keyboard && !bar.contains(e.relatedTarget) && !bar.matches(':hover')) hide();
    });
    bar.addEventListener('keydown', () => show());
    bar.addEventListener('pointerup', e => { if (e.pointerType === 'touch') show(true); });
    host.addEventListener('click', e => {
      if (bar.contains(e.target)) return;
      if (e.pointerType === 'touch') {
        if (bar.classList.contains('is-open')) hide();
        else show(true);
      }
      else if (options.clickToPlay && e.target === video) toggle();
    });
    host.classList.add('vc-host');
    video.controls = false;
    host.append(bar);
    refresh();
    timeline();
    return { bar, play, expand, refresh };
  };

  const film = document.querySelector('video[data-player="film"]');
  if (film) {
    attachVideoControls(film, { clickToPlay: true });
    // Autoplay with sound is not available in every mobile webview.
    film.play().catch(error => {
      if (error.name !== 'NotAllowedError' || document.hidden) return;
      film.muted = true;
      film.play().catch(() => {});
    });
  }

  // HeyGuys brings the masked layer out of a template only near board 15.
  // Anchor the bar outside the mask so its edges and icons are never clipped.
  const effects = document.getElementById('artboard-015');
  if (effects) {
    const observer = new MutationObserver(connect);
    function connect() {
      const video = effects.querySelector('video[data-player="effect"]');
      if (!video) return;
      observer.disconnect();
      const layer = video.parentElement;
      const host = document.createElement('div');
      host.style.position = 'absolute';
      for (const key of ['left', 'top', 'width', 'height']) host.style[key] = layer.style[key];
      effects.append(host);
      attachVideoControls(video, { host, fullscreen: false });
    }
    observer.observe(effects, { childList: true });
    connect();
  }
})();
