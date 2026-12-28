(() => {
  'use strict';
  const manifest = window.PORTFOLIO_DATA;
  const root = document.getElementById('portfolio');
  if (!manifest || !Array.isArray(manifest.sections)) throw new Error('作品集清单未加载');
  const fragment = document.createDocumentFragment();
  const visibleVideos = new Set();
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const blockedVideos = new Set();
  const manualPlayback = new Set();
  const pausedByUser = new Set();
  const allVideos = [];
  const scrollAssets = window.PORTFOLIO_SCROLL_ASSETS || { boards: {}, videos: {} };
  const streaming = Boolean(document.querySelector('meta[name="desktop-images"]'));
  const boardImages = new Set();
  const percent = (value, dimension) => `${value / dimension * 100}%`;

  for (const [index, frame] of manifest.sections.entries()) {
    const section = document.createElement('section');
    section.className = 'artboard';
    section.id = frame.slug;
    section.dataset.figmaId = frame.figmaId;
    section.setAttribute('aria-label', frame.name);
    section.style.setProperty('--frame-width', frame.width);
    section.style.setProperty('--frame-height', frame.height);
    const tiles = scrollAssets.boards[frame.slug];
    for (const [tileIndex, tile] of (tiles || [null]).entries()) {
      const image = document.createElement('img');
      image.className = tile ? 'artboard-image artboard-image--tile' : 'artboard-image';
      image.alt = tileIndex === 0 ? frame.name : '';
      if (tile) {
        image.style.top = `${tile.top}%`;
        image.style.height = tile.preview && tileIndex < tiles.length - 1
          ? `calc(${tile.height}% + 1px)` : `${tile.height}%`;
        image.sizes = '(min-width:1536px) 1360px, (min-width:1280px) 1120px, (min-width:768px) 736px, (min-width:640px) 608px, calc(100vw - 16px)';
        if (tile.srcset) image.srcset = tile.srcset;
      }
      image.width = tile ? tile.width : frame.width;
      image.height = tile ? tile.heightPixels : frame.height;
      image.loading = index === 0 ? 'eager' : 'lazy';
      image.decoding = 'async';
      if (index === 0) image.fetchPriority = 'high';
      if (tile?.preview && window !== top) {
        image.dataset.screen = tile.src;
        image.dataset.phone = tile.phone;
        if (tile.progressive) image.dataset.progressive = '';
        image.loading = 'eager';
        if (tile.embedded) {
          image.dataset.embedded = 'true';
          image.dataset.loaded = tile.src;
        }
        image.src = tile.preview;
      } else {
        image.src = tile ? tile.src : frame.image;
        boardImages.add(image);
      }
      section.append(image);
    }

    for (const media of frame.videos || []) {
      const slot = document.createElement('figure');
      slot.className = 'media-slot';
      slot.dataset.mediaId = media.figmaId;
      slot.style.left = percent(media.x, frame.width);
      slot.style.top = percent(media.y, frame.height);
      slot.style.width = percent(media.width, frame.width);
      slot.style.height = percent(media.height, frame.height);
      const radii = media.radii || [0, 0, 0, 0];
      slot.style.borderRadius = `${radii.map(r => percent(r, media.width)).join(' ')} / ${radii.map(r => percent(r, media.height)).join(' ')}`;
      slot.style.opacity = media.opacity ?? 1;
      const poster = document.createElement('img');
      poster.className = 'media-poster';
      poster.src = media.poster;
      poster.alt = '';
      poster.loading = 'lazy';
      poster.decoding = 'async';
      if (streaming) poster.fetchPriority = 'low';
      const video = document.createElement('video');
      video.muted = true;
      video.defaultMuted = true;
      video.loop = true;
      video.playsInline = true;
      video.controls = false;
      video.preload = 'metadata';
      // The poster is already cropped to its Figma slot; keep it separate
      // from the raw video so CROP does not transform the poster twice.
      video.dataset.poster = media.poster;
      video.setAttribute('muted', '');
      video.setAttribute('playsinline', '');
      video.setAttribute('aria-label', media.name);
      video.dataset.src = scrollAssets.videos[media.figmaId] || media.source;
      if (media.chunks && !scrollAssets.videos[media.figmaId]) video.dataset.chunks = JSON.stringify(media.chunks);
      video.disablePictureInPicture = true;
      if (media.crop) {
        const { x, y, width, height } = media.crop;
        Object.assign(video.style, {
          inset: 'auto', width: `${100 / width}%`, height: `${100 / height}%`,
          left: `${-x / width * 100}%`, top: `${-y / height * 100}%`, objectFit: 'fill'
        });
      } else video.style.objectFit = media.scaleMode === 'FIT' ? 'contain' : 'cover';
      video.addEventListener('playing', () => {
        // Keep the native poster underneath until an actual decoded frame is presented.
        if (slot.dataset.ready === 'true' || video._framePending) return;
        video._framePending = true;
        const reveal = () => {
          video._framePending = false;
          if (video.readyState >= 2 && !video.paused) slot.dataset.ready = 'true';
        };
        if ('requestVideoFrameCallback' in video) video.requestVideoFrameCallback(reveal);
        else requestAnimationFrame(() => requestAnimationFrame(reveal));
      });
      video.addEventListener('error', () => {
        slot.dataset.ready = 'false';
        console.error('视频加载失败：', media.source, video.error);
      });
      video.addEventListener('loadeddata', () => {
        if (!visibleVideos.has(video) || document.hidden) video.pause();
      });
      slot.append(poster, video);
      const controls = attachVideoControls(video, {
        toggle(start) {
          if (start) {
            pausedByUser.delete(video);
            manualPlayback.add(video);
            updateVisibility();
          } else {
            pausedByUser.add(video);
            manualPlayback.delete(video);
            video.pause();
          }
        },
      });
      controls.play.classList.add('media-toggle');
      motion.addEventListener('change', () => {
        manualPlayback.delete(video);
        if (motion.matches) {
          video.pause();
          slot.dataset.ready = 'false';
        }
        scheduleVisibilityUpdate();
      });
      if (media.clip) {
        // Match the screen's parent clipping separately from the video's Figma crop.
        const clip = media.clip;
        const wrapper = document.createElement('div');
        wrapper.className = 'media-clip';
        Object.assign(wrapper.style, {
          position: 'absolute', overflow: 'hidden',
          left: percent(clip.x, frame.width), top: percent(clip.y, frame.height),
          width: percent(clip.width, frame.width), height: percent(clip.height, frame.height),
          borderRadius: `${percent(clip.radius, clip.width)} / ${percent(clip.radius, clip.height)}`
        });
        Object.assign(slot.style, {
          left: percent(media.x - clip.x, clip.width), top: percent(media.y - clip.y, clip.height),
          width: percent(media.width, clip.width), height: percent(media.height, clip.height)
        });
        wrapper.append(slot);
        section.append(wrapper);
      } else section.append(slot);
      allVideos.push(video);
    }
    for (const link of frame.links || []) {
      // Native links preserve open-in-new-tab, copying and keyboard navigation.
      const url = new URL(link.href, document.baseURI);
      if (!['https:', 'http:', 'mailto:'].includes(url.protocol)) continue;
      const anchor = document.createElement('a');
      anchor.className = 'artboard-link';
      anchor.href = url.href;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.setAttribute('aria-label', `${link.label}（新标签页打开）`);
      anchor.title = link.label;
      anchor.dataset.figmaId = link.figmaId;
      Object.assign(anchor.style, {
        left: percent(link.x, frame.width), top: percent(link.y, frame.height),
        width: percent(link.width, frame.width), height: percent(link.height, frame.height)
      });
      section.append(anchor);
    }
    fragment.append(section);
  }
  root.append(fragment);

  function prepare(video) {
    if (video._loading) return video._loading;
    video.preload = streaming ? 'metadata' : 'auto';
    video._loading = (async () => {
      if (video.dataset.chunks) {
        // Compatibility fallback if the optional progressive-media manifest is absent.
        const parts = await Promise.all(JSON.parse(video.dataset.chunks).map(async url => {
          const response = await fetch(url);
          if (!response.ok) throw new Error('Video load failed');
          return response.arrayBuffer();
        }));
        video.src = URL.createObjectURL(new Blob(parts, { type: 'video/mp4' }));
      } else video.src = video.dataset.src;
      video.load();
    })().catch(error => {
      video._loading = null;
      console.error(error);
      throw error;
    });
    return video._loading;
  }
  const shouldPlay = video => visibleVideos.has(video) && !document.hidden &&
    !pausedByUser.has(video) && (manualPlayback.has(video) || (!motion.matches && !blockedVideos.has(video)));
  async function play(video) {
    if (!shouldPlay(video) || video._playPending || !video.paused) return;
    video._playPending = true;
    try {
      // Use the click's user activation immediately when the stream is already assigned.
      if (!video.src) await prepare(video);
      if (!shouldPlay(video)) return;
      video.preload = 'auto';
      await video.play();
      if (!shouldPlay(video)) video.pause();
    } catch (error) {
      if (error.name === 'NotAllowedError') {
        manualPlayback.delete(video);
        blockedVideos.add(video);
      }
      if (error.name !== 'AbortError') console.warn('浏览器暂未允许视频播放：', error.name);
    } finally {
      video._playPending = false;
    }
  }
  // Don't open several multi-megabyte streams while the reader is flicking
  // past them. Resume normal preloading as soon as the movement settles.
  let previousY = scrollY, previousTime = performance.now(), settleTimer;
  let passing = false;
  function onScroll() {
    const now = performance.now();
    if (streaming && Math.abs(scrollY - previousY) > 1.1 * Math.min(50, Math.max(8, now - previousTime))) {
      passing = true;
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        passing = false;
        scheduleVisibilityUpdate();
      }, 120);
    }
    previousY = scrollY;
    previousTime = now;
    scheduleVisibilityUpdate();
  }
  function updateVisibility() {
    const margin = streaming ? Math.min(280, innerWidth * .3) : 1200;
    const measurements = allVideos.map(video => {
      const rect = video.parentElement.getBoundingClientRect();
      const width = Math.max(0, Math.min(rect.right, window.innerWidth) - Math.max(rect.left, 0));
      const height = Math.max(0, Math.min(rect.bottom, window.innerHeight) - Math.max(rect.top, 0));
      // A tall video is measured against the area the viewport can show.
      const availableArea = Math.min(rect.width, window.innerWidth) * Math.min(rect.height, window.innerHeight);
      const visibleRatio = availableArea > 0 ? width * height / availableArea : 0;
      return { video, visibleRatio, near: rect.bottom >= -margin && rect.top <= window.innerHeight + margin };
    });
    // The portfolio lives in a sandboxed iframe. Explicit viewport distances also
    // prewarm outside its clipped intersection root, where IO margins may be ignored.
    const nearbyImages = [...boardImages].filter(image => {
      const rect = image.getBoundingClientRect();
      return rect.bottom >= -1600 && rect.top <= window.innerHeight + 1600;
    });
    for (const image of nearbyImages) {
      boardImages.delete(image);
      image.loading = 'eager';
      image.decode().catch(() => {});
    }
    // Read all geometry first, then update only changed state. Hysteresis prevents
    // play/pause chatter while the viewer hovers around the half-visible boundary.
    for (const { video, visibleRatio, near } of measurements) {
      if (near && !passing && !document.hidden && !video._loading &&
          (!streaming || !motion.matches)) prepare(video).catch(() => {});
      const wasVisible = visibleVideos.has(video);
      const inView = manualPlayback.has(video) ? visibleRatio > 0 : visibleRatio >= (wasVisible ? 0.35 : 0.5);
      if (inView && !document.hidden && (!passing || wasVisible || manualPlayback.has(video))) {
        visibleVideos.add(video);
        if (video.paused) play(video);
      } else {
        visibleVideos.delete(video);
        manualPlayback.delete(video);
        if (wasVisible && (motion.matches || blockedVideos.has(video))) video.parentElement.dataset.ready = 'false';
        if (!video.paused) video.pause();
        if (streaming && !near && video.hasAttribute('src')) {
          video.preload = 'metadata';
          // A skipped recording that never displayed a frame shouldn't
          // monopolize a connection. Never discard an existing playhead.
          if (!video.dataset.chunks && !video.currentTime && video.readyState < 2 && !pausedByUser.has(video)) {
            video.removeAttribute('src');
            video.load();
            video._loading = null;
          }
        }
      }
    }
  }
  let pending = false;
  function scheduleVisibilityUpdate() {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; updateVisibility(); });
  }
  const observer = new IntersectionObserver(scheduleVisibilityUpdate, {
    rootMargin: '0px', threshold: Array.from({ length: 21 }, (_, i) => i / 20)
  });
  allVideos.forEach(video => observer.observe(video.parentElement));
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', scheduleVisibilityUpdate, { passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) allVideos.forEach(video => video.pause());
    else updateVisibility();
  });
  window.addEventListener('pagehide', () => allVideos.forEach(video => video.pause()));
  window.addEventListener('pageshow', scheduleVisibilityUpdate);
})();
