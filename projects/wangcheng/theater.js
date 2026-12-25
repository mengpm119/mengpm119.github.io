(() => {
  const screen = document.querySelector(".cinema-screen");
  if (!screen) return;
  const video = screen.querySelector("video");
  let visible = false;
  let started = false;
  let enteringAtChapter = Boolean(location.hash && location.hash !== "#stage-film");

  attachVideoControls(video, {
    host: screen,
    clickToPlay: true,
    toggle(start) {
      started = true;
      if (start) video.play().catch(() => {});
      else video.pause();
    },
  });

  async function checkVisibility() {
    if (document.fullscreenElement === screen || video.webkitDisplayingFullscreen) return;
    if (!visible || document.hidden) {
      video.pause();
      return;
    }
    if (started || enteringAtChapter) return;
    started = true;
    try {
      await video.play();
    } catch (error) {
      if (error.name === "NotAllowedError" && visible && !document.hidden) {
        video.muted = true;
        await video.play().catch(() => {});
      }
    }
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting && entry.intersectionRect.height > 0;
    if (enteringAtChapter) {
      if (visible) return;
      enteringAtChapter = false;
    }
    checkVisibility();
  }).observe(screen);
  document.addEventListener("visibilitychange", checkVisibility);
  window.addEventListener("pagehide", () => video.pause());
})();
