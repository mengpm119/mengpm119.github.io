(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');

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
