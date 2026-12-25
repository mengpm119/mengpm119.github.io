(() => {
  const preference = matchMedia("(prefers-reduced-motion: reduce)");
  const states = new Map();
  let enlarged = null;

  // A narrow embed can show a detail after its film has scrolled out.
  const visibleDetails = new Set();
  const voiceCore = document.querySelector(".voice-core");
  const voiceStudy = voiceCore.closest(".voice-study");
  const wave = document.querySelector(".closing-wave");
  const pausedDetails = new Set();
  function syncVoiceCore() {
    if (pausedDetails.has(voiceCore) || !voiceStudy.classList.contains("is-playing")) {
      voiceCore.pause();
      return;
    }
    prepareLoop(voiceCore, syncVoiceCore);
    if (preparing(voiceCore)) return;
    if (voiceCore.paused) voiceCore.play().catch(() => {});
  }
  function animateDetail(detail, visible) {
    const running = visible && !document.hidden && !preference.matches && !enlarged;
    if (detail.classList.contains("is-playing") === running) return;
    detail.classList.toggle("is-playing", running);
    if (detail.matches(".closing-wave")) {
      if (running && !pausedDetails.has(detail)) detail.play().catch(() => {});
      else detail.pause();
    }
    if (detail === voiceStudy) syncVoiceCore();
  }
  function refreshDetails() {
    for (const detail of visibleDetails) animateDetail(detail, true);
  }
  const detailObserver = new IntersectionObserver((entries) => {
    for (const {target, isIntersecting} of entries) {
      if (isIntersecting) visibleDetails.add(target);
      else visibleDetails.delete(target);
      animateDetail(target, isIntersecting);
    }
  });
  document.querySelectorAll(".plate-detail, .atlas-plate, .closing-line, .closing-wave").forEach(el => detailObserver.observe(el));

  const dialog = document.createElement("dialog");
  dialog.className = "magnifier";
  dialog.setAttribute("aria-label", "放大驾驶舱画面");
  dialog.innerHTML =
    '<header><span>放大画面 · 滑动查看细节</span><button type="button">返回画板 ×</button></header><div class="pan"></div>';
  document.body.append(dialog);
  const pan = dialog.querySelector(".pan");
  function restore() {
    if (dialog.open || !enlarged) return;
    const { slot, figure, opener } = enlarged;
    slot.replaceWith(figure);
    enlarged = null;
    refreshDetails();
    opener.focus({ preventScroll: true });
    for (const state of states.values()) update(state);
  }
  function closeZoom() {
    dialog.close();
    restore();
  }
  dialog.querySelector("button").addEventListener("click", closeZoom);
  dialog.addEventListener("close", restore);
  window.addEventListener(
    "keydown",
    (event) => {
      if (event.key === "Escape" && dialog.open) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeZoom();
      }
    },
    true,
  );

  function expand(figure, opener) {
    if (dialog.open) return;
    const slot = document.createElement("div");
    slot.className = "film";
    figure.replaceWith(slot);
    pan.append(figure);
    enlarged = { slot, figure, opener };
    dialog.showModal();
    refreshDetails();
    pan.scrollLeft = (pan.scrollWidth - pan.clientWidth) / 2;
    pan.scrollTop = (pan.scrollHeight - pan.clientHeight) / 2;
    for (const state of states.values()) update(state);
  }

  function reflect(state) {
    state.detail?.classList.toggle("is-playing", !state.video.paused && !enlarged);
  }

  // A continuous media timeline keeps the decoder running across each film’s loop boundary.
  const loopSessions = new WeakMap();
  const nativeLoops = new WeakSet();
  const resumeTimes = new WeakMap();
  const loopPeriods = new WeakMap();
  // Cue boundaries are presented frames in the 30 fps voice-timeout recording.
  const listeningFilm = document.querySelector("#board-14 video");
  const dial = document.querySelector("#board-14 .timer-readout");
  const arc = document.querySelector("#board-14 .study-listen");
  const firstDigit = 54;
  const lastDigitEnd = 208;
  function localFilmTime(mediaTime) {
    return mediaTime % (loopPeriods.get(listeningFilm) || 233 / 30);
  }
  function paintDigits(mediaTime) {
    const frame = Math.floor(localFilmTime(mediaTime) * 30 + .001);
    const counting = frame >= firstDigit && frame < lastDigitEnd;
    const seconds = Math.max(1, 5 - Math.floor((frame - firstDigit) / 30));
    const label = counting ? seconds + " s" : "—";
    if (dial.textContent !== label) dial.textContent = label;
  }
  // Labels follow recorded frames. The sweep samples the playback clock on every display refresh.
  let sweepFrame = 0;
  function paintSweep() {
    const time = listeningFilm.currentTime;
    const elapsed = localFilmTime(time) - firstDigit / 30;
    arc.style.strokeDashoffset = elapsed < 0 ? 100 : Math.min(100, elapsed * 20);
    if (!listeningFilm.requestVideoFrameCallback) paintDigits(time);
  }
  function sweep() {
    paintSweep();
    sweepFrame = requestAnimationFrame(sweep);
  }
  function stopSweep() {
    cancelAnimationFrame(sweepFrame);
    sweepFrame = 0;
    paintSweep();
  }
  listeningFilm.addEventListener("playing", () => {
    if (!sweepFrame) sweep();
  });
  for (const event of ["pause", "waiting", "ended", "emptied"])
    listeningFilm.addEventListener(event, stopSweep);
  for (const event of ["seeked", "loadeddata"])
    listeningFilm.addEventListener(event, paintSweep);
  if (listeningFilm.requestVideoFrameCallback) {
    function presented(_, frame) {
      paintDigits(frame.mediaTime);
      listeningFilm.requestVideoFrameCallback(presented);
    }
    listeningFilm.requestVideoFrameCallback(presented);
  }
  listeningFilm.addEventListener("emptied", () => paintDigits(0));
  function preparing(video) {
    const session = loopSessions.get(video);
    return session && (!session.warm || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA);
  }
  function prepareLoop(video, ready = () => update(states.get(video))) {
    if (loopSessions.has(video) || nativeLoops.has(video)) return;
    if (video !== voiceCore && !video.hasAttribute("data-buffer-on-approach")) return;
    const Source = window.MediaSource || window.ManagedMediaSource;
    const type = 'video/mp4; codecs="avc1.64002a"';
    if (location.protocol === "file:" || !Source?.isTypeSupported(type)) return;
    const original = video.src;
    const media = new Source();
    const url = URL.createObjectURL(media);
    const lifetime = new AbortController();
    const { signal } = lifetime;
    let period = 0;
    function restoreNative(remember = false) {
      if (remember && period) resumeTimes.set(video, video.currentTime % period);
      video.preload = "none";
      lifetime.abort();
      loopSessions.delete(video);
      loopPeriods.delete(video);
      video.src = original;
      URL.revokeObjectURL(url);
    }
    function fallback() {
      if (signal.aborted) return;
      nativeLoops.add(video);
      restoreNative();
      ready();
    }
    const session = { release: restoreNative, fallback, primed: false, warm: false };
    // Do not race the decoder's first canplay event while its initial frames are still being queued.
    let warming = false;
    function warmDecoder() {
      if (signal.aborted || warming || !session.primed) return;
      if (session.warm) return ready();
      if (video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
      warming = true;
      requestAnimationFrame(() => requestAnimationFrame(() => {
        if (signal.aborted) return;
        warming = false;
        session.warm = true;
        ready();
      }));
    }
    loopSessions.set(video, session);
    media.addEventListener("sourceopen", async () => {
      try {
        const response = await fetch(original, {
          signal,
          priority: video === voiceCore || states.get(video)?.visible ? "auto" : "low",
        });
        if (!response.ok || signal.aborted) throw new Error("Film unavailable");
        const started = performance.now();
        const size = Number(response.headers.get("content-length"));
        const streamable = response.body?.getReader && !response.headers.has("content-encoding")
          && Number.isSafeInteger(size) && size > 512 * 1024 && size <= 48 * 1024 * 1024;
        const reader = streamable ? response.body.getReader() : null;
        const film = reader ? new Uint8Array(size) : new Uint8Array(await response.arrayBuffer());
        if (signal.aborted) return;
        const buffer = media.addSourceBuffer(type);
        media.duration = Infinity;
        buffer.mode = "sequence";
        let received = reader ? 0 : film.length;
        let appended = 0;
        let reading = false;

        // Append fragments during the first download. Reuse the same compressed bytes on each loop.
        async function readNext() {
          reading = true;
          try {
            while (received < film.length && received - appended < 256 * 1024) {
              const { value, done } = await reader.read();
              if (signal.aborted) return;
              if (done) throw new Error("Incomplete film");
              film.set(value, received);
              received += value.length;
            }
            buffer.appendBuffer(film.subarray(appended, received));
            appended = received;
          } catch {
            fallback();
          } finally {
            reading = false;
          }
        }

        function replenish() {
          if (signal.aborted || media.readyState !== "open" || buffer.updating || reading) return;
          try {
            const ranges = buffer.buffered;
            const end = ranges.length ? ranges.end(ranges.length - 1) : 0;
            if (!period && appended === film.length) {
              if (!end) throw new Error("Empty film");
              period = end;
              loopPeriods.set(video, period);
            }
            const resume = resumeTimes.get(video) || 0;
            // Keep headroom on slower links. Wait for a full pass when duration is unknown.
            const duration = Number(video.dataset.loopSeconds);
            const elapsed = (performance.now() - started) / 1000;
            const remaining = elapsed * (film.length - received) / Math.max(1, received);
            const ahead = end - resume;
            const fast = ahead >= 1.25 && end >= elapsed * 1.25;
            const buffered = ahead >= 3 && remaining * 1.35 + 1.5 < duration - resume;
            if (!session.primed && (period || fast || buffered)) {
              if (resume) video.currentTime = resume;
              resumeTimes.delete(video);
              session.primed = true;
              warmDecoder();
            }
            if (!period) {
              readNext();
            } else if (ranges.length && video.currentTime - ranges.start(0) > 16) {
              buffer.remove(0, video.currentTime - 3);
            } else if (end - video.currentTime < 3) {
              buffer.appendBuffer(film);
            }
          } catch {
            fallback();
          }
        }
        buffer.addEventListener("error", fallback, { signal });
        buffer.addEventListener("updateend", replenish, { signal });
        video.addEventListener("timeupdate", replenish, { signal });
        replenish();
      } catch {
        fallback();
      }
    }, { once: true, signal });
    video.addEventListener("canplay", warmDecoder, { signal });
    video.addEventListener("error", fallback, { signal });
    if (Source === window.ManagedMediaSource) video.disableRemotePlayback = true;
    video.src = url;
    video.preload = "auto";
  }

  function update(state) {
    const visible = enlarged ? state.host === enlarged.figure : state.visible;
    const enabled =
      visible &&
      !document.hidden &&
      (!preference.matches || state.requested) &&
      !state.blocked && !state.pausedByUser;
    if (!enabled) {
      state.video.pause();
    } else if (state.video.paused) {
      prepareLoop(state.video);
      if (preparing(state.video)) return;
      state.video.play().catch((error) => {
        if (error.name !== "AbortError") state.blocked = true;
        reflect(state);
      });
    }
    reflect(state);
  }

  const nearViewport = { root: document, rootMargin: "650px 0px" };
  const posterAhead = new IntersectionObserver((entries, observer) => {
    for (const { target: board, isIntersecting } of entries) {
      if (!isIntersecting) continue;
      for (const video of board.querySelectorAll("video[data-poster]")) {
        video.poster = video.dataset.poster;
      }
      board.dataset.postersReady = "";
      observer.unobserve(board);
    }
  }, nearViewport);
  for (const board of document.querySelectorAll(".board")) {
    if (board.querySelector("video[data-poster]")) posterAhead.observe(board);
  }

  // Keep compressed media and decoder buffers near the reading position.
  const retireTimers = new WeakMap();
  const bufferAhead = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      clearTimeout(retireTimers.get(target));
      if (isIntersecting) {
        if (!preference.matches && !navigator.connection?.saveData) {
          prepareLoop(target);
          target.preload = "auto";
        }
      } else if (loopSessions.has(target)) {
        retireTimers.set(target, setTimeout(() => {
          if (target.paused) loopSessions.get(target)?.release(true);
        }, 2500));
      }
    }
  }, nearViewport);
  for (const video of document.querySelectorAll("video[data-buffer-on-approach]")) bufferAhead.observe(video);

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        const state = states.get(entry.target.tagName === "VIDEO" ? entry.target : entry.target.querySelector("video"));
        // The globe is cropped off the left edge. The top strip of the cover contains no video.
        const cover = state.host.classList.contains("cover-motion");
        const visible = entry.isIntersecting && entry.intersectionRect.height > 0
          && (!cover || entry.intersectionRatio >= 0.08);
        if (!visible) {
          cancelAnimationFrame(state.reveal);
          state.reveal = 0;
          state.visible = false;
          update(state);
        } else if (!state.visible && !state.reveal) {
          // Give the newly visible poster a paint before advancing the clip, even on fast scrolls.
          const start = performance.now();
          const reveal = (now) => {
            if (now - start < 70) {
              state.reveal = requestAnimationFrame(reveal);
              return;
            }
            state.reveal = 0;
            state.visible = true;
            update(state);
          };
          state.reveal = requestAnimationFrame(reveal);
        }
      }
    },
    { threshold: [0, 0.08] },
  );

  // MediaSource appends consecutive copies. Expose just one pass in the controls.
  function loopTimeline(video) {
    return {
      period: () => loopPeriods.get(video),
      seek(fraction) {
        const period = loopPeriods.get(video) || Number(video.dataset.loopSeconds) || video.duration;
        if (!Number.isFinite(period)) return;
        const local = fraction * period;
        const target = Math.floor(video.currentTime / period) * period + local;
        if (loopSessions.has(video)) {
          for (let i = 0; i < video.buffered.length; i++) {
            if (target >= video.buffered.start(i) && target < video.buffered.end(i)) {
              video.currentTime = target;
              return;
            }
          }
          // A discarded or not-yet-downloaded segment can still be sought in the original.
          loopSessions.get(video).fallback();
        }
        video.currentTime = local;
      },
    };
  }

  const emitter = voiceCore.closest(".voice-emitter");
  emitter.removeAttribute("aria-hidden");
  for (const video of [voiceCore, wave]) {
    attachVideoControls(video, {
      host: video === voiceCore ? emitter : wave.parentElement,
      title: video === voiceCore ? "语音助手动效" : "片尾波纹",
      fullscreen: false,
      ...loopTimeline(video),
      toggle(start) {
        if (start) {
          pausedDetails.delete(video);
          video.play().catch(() => {});
        } else {
          pausedDetails.add(video);
          video.pause();
        }
      },
    });
  }

  for (const host of document.querySelectorAll(".film,.cover-motion,.globe-motion")) {
    const video = host.querySelector("video");
    const state = {
      detail: host.closest(".directory")?.querySelector(".building-study"),
      host,
      video,
      pausedByUser: false,
      visible: false,
      reveal: 0,
      blocked: false,
      requested: false,
    };
    const target = host.classList.contains("cover-motion") ? host : video;
    states.set(video, state);
    if (video) {
      video.controls = false;
      video.muted = true;
      for (const event of ["play", "pause", "playing"])
        video.addEventListener(event, () => reflect(state));
      const controls = attachVideoControls(video, {
        host,
        ...loopTimeline(video),
        fullscreen: false,
        expand: host.classList.contains("film") ? opener => expand(host, opener) : null,
        toggle(start) {
          state.requested = start;
          state.pausedByUser = !start;
          state.blocked = false;
          update(state);
        },
      });
      controls.play.classList.add("play");
    }
    observer.observe(target);
  }
  document.addEventListener("visibilitychange", () => {
    refreshDetails();
    states.forEach(update);
  });
  preference.addEventListener("change", () => {
    refreshDetails();
    for (const state of states.values()) {
      state.requested = false;
      if (preference.matches && state.video) {
        state.video.pause();
        resumeTimes.delete(state.video);
        loopSessions.get(state.video)?.release();
        state.video.load();
      }
      update(state);
    }
  });
})();
