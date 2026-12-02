/* Bluebonnet — small behaviours for How it works + the footer */
(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)');

  // rAF-throttled scroll/resize check (plain scroll check: works everywhere, incl. in-app browsers)
  function onView(fn) {
    let ticking = false;
    const run = () => { ticking = false; fn(); };
    const handler = () => { if (!ticking) { ticking = true; requestAnimationFrame(run); } };
    window.addEventListener('scroll', handler, { passive: true });
    window.addEventListener('resize', handler);
    requestAnimationFrame(run);        // first check next frame (lets the caller hold the returned stop())
    return () => {
      window.removeEventListener('scroll', handler);
      window.removeEventListener('resize', handler);
    };
  }

  /* ---------- How it works: the three steps fade up (staggered) the first time they're seen ---------- */
  const steps = document.querySelector('[data-reveal]');
  if (steps && !reduce.matches) {
    steps.classList.add('is-pending');
    const stop = onView(() => {
      const r = steps.getBoundingClientRect();
      if (r.top < window.innerHeight * 0.85 && r.bottom > 0) {
        steps.classList.add('is-in');
        steps.classList.remove('is-pending');
        stop();
      }
    });
    steps.addEventListener('focusin', () => { steps.classList.add('is-in'); steps.classList.remove('is-pending'); }, { once: true });
  }

  /* ---------- Phones: the floating booking pill hides while the footer is on screen ---------- */
  const bar = document.querySelector('.action-bar');
  const footer = document.querySelector('.site-footer');
  if (bar && footer) {
    onView(() => {
      const r = footer.getBoundingClientRect();
      bar.classList.toggle('is-footer', r.top < window.innerHeight && r.bottom > 0);
    });
  }
})();
