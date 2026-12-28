(() => {
  'use strict';
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const streaming = Boolean(document.querySelector('meta[name="desktop-images"]'));
  const states = new Map();
  const allowed = state => state.visible && !state.pausedByUser && !document.hidden && (!reducedMotion.matches || state.manual);

  // Comparison clips share a loop boundary; the shorter clip holds its last frame.
  function pauseGroup(group) {
    cancelAnimationFrame(group.frame);
    group.frame = 0;
    group.items.forEach(state => {
      state.video.pause();
    });
  }
  function groupAllowed(group) {
    return group.items.every(state => allowed(state) && !state.failed);
  }
  function followGroup(group) {
    if (!groupAllowed(group)) { pauseGroup(group); return; }
    const leader = group.leader.video;
    if (leader.ended) { reconcileGroup(group); return; }
    for (const state of group.items) {
      const video = state.video;
      if (state !== group.leader && !video.ended && !video.seeking &&
          Math.abs(video.currentTime - leader.currentTime) > 0.12) {
        video.currentTime = Math.min(leader.currentTime, video.duration);
        reconcileGroup(group);
        return;
      }
    }
    group.frame = requestAnimationFrame(() => followGroup(group));
  }
  function reconcileGroup(group) {
    if (!groupAllowed(group)) { pauseGroup(group); return; }
    group.items.forEach(state => { state.video.preload = 'auto'; });
    group.items.forEach(load);
    if (group.items.some(state => state.video.readyState < 3 || state.video.seeking)) {
      pauseGroup(group);
      return;
    }
    group.leader = group.items.reduce((a, b) => a.video.duration >= b.video.duration ? a : b);
    if (group.leader.video.ended) {
      pauseGroup(group);
      group.cycle += 1;
      group.items.forEach(state => {
        state.slot.dataset.syncCycle = String(group.cycle);
        state.video.currentTime = 0;
      });
      queueMicrotask(() => reconcileGroup(group));
      return;
    }
    if (group.pending) return;
    const paused = group.items.filter(state => state.video.paused && !state.video.ended);
    if (!paused.length) {
      if (!group.frame) group.frame = requestAnimationFrame(() => followGroup(group));
      return;
    }
    group.pending = true;
    Promise.all(paused.map(async state => {
      try { await state.video.play(); }
      catch (error) {
        if (error.name !== 'AbortError' && groupAllowed(group)) {
          state.failed = true;
          state.slot.dataset.ready = 'false';
        }
      }
    })).finally(() => {
      group.pending = false;
      reconcileGroup(group);
    });
  }

  function load(state) {
    if (state.loaded) return;
    state.loaded = true;
    // A static HD export may have already attached the opening stream.
    if (state.video.hasAttribute('src')) return;
    state.video.src = state.video.dataset.src;
    state.video.load();
  }

  function reconcile(state) {
    if (state.group) { reconcileGroup(state.group); return; }
    const { video } = state;
    if (!allowed(state) || state.failed) {
      video.pause();
      return;
    }
    load(state);
    if (!video.paused || state.pending) return;
    state.pending = true;
    const result = video.play();
    Promise.resolve(result).then(() => {
      if (!allowed(state)) video.pause();
    }).catch(error => {
      // Pausing during an in-flight play request is an expected scroll event.
      if (error.name !== 'AbortError' && allowed(state)) {
        state.failed = true;
        state.slot.dataset.ready = 'false';
      }
    }).finally(() => {
      state.pending = false;
      if (allowed(state) && !state.failed && video.paused) {
        // Reconcile a visibility change that interrupted an earlier play request.
        requestAnimationFrame(() => reconcile(state));
      }
    });
  }

  for (const slot of document.querySelectorAll('.media-slot')) {
    const video = slot.querySelector('video');
    const state = { slot, video, pausedByUser: false, visible: false, loaded: false, manual: false, failed: false, pending: false };
    states.set(slot, state);
    video.muted = true;
    video.defaultMuted = true;
    video.loop = !slot.dataset.syncGroup;
    if (slot.dataset.syncGroup) video.autoplay = false;
    video.playsInline = true;
    video.controls = false;
    video.addEventListener('play', () => {
      if (!allowed(state) || state.failed || (state.group && !groupAllowed(state.group))) video.pause();
    });
    video.addEventListener('playing', () => {
      if (!allowed(state)) { video.pause(); return; }
      slot.dataset.ready = 'true';
    });
    video.addEventListener('error', () => {
      state.failed = true;
      slot.dataset.ready = 'false';
      if (state.group) reconcileGroup(state.group);
    });
    const items = () => state.group?.items || [state];
    state.controls = attachVideoControls(video, {
      members: () => items().map(item => item.video),
      toggle(start) {
        for (const item of items()) {
          item.pausedByUser = !start;
          item.manual = start;
          item.failed = false;
          if (start && item.video.error) item.video.load();
        }
        reconcile(state);
      },
    });
    // Both comparison toolbars reflect the pair even when the shorter clip ends first.
    for (const event of ['play', 'pause']) video.addEventListener(event, () => {
      for (const item of items()) item.controls.refresh();
    });
    reconcile(state);
  }

  const visibilityObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      const state = states.get(entry.target);
      state.visible = entry.isIntersecting && entry.intersectionRatio >= 0.5;
      entry.target.dataset.visible = String(state.visible);
      reconcile(state);
    }
  }, { threshold: [0, 0.5, 1] });

  const groups = new Map();
  states.forEach(state => {
    const key = state.slot.dataset.syncGroup;
    if (!key) return;
    if (!groups.has(key)) groups.set(key, { items: [], frame: 0, pending: false, cycle: 0 });
    state.group = groups.get(key);
    state.group.items.push(state);
    for (const event of ['canplay', 'seeked', 'waiting', 'ended']) {
      state.video.addEventListener(event, () => reconcileGroup(state.group));
    }
  });

  const loadingObserver = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      const state = states.get(entry.target);
      if ((!streaming || state.visible || state.video.hasAttribute('data-opening')) &&
          !reducedMotion.matches && !navigator.connection?.saveData) state.video.preload = 'auto';
      load(state);
      reconcile(state);
      loadingObserver.unobserve(entry.target);
    }
  }, { rootMargin: streaming ? '180px 0px' : '600px 0px', threshold: 0 });

  states.forEach(state => {
    visibilityObserver.observe(state.slot);
    loadingObserver.observe(state.slot);
  });
  document.addEventListener('visibilitychange', () => states.forEach(reconcile));
  reducedMotion.addEventListener('change', () => {
    states.forEach(state => { state.manual = false; reconcile(state); });
  });
  window.addEventListener('pagehide', () => {
    groups.forEach(pauseGroup);
    states.forEach(state => state.video.pause());
  });
  window.addEventListener('pageshow', () => states.forEach(reconcile));
})();
