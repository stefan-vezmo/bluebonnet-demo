/* Bluebonnet — How it works (timeline), Reviews (drifting rows), Closing scene, Footer.
   The CSS default is always the FINAL state (everything visible): JavaScript only adds motion, and
   with prefers-reduced-motion nothing moves. */
(() => {
  const reduceMQ = window.matchMedia('(prefers-reduced-motion: reduce)');
  const phoneMQ = window.matchMedia('(max-width: 767px)');
  const hasGsap = !!(window.gsap && window.ScrollTrigger);
  if (hasGsap) gsap.registerPlugin(ScrollTrigger);

  // rAF-throttled scroll/resize check (plain scroll check: works everywhere, incl. in-app browsers)
  function onView(fn) {
    let ticking = false;
    const run = () => { ticking = false; fn(); };
    const handler = () => { if (!ticking) { ticking = true; requestAnimationFrame(run); } };
    window.addEventListener('scroll', handler, { passive: true });
    window.addEventListener('resize', handler);
    requestAnimationFrame(run);
    return () => {
      window.removeEventListener('scroll', handler);
      window.removeEventListener('resize', handler);
    };
  }
  const inView = (el, margin = 0) => {
    const r = el.getBoundingClientRect();
    return r.top < window.innerHeight - margin && r.bottom > margin;
  };

  /* =========================================================
     HOW IT WORKS
     Desktop (≥768px wide, ≥700px tall): pinned for ~2 screens, scrubbed. The line fills
     orange → ice and each step activates as the line reaches its dot: number brightens, the mini
     card floats in, then its little UI moment plays (row selected + badge / chip picked / receipt).
     Phones and short screens: no pin; the line fills with scroll and each step plays once.
     ========================================================= */
  const how = document.getElementById('how-it-works');
  if (how && hasGsap) {
    const pin = how.querySelector('[data-how-pin]');
    const track = how.querySelector('[data-how-steps]');
    const cover = how.querySelector('[data-how-cover]');   // shrinks to reveal the gradient line (transform only)
    const steps = [...how.querySelectorAll('[data-how-step]')];
    const NUM_OP = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--num-opacity')) || 0.7;
    const q = (step, sel) => step.querySelector(sel);

    // the small "product moment" inside each card
    function addMoment(tl, step, i, at) {
      if (i === 0) {
        tl.fromTo(q(step, '[data-how-hl]'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, at)
          .fromTo(q(step, '[data-how-tick]'), { scale: 0 }, { scale: 1, duration: 0.3, ease: 'back.out(2)' }, at + 0.1)
          .fromTo(q(step, '[data-how-pop]'), { autoAlpha: 0, scale: 0.6, y: 6 }, { autoAlpha: 1, scale: 1, y: 0, duration: 0.45, ease: 'back.out(2.2)' }, at + 0.45);
      } else if (i === 1) {
        // selected look = an overlay faded in; tick = a corner badge that scales in (opacity/transform only)
        tl.fromTo(q(step, '[data-how-chip]'), { opacity: 0 }, { opacity: 1, duration: 0.3 }, at)
          .fromTo(q(step, '[data-how-tick]'), { scale: 0 }, { scale: 1, duration: 0.3, ease: 'back.out(2)' }, at + 0.15);
      } else {
        tl.fromTo(step.querySelectorAll('[data-how-line]'), { autoAlpha: 0, x: -8 }, { autoAlpha: 1, x: 0, duration: 0.35, stagger: 0.25 }, at)
          .fromTo(q(step, '[data-how-tick]'), { scale: 0 }, { scale: 1, duration: 0.3, ease: 'back.out(2)' }, at + 0.4);
      }
    }
    function addStep(tl, step, i, at) {
      // short and small: under 400ms, 12–14px of movement
      tl.fromTo(q(step, '[data-how-card]'), { autoAlpha: 0, y: 14, scale: 0.98 }, { autoAlpha: 1, y: 0, scale: 1, duration: 0.35, ease: 'power2.out' }, at)
        .fromTo(q(step, '[data-how-num]'), { opacity: 0.16 }, { opacity: NUM_OP, duration: 0.3 }, at)
        .fromTo(q(step, '[data-how-dot]'), { scale: 0.55, opacity: 0.35 }, { scale: 1, opacity: 1, duration: 0.3 }, at)
        .fromTo(step.querySelectorAll('[data-how-text]'), { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.3, stagger: 0.06 }, at + 0.05);
      addMoment(tl, step, i, at + 0.4);
    }

    const mm = gsap.matchMedia();
    mm.add({
      wide: '(min-width: 768px)',
      tall: '(min-height: 700px)',
      reduce: '(prefers-reduced-motion: reduce)'
    }, (ctx) => {
      const { wide, tall, reduce } = ctx.conditions;
      if (reduce) return; // CSS shows the finished timeline

      if (wide && tall) {
        // one scrubbed timeline (0 → ~8.8): step 01 is already active when the section pins
        // (its card, number and text are in their final CSS state; only its little moment plays
        // right away), the line runs 0 → 7 and steps 02 / 03 activate at its dots (3.5 / 7)
        const tl = gsap.timeline({ defaults: { ease: 'none' } });
        // the gradient line stays put (orange at 01, ice at 03); a cover strip shrinks off it
        tl.fromTo(cover, { scaleX: 1 }, { scaleX: 0, duration: 7, ease: 'none' }, 0);
        addMoment(tl, steps[0], 0, 0.2);
        addStep(tl, steps[1], 1, 3.5);
        addStep(tl, steps[2], 2, 7);
        tl.to({}, { duration: 0.4 }, 8.4);   // short hold at the end
        ScrollTrigger.create({
          trigger: pin,
          start: 'top top',
          end: '+=150%',
          pin: true,
          scrub: 0.6,
          anticipatePin: 1,
          animation: tl,
          invalidateOnRefresh: true
        });
        return;
      }

      // no pin: the line follows the scroll, each step plays once when it comes into view
      const axis = wide ? 'scaleX' : 'scaleY';
      gsap.fromTo(cover, { [axis]: 1 }, {
        [axis]: 0, ease: 'none',
        scrollTrigger: { trigger: track, start: 'top 90%', end: 'bottom 60%', scrub: 0.4 }
      });
      steps.forEach((step, i) => {
        const tl = gsap.timeline({ paused: true });
        addStep(tl, step, i, 0.1);
        // early (90% down the viewport); also fires at once if the step is already above that line
        if (step.getBoundingClientRect().top < window.innerHeight * 0.9) tl.progress(1);   // already passed: show it done
        else ScrollTrigger.create({ trigger: step, start: 'top 90%', once: true, onEnter: () => tl.play() });
      });
    });
  }

  /* =========================================================
     REVIEWS
     Desktop: two rows of 4 drifting in opposite directions (CSS marquee, each row = cards + an
     aria-hidden copy for a seamless loop), paused on hover / focus.
     Phone: one row of all 8, drifting slowly (JS scrollLeft) and swipeable; pauses on touch.
     Reduced motion: the same rows, no copies, scroll by hand.
     ========================================================= */
  const list = document.querySelector('[data-rv-list]');
  if (list) {
    const wall = list.parentElement;
    const items = [...list.children];
    let rowsEl = null;
    let stops = [];

    function teardown() {
      stops.forEach((fn) => fn());
      stops = [];
      if (!rowsEl) return;
      items.forEach((li) => list.appendChild(li));
      rowsEl.remove();
      rowsEl = null;
      list.hidden = false;
    }

    function autoDrift(row) {
      const track = row.querySelector('.rv-track');
      const firstClone = track.querySelector('.is-clone');
      let paused = false;
      let x = row.scrollLeft;
      let last = performance.now();
      let resumeT;
      const pause = () => { paused = true; clearTimeout(resumeT); };
      const resume = () => {
        clearTimeout(resumeT);
        resumeT = setTimeout(() => { x = row.scrollLeft; last = performance.now(); paused = false; }, 2500);
      };
      const ev = [['pointerdown', pause], ['pointerup', resume], ['pointercancel', resume],
        ['mouseenter', pause], ['mouseleave', resume], ['focusin', pause], ['focusout', resume]];
      ev.forEach(([n, f]) => row.addEventListener(n, f));
      row.addEventListener('touchstart', pause, { passive: true });
      row.addEventListener('touchend', resume, { passive: true });
      // the loop only runs while the row is on screen and the tab is visible
      let id = 0;
      const step = (now) => {
        id = requestAnimationFrame(step);
        const dt = Math.min(64, now - last);
        last = now;
        if (paused) return;
        const period = firstClone.offsetLeft - track.firstElementChild.offsetLeft; // one set of cards
        x += dt * 0.024;                                   // ~24 px per second
        if (x >= period) x -= period;
        row.scrollLeft = x;
      };
      const run = () => {
        const should = !document.hidden && inView(row);
        if (should && !id) { last = performance.now(); x = row.scrollLeft; id = requestAnimationFrame(step); }
        if (!should && id) { cancelAnimationFrame(id); id = 0; }
      };
      const stopView = onView(run);
      document.addEventListener('visibilitychange', run);
      stops.push(() => {
        stopView();
        document.removeEventListener('visibilitychange', run);
        cancelAnimationFrame(id);
        clearTimeout(resumeT);
        ev.forEach(([n, f]) => row.removeEventListener(n, f));
        row.removeEventListener('touchstart', pause);
        row.removeEventListener('touchend', resume);
      });
    }

    function build() {
      teardown();
      const phone = phoneMQ.matches;
      const still = reduceMQ.matches;
      const groups = phone ? [items] : [items.slice(0, 4), items.slice(4)];
      rowsEl = document.createElement('div');
      rowsEl.className = 'rv-rows' + (still ? ' rv-rows--still' : '');
      groups.forEach((group, r) => {
        const row = document.createElement('div');
        row.className = 'rv-row' + (r ? ' rv-row--rev' : '') + (phone ? ' rv-row--swipe' : '');
        row.tabIndex = 0;
        row.setAttribute('role', 'region');
        row.setAttribute('aria-label', still
          ? `Sample reviews${groups.length > 1 ? `, row ${r + 1}` : ''}. Scroll sideways for more.`
          : `Sample reviews${groups.length > 1 ? `, row ${r + 1}` : ''}. Moving slowly; hover or focus to pause.`);
        const track = document.createElement('ul');
        track.className = 'rv-track';
        track.setAttribute('role', 'list');
        track.style.setProperty('--dur', `${r ? 60 : 52}s`);
        group.forEach((li) => track.appendChild(li));
        if (!still) {
          group.forEach((li) => {
            const copy = li.cloneNode(true);
            copy.classList.add('is-clone');
            copy.setAttribute('aria-hidden', 'true');
            track.appendChild(copy);
          });
        }
        row.appendChild(track);
        rowsEl.appendChild(row);
      });
      list.hidden = true;
      wall.insertBefore(rowsEl, list);
      if (phone && !still) autoDrift(rowsEl.querySelector('.rv-row'));
    }
    build();
    phoneMQ.addEventListener('change', build);
    // pause the CSS marquee when it's off-screen or the tab is hidden (no work for invisible motion)
    const section = list.closest('.reviews');
    const syncPause = () => {
      if (!rowsEl) return;
      rowsEl.classList.toggle('is-paused', document.hidden || !inView(section));
    };
    onView(syncPause);
    document.addEventListener('visibilitychange', syncPause);
    reduceMQ.addEventListener('change', build);
  }

  // rating bars fill once when seen
  const bars = document.querySelector('[data-rv-bars]');
  if (bars && !reduceMQ.matches) {
    bars.classList.add('is-pending');
    const stop = onView(() => {
      if (bars.getBoundingClientRect().top < window.innerHeight * 0.9) { bars.classList.remove('is-pending'); stop(); }
    });
  }

  /* =========================================================
     CLOSING SCENE: the faint 72° drifts slightly with scroll
     ========================================================= */
  const closing = document.querySelector('[data-closing]');
  if (closing && hasGsap) {
    gsap.matchMedia().add('(prefers-reduced-motion: no-preference)', () => {
      const bg = closing.querySelector('[data-closing-bg]');
      gsap.fromTo(bg, { yPercent: -14 }, {
        yPercent: 14, ease: 'none',
        scrollTrigger: {
          trigger: closing, start: 'top bottom', end: 'bottom top', scrub: true,
          // only updates while on screen; will-change only then too
          onToggle: (self) => { bg.style.willChange = self.isActive ? 'transform' : 'auto'; }
        }
      });
    });
  }

  /* =========================================================
     FOOTER: "Services" links jump to the checker with that symptom picked
     ========================================================= */
  document.querySelectorAll('[data-pick-symptom]').forEach((a) => a.addEventListener('click', (e) => {
    const api = window.Bluebonnet;
    if (api && api.pickSymptom && api.pickSymptom(a.dataset.pickSymptom)) e.preventDefault();
  }));

  /* Phones: the floating booking pill hides while the closing scene or the footer is on screen */
  const bar = document.querySelector('.action-bar');
  const footer = document.querySelector('.site-footer');
  if (bar && footer) {
    onView(() => bar.classList.toggle('is-footer', (closing && inView(closing)) || inView(footer)));
  }

  /* Sections above the pinned timeline change height (checker steps, booking card):
     re-measure scroll positions after they settle. */
  if (hasGsap && 'ResizeObserver' in window) {
    // never refresh mid-scroll: it would cut short a smooth scroll (e.g. the jump to the checker)
    let t;
    let lastScroll = 0;
    window.addEventListener('scroll', () => { lastScroll = performance.now(); }, { passive: true });
    const refreshWhenIdle = () => {
      clearTimeout(t);
      t = setTimeout(() => {
        if (performance.now() - lastScroll < 300) refreshWhenIdle();
        else ScrollTrigger.refresh();
      }, 300);
    };
    const ro = new ResizeObserver(refreshWhenIdle);
    ['.checker', '.booking'].forEach((sel) => { const el = document.querySelector(sel); if (el) ro.observe(el); });
  }
})();
