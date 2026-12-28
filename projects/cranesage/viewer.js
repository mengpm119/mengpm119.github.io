(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const streaming = Boolean(document.querySelector('meta[name="desktop-images"]'));

  // Begin decoding the next board while it approaches. Leave distant screens
  // and reduced-motion previews on their artwork until expressly played.
  const nearby = new IntersectionObserver(entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting || reduced.matches || navigator.connection?.saveData) continue;
      const video = entry.target.querySelector('video');
      if (!video.hasAttribute('src')) {
        // On a long board, several large recordings can be just offscreen.
        // Leave their bodies to the visible player while the artwork loads.
        video.preload = streaming ? 'metadata' : 'auto';
        video.src = video.dataset.src;
      }
      nearby.unobserve(entry.target);
    }
  }, { root: document, rootMargin: streaming ? '180px 0px' : '540px 0px' });
  window.addEventListener('scroll', () => {
    for (const slot of document.querySelectorAll('.recording')) nearby.observe(slot);
  }, { once: true, passive: true });

  for (const slot of document.querySelectorAll('.recording')) {
    const video = slot.querySelector('video');
    let inView = false;
    let manual = false;
    let blocked = false;
    let attempt = 0;

    async function sync() {
      const id = ++attempt;
      if (!inView || document.hidden || blocked || (reduced.matches && !manual)) {
        video.pause();
        return;
      }
      if (!video.hasAttribute('src')) video.src = video.dataset.src;
      try {
        await video.play();
      } catch {
        if (id !== attempt) return;
        blocked = true;
      }
    }

    // The exported board supplies the poster until the first decoded frame.
    video.addEventListener('playing', () => slot.classList.add('ready'));
    attachVideoControls(video, {
      host: slot,
      toggle(start) {
        blocked = !start;
        manual = start;
        sync();
      },
    });
    document.addEventListener('visibilitychange', sync);
    reduced.addEventListener('change', () => {
      manual = false;
      sync();
    });

    // Separate enter/leave thresholds avoid repeatedly restarting near the boundary.
    new IntersectionObserver(([entry]) => {
      const next = entry.intersectionRatio >= (inView ? 0.35 : 0.5);
      if (next === inView) return;
      inView = next;
      sync();
    }, { threshold: [0.35, 0.5] }).observe(slot);
  }
})();
