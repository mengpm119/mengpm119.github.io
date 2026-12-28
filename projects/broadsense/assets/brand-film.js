const film = document.querySelector('.brand-film video');
let visible = false;
let pausedByUser = false;
window.attachVideoControls?.(film, {
  clickToPlay: true,
  toggle(start) {
    pausedByUser = !start;
    syncPlayback();
  },
});
let playAttempt = 0;

async function syncPlayback() {
  const attempt = ++playAttempt;
  if (!visible || document.hidden || pausedByUser) {
    film.pause();
    return;
  }
  if (film.ended) film.currentTime = 0;
  try {
    await film.play();
  } catch (error) {
    if (attempt !== playAttempt || error.name !== 'NotAllowedError') return;
    film.muted = true;
    film.play().catch(() => {});
  }
}

new IntersectionObserver(([entry]) => {
  const height = Math.min(innerHeight, entry.boundingClientRect.height);
  const next = height > 0 && entry.intersectionRect.height >= height * 0.5;
  if (next === visible) return;
  visible = next;
  syncPlayback();
}, { threshold: [0, 0.25, 0.5] }).observe(film);

document.addEventListener('visibilitychange', syncPlayback);
film.addEventListener('ended', () => {
  if (visible && !document.hidden) {
    document.querySelector('#board-01').scrollIntoView({
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    });
  }
});
