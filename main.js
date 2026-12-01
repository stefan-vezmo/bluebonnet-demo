/* Bluebonnet Heating & Air — hero scroll story (GSAP + ScrollTrigger) */
(() => {
  const header = document.querySelector('.site-header');
  const bar = document.querySelector('.action-bar');
  const heroBook = document.querySelector('[data-hero-book]');
  const setPill = (on) => header.classList.toggle('is-scrolled', on);
  const setBar = (on) => bar && bar.classList.toggle('is-visible', on);

  /* Fallback if GSAP fails to load: plain scroll listener + IntersectionObserver */
  if (!window.gsap || !window.ScrollTrigger) {
    const onScroll = () => setPill(window.scrollY > 80);
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    if (heroBook && 'IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => setBar(!e.isIntersecting && e.boundingClientRect.top < 0)).observe(heroBook);
    } else setBar(true);
  }

  if (!window.gsap || !window.ScrollTrigger) return; // CDN failed: static "problem" state stays

  gsap.registerPlugin(ScrollTrigger);
  // Don't refresh when the iOS address bar shows/hides (prevents jumps)
  ScrollTrigger.config({ ignoreMobileResize: true });

  const hero      = document.querySelector('.hero');
  const media     = hero.querySelector('.hero__media');
  const coolImg   = hero.querySelector('.hero__img--cool');
  const hazeImg   = hero.querySelector('.hero__img--haze');
  const lamp      = hero.querySelector('.hero__lamp');
  const tempNum   = hero.querySelector('[data-temp]');
  const tempWrap  = hero.querySelector('.temp');
  const effNum    = hero.querySelector('[data-eff]');
  const gaugeVal  = hero.querySelector('.gauge__value');
  const gaugeBar  = hero.querySelector('.gauge__bar');
  const checks    = hero.querySelectorAll('[data-check]');
  const titleA    = hero.querySelector('.hero__title-a');
  const titleB    = hero.querySelector('.hero__title-b');
  const warm      = hero.querySelector('.hero__tint--warm');
  const cool      = hero.querySelector('.hero__tint--cool');
  const cards     = hero.querySelectorAll('.card');

  const CIRC = 2 * Math.PI * 42;                 // gauge circumference
  const RED = 'hsl(0, 90%, 62%)';                // HSL → passes through amber/yellow
  const GREEN = 'hsl(154, 69%, 55%)';            // #3DDC97
  const PUSH = 1.08;                             // camera push
  const PARALLAX = 0.045;                        // cards drift ~half as fast as the photo (0.08)

  /* ---------- Heat haze (desktop only) ---------- */
  const turb = document.querySelector('#heat-haze feTurbulence');
  const disp = document.querySelector('#heat-haze feDisplacementMap');
  const HAZE_MAX = 7;   // px of displacement at 86°F — reads as heat, not a glitch
  const haze = {
    enabled: false,
    on: false,
    last: 0,
    // slowly "breathe" baseFrequency; throttled to ~24fps to keep the filter cheap
    tick(time) {
      if (time - haze.last < 1 / 24) return;
      haze.last = time;
      const fx = 0.0062 + 0.0016 * Math.sin(time * 0.8);
      const fy = 0.040 + 0.010 * Math.sin(time * 0.55 + 1.3);
      turb.setAttribute('baseFrequency', `${fx.toFixed(5)} ${fy.toFixed(5)}`);
    },
    // k: 1 at 86°F → 0 at 72°F
    set(k) {
      if (!haze.enabled) return;
      const scale = HAZE_MAX * Math.max(0, Math.min(1, k));
      if (scale < 0.05) {
        if (haze.on) {                 // fully off: no filter, no ticker
          haze.on = false;
          disp.setAttribute('scale', '0');
          hero.classList.remove('haze-on');
          gsap.ticker.remove(haze.tick);
        }
        return;
      }
      disp.setAttribute('scale', scale.toFixed(2));
      if (!haze.on) {
        haze.on = true;
        hero.classList.add('haze-on');
        gsap.ticker.add(haze.tick);
      }
    },
    enable() {
      if (!hazeImg.getAttribute('src')) hazeImg.src = hazeImg.dataset.src;
      haze.enabled = true;
      haze.set(1);
    },
    disable() {
      haze.set(0);
      haze.enabled = false;
    }
  };

  // Cross-fade the two states inside a .swap element
  const swap = (tl, el, at, dur = 0.35) => {
    tl.to(el.querySelector('.swap__a'), { autoAlpha: 0, y: -6, duration: dur }, at)
      .fromTo(el.querySelector('.swap__b'), { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: dur }, at + dur * 0.4);
  };

  // Parallax target for a card: its distance from the push origin × PARALLAX
  const pushOrigin = () => getComputedStyle(media).transformOrigin.split(' ').map(parseFloat);
  const parallax = (axis) => (i, el) => {
    const r = el.getBoundingClientRect();
    if (!r.width) return 0;
    const h = hero.getBoundingClientRect();
    const [ox, oy] = pushOrigin();
    const c = axis === 'x'
      ? r.left + r.width / 2 - h.left - gsap.getProperty(el, 'x')
      : r.top + r.height / 2 - h.top - gsap.getProperty(el, 'y');
    return (c - (axis === 'x' ? ox : oy)) * PARALLAX;
  };

  // Timeline in abstract units (0 → 10). Scrub maps it onto the scroll distance.
  function buildStory({ motion }) {
    const tl = gsap.timeline({ paused: true, defaults: { ease: 'none' } });
    const temp = { v: 86 };
    const eff = { v: 34 };

    // Camera push toward the technician + card parallax (whole scroll)
    if (motion) {
      tl.fromTo(media, { scale: 1 }, { scale: PUSH, duration: 10 }, 0);
      tl.fromTo(cards, { x: 0, y: 0 }, { x: parallax('x'), y: parallax('y'), duration: 10 }, 0);
    }

    // 1. System check rows turn green one by one
    checks.forEach((row, i) => swap(tl, row, 0.4 + i * 1.1));

    // 2. Temperature 86 → 72 (whole numbers), orange → neutral → ice blue; heat haze follows it
    tl.to(temp, {
      v: 72, duration: 6,
      onUpdate: () => {
        tempNum.textContent = Math.round(temp.v);
        haze.set((temp.v - 72) / 14);
      }
    }, 0.6);
    tl.fromTo(tempWrap, { color: '#FF7A2F' }, { color: '#EEF2F6', duration: 3 }, 0.6)
      .to(tempWrap, { color: '#5CC8FF', duration: 3 }, 3.6);
    swap(tl, hero.querySelector('[data-swap="temp"]'), 6.1);

    // 3. Gauge 34% → 96%, red → green
    tl.to(eff, {
      v: 96, duration: 6,
      onUpdate: () => { effNum.textContent = Math.round(eff.v); }
    }, 1.2);
    tl.fromTo(gaugeBar,
      { strokeDashoffset: CIRC * (1 - 0.34), stroke: RED },
      { strokeDashoffset: CIRC * (1 - 0.96), stroke: GREEN, duration: 6 }, 1.2);
    tl.fromTo(gaugeVal, { color: RED }, { color: GREEN, duration: 6 }, 1.2);
    swap(tl, hero.querySelector('[data-swap="gauge"]'), 6.8);

    // 4. The light changes: hot afternoon grade → cool evening grade, warm tint → cool tint
    tl.fromTo(coolImg, { opacity: 0 }, { opacity: 1, duration: 7.6 }, 0.2)
      .fromTo(warm, { autoAlpha: 1 }, { autoAlpha: 0, duration: 7.6 }, 0.2)
      .fromTo(cool, { autoAlpha: 0 }, { autoAlpha: 1, duration: 7.6 }, 0.2);
    // …and the wall lamp switches on (tiny flicker)
    tl.fromTo(lamp, { opacity: 0 }, {
      keyframes: [
        { opacity: 0.7, duration: 0.12 },
        { opacity: 0.25, duration: 0.08 },
        { opacity: 1, duration: 0.3 }
      ]
    }, 7.4);

    // 5. Headline swap, then cards drift up and out
    tl.to(titleA, { autoAlpha: 0, y: -24, duration: 0.6, ease: 'power1.in' }, 7.9)
      .fromTo(titleB, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'power1.out' }, 8.25);
    tl.addLabel('fixed', 8.85);
    tl.to(cards, { autoAlpha: 0, yPercent: -40, duration: 0.7, stagger: 0.1, ease: 'power1.in' }, 9);
    tl.to({}, { duration: 0.2 }, 9.8); // short hold at the very end

    return tl;
  }

  const mm = gsap.matchMedia();
  mm.add({
    any: 'all', // matchMedia only runs when ≥1 condition matches; this guarantees it always runs
    compact: '(max-width: 767px), (max-aspect-ratio: 4/5)',
    reduce: '(prefers-reduced-motion: reduce)'
  }, (ctx) => {
    const { compact, reduce } = ctx.conditions;

    if (reduce) {
      // No motion: final "fixed" state — no shimmer, push or parallax
      const tl = buildStory({ motion: false });
      tl.seek('fixed', false); // false = run onUpdate so the counters show 72 / 96
      return;
    }

    if (!compact) haze.enable();
    const tl = buildStory({ motion: true });

    ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: compact ? '+=200%' : '+=250%',
      pin: true,
      anticipatePin: 1,
      scrub: compact ? true : 0.6,   // no catch-up lag on phones
      animation: tl,
      invalidateOnRefresh: true
    });

    return () => haze.disable();
  });

  /* ---------- Header: transparent → floating glass pill after ~80px ---------- */
  ScrollTrigger.create({
    start: 80,
    end: 'max',
    onToggle: (self) => setPill(self.isActive)
  });

  /* ---------- Mobile action bar: only once the hero "Book a repair" has scrolled out ----------
     Created after the pinning trigger so its start includes the pin's extra scroll distance. */
  ScrollTrigger.create({
    trigger: heroBook,
    pinnedContainer: hero,          // account for the pinned hero's extra scroll distance
    refreshPriority: -1,            // always refresh after the pin (also when matchMedia rebuilds it)
    start: 'bottom top',
    end: 'max',
    onToggle: (self) => setBar(self.isActive)
  });
})();
