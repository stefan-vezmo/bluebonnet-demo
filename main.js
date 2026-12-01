/* Bluebonnet Heating & Air — hero scroll story (GSAP + ScrollTrigger) */
(() => {
  const header = document.querySelector('.site-header');
  const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  if (!window.gsap || !window.ScrollTrigger) return; // CDN failed: static "problem" state stays

  gsap.registerPlugin(ScrollTrigger);
  // Don't refresh when the iOS address bar shows/hides (prevents jumps)
  ScrollTrigger.config({ ignoreMobileResize: true });

  const hero      = document.querySelector('.hero');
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

  // Cross-fade the two states inside a .swap element
  const swap = (tl, el, at, dur = 0.35) => {
    tl.to(el.querySelector('.swap__a'), { autoAlpha: 0, y: -6, duration: dur }, at)
      .fromTo(el.querySelector('.swap__b'), { autoAlpha: 0, y: 6 }, { autoAlpha: 1, y: 0, duration: dur }, at + dur * 0.4);
  };

  // Timeline in abstract units (0 → 10). Scrub maps it onto the scroll distance.
  function buildStory() {
    const tl = gsap.timeline({ paused: true, defaults: { ease: 'none' } });
    const temp = { v: 86 };
    const eff = { v: 34 };

    // 1. System check rows turn green one by one
    checks.forEach((row, i) => swap(tl, row, 0.4 + i * 1.1));

    // 2. Temperature 86 → 72 (whole numbers), orange → neutral → ice blue
    tl.to(temp, {
      v: 72, duration: 6,
      onUpdate: () => { tempNum.textContent = Math.round(temp.v); }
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

    // 4. Whole hero cools down: warm tint → cool tint
    tl.fromTo(warm, { autoAlpha: 1 }, { autoAlpha: 0, duration: 7.6 }, 0.2)
      .fromTo(cool, { autoAlpha: 0 }, { autoAlpha: 1, duration: 7.6 }, 0.2);

    // 5. Headline swap, then cards drift up and out
    tl.to(titleA, { autoAlpha: 0, y: -24, duration: 0.6, ease: 'power1.in' }, 7.9)
      .fromTo(titleB, { autoAlpha: 0, y: 24 }, { autoAlpha: 1, y: 0, duration: 0.6, ease: 'power1.out' }, 8.25);
    tl.addLabel('fixed', 8.85);
    tl.to(cards, { autoAlpha: 0, y: -48, duration: 0.7, stagger: 0.1, ease: 'power1.in' }, 9);
    tl.to({}, { duration: 0.2 }); // short hold at the very end

    return tl;
  }

  const mm = gsap.matchMedia();
  mm.add({
    any: 'all', // matchMedia only runs when ≥1 condition matches; this guarantees it always runs
    compact:'(max-width: 767px), (max-aspect-ratio: 4/5)',
    reduce: '(prefers-reduced-motion: reduce)'
  }, (ctx) => {
    const { compact, reduce } = ctx.conditions;
    const tl = buildStory();

    if (reduce) {
      // No motion: jump straight to the "fixed" state (cards stay visible)
      tl.seek('fixed', false); // false = run onUpdate so the counters show 72 / 96
      return;
    }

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
  });
})();
