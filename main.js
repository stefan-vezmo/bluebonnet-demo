/* Bluebonnet Heating & Air — "giant number" hero (GSAP + ScrollTrigger) */
(() => {
  const header = document.querySelector('.site-header');
  const bar = document.querySelector('.action-bar');
  const heroBook = document.querySelector('[data-hero-book]');
  const setPill = (on) => header.classList.toggle('is-scrolled', on);
  const setBar = (on) => bar && bar.classList.toggle('is-visible', on);

  /* Fallback if GSAP fails to load: plain scroll listener + IntersectionObserver */
  if (!window.gsap || !window.ScrollTrigger) {
    const onScroll = () => setPill(window.scrollY > 80);   // no pinned story here
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    if (heroBook && 'IntersectionObserver' in window) {
      new IntersectionObserver(([e]) => setBar(!e.isIntersecting && e.boundingClientRect.top < 0)).observe(heroBook);
    } else setBar(true);
    return; // static "86°" state stays
  }

  gsap.registerPlugin(ScrollTrigger);
  // Don't refresh when the iOS address bar shows/hides (prevents jumps)
  ScrollTrigger.config({ ignoreMobileResize: true });

  const hero    = document.querySelector('.hero');
  const media   = hero.querySelector('.hero__media');
  const hazeImg = hero.querySelector('.hero__img--haze');
  const cools   = hero.querySelectorAll('.hero__img--cool, .hero__cut--cool'); // photo + cut-out, graded together
  const lamp    = hero.querySelector('.hero__lamp');
  const number  = hero.querySelector('.hero__number');
  const tens    = [...hero.querySelectorAll('[data-odo="tens"]')];   // one strip per colour layer
  const ones    = [...hero.querySelectorAll('[data-odo="ones"]')];
  const layerMid  = hero.querySelector('.num-layer--mid');
  const layerCool = hero.querySelector('.num-layer--cool');
  const kicker  = hero.querySelector('.hero__kicker');
  const ticks   = hero.querySelectorAll('[data-tick]');
  const warm    = hero.querySelector('.hero__tint--warm');
  const cool    = hero.querySelector('.hero__tint--cool');

  const FROM = 86, TO = 72;
  const PUSH = 1.06;

  /* ---------- Odometer ----------
     ones strip: 6 5 4 3 2 1 0 9 8 7 6 5 4 3 2  (15 cells)
     tens strip: 8 7                            (2 cells, rolls while 80 → 79)
     Each step holds a crisp digit ~65% of the time and rolls in between. */
  const ONES_CELLS = ones[0].children.length;   // 15
  const TENS_CELLS = tens[0].children.length;   // 2
  const setOnes = gsap.quickSetter(ones, 'yPercent');
  const setTens = gsap.quickSetter(tens, 'yPercent');
  // Phones: digits roll continuously with the scroll (no hold-then-snap); desktop keeps the hold.
  let linearRoll = false;
  const roll = (s) => {                       // s: steps taken (0 … 14), continuous
    if (linearRoll) return s;
    const i = Math.floor(s), f = s - i;
    const t = gsap.utils.clamp(0, 1, (f - 0.35) / 0.3);
    return i + t * t * (3 - 2 * t);           // smoothstep inside the roll window
  };
  const setOdometer = (v) => {
    const s = roll(FROM - v);
    setOnes(-(s / ONES_CELLS) * 100);
    setTens(-(gsap.utils.clamp(0, 1, s - 6) / TENS_CELLS) * 100); // 80 → 79
  };

  /* ---------- Heat haze (desktop only) ---------- */
  const turb = document.querySelector('#heat-haze feTurbulence');
  const disp = document.querySelector('#heat-haze feDisplacementMap');
  const HAZE_MAX = 10;  // px of displacement at 86°F — clearly hot, still not a glitch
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
      const scale = HAZE_MAX * gsap.utils.clamp(0, 1, k);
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
  const swap = (tl, el, at, dur = 0.35, extra = {}) => {
    tl.to(el.querySelector('.swap__a'), { autoAlpha: 0, duration: dur, ...extra.out }, at)
      .fromTo(el.querySelector('.swap__b'),
        { autoAlpha: 0, ...extra.fromIn },
        { autoAlpha: 1, duration: dur, ...extra.toIn }, at + dur * 0.4);
  };

  /* ---------- One progress value → temperature, number colour, headline ----------
     Everything the visitor reads (the odometer, its colour and the headline) is computed from the
     timeline's playhead in one place, so the three can never disagree: not when scrolling back up,
     not when flicking fast, not when the scrub catches up. t is in timeline units (0 → 10). */
  const kickA = kicker.querySelector('.swap__a');
  const kickB = kicker.querySelector('.swap__b');
  const clamp01 = gsap.utils.clamp(0, 1);
  // pre-built setters (no tween objects per frame) + a cache so unchanged values aren't re-written
  const setMidOp  = gsap.quickSetter(layerMid, 'opacity');
  const setCoolOp = gsap.quickSetter(layerCool, 'opacity');
  const setAOp = gsap.quickSetter(kickA, 'opacity'), setAY = gsap.quickSetter(kickA, 'y', 'px');
  const setBOp = gsap.quickSetter(kickB, 'opacity'), setBY = gsap.quickSetter(kickB, 'y', 'px');
  const last = {};
  const put = (key, v, fn) => { v = Math.round(v * 1000) / 1000; if (last[key] !== v) { last[key] = v; fn(v); } };
  const vis = (el, key, show) => { if (last[key] !== show) { last[key] = show; el.style.visibility = show ? 'inherit' : 'hidden'; } };
  function applyStory(t) {
    const k = clamp01((t - 0.5) / 7.4);                  // 0 at 86°, 1 at 72° (t 0.5 → 7.9)
    put('k', k, (v) => {
      setOdometer(FROM + (TO - FROM) * v);
      haze.set(1 - v);
      // orange → warm white → ice blue as an opacity crossfade of the three stacked colour layers
      // (hot is always 1 underneath; warm white fades in over it, then ice over that)
      setMidOp(v < 0.5 ? v / 0.5 : 1);
      setCoolOp(v < 0.5 ? 0 : (v - 0.5) / 0.5);
    });
    // "AC quit on you? Fixed today." → "Comfortable again." (t 8.1 → 8.8)
    const out = clamp01((t - 8.1) / 0.5);
    const inn = clamp01((t - 8.3) / 0.5);
    put('a', out, (v) => { setAOp(1 - v); setAY(-10 * v); vis(kickA, 'av', v < 1); });
    put('b', inn, (v) => { setBOp(v); setBY(10 * (1 - v)); vis(kickB, 'bv', v > 0); });
  }

  // Timeline in abstract units (0 → 10). Scrub maps it onto the scroll distance.
  function buildStory({ motion, compact = false }) {
    const tl = gsap.timeline({ paused: true, defaults: { ease: 'none' }, onUpdate: () => applyStory(tl.time()) });

    // Camera push: photo, number and cut-out together (one transform on .hero__media)
    if (motion) tl.fromTo(media, { scale: 1 }, { scale: PUSH, duration: 10 }, 0);

    // 1. System check ticks turn green one by one
    // (the chip is hidden on phones: don't animate it there)
    if (!compact) ticks.forEach((t, i) => swap(tl, t.querySelector('.tick__icon'), 1.0 + i * 1.5, 0.35, {
      fromIn: { scale: 0.5 }, toIn: { scale: 1, ease: 'back.out(2)' }
    }));

    // 2. 86° → 72° (odometer, haze, colour) and 4. the headline: see applyStory()

    // 3. Light: hot afternoon → cool evening (photo + cut-out), warm tint → cool tint
    tl.fromTo(cools, { opacity: 0 }, { opacity: 1, duration: 7.6 }, 0.3)
      .fromTo(warm, { autoAlpha: 1 }, { autoAlpha: 0, duration: 7.6 }, 0.3)
      .fromTo(cool, { autoAlpha: 0 }, { autoAlpha: 1, duration: 7.6 }, 0.3);
    // …and the wall lamp switches on (tiny flicker)
    tl.fromTo(lamp, { opacity: 0 }, {
      keyframes: [
        { opacity: 0.7, duration: 0.12 },
        { opacity: 0.25, duration: 0.08 },
        { opacity: 1, duration: 0.3 }
      ]
    }, 7.7);

    tl.to({}, { duration: 0.6 }, 9.4); // short hold at the very end
    applyStory(0);
    return tl;
  }

  const mm = gsap.matchMedia();
  mm.add({
    any: 'all', // matchMedia only runs when ≥1 condition matches; this guarantees it always runs
    compact: '(max-width: 767px), (max-aspect-ratio: 4/5)',
    reduce: '(prefers-reduced-motion: reduce)'
  }, (ctx) => {
    const { compact, reduce } = ctx.conditions;
    linearRoll = !!compact;

    if (reduce) {
      // No motion: final 72° state — no haze, no push, no rolling
      buildStory({ motion: false }).progress(1, false); // false = run onUpdate so the odometer lands on 72
      ScrollTrigger.create({ start: 80, end: '+=100000', onToggle: (self) => setPill(self.isActive) });
      return;
    }

    if (!compact) haze.enable();
    const tl = buildStory({ motion: true, compact });
    setOdometer(FROM);

    const story = ScrollTrigger.create({
      trigger: hero,
      start: 'top top',
      end: compact ? '+=200%' : '+=250%',
      pin: true,
      anticipatePin: 1,
      scrub: compact ? 0.3 : 0.6,    // light smoothing on phones
      animation: tl,
      invalidateOnRefresh: true,
      // will-change only while the story is on screen and running
      onToggle: (self) => hero.classList.toggle('is-playing', self.isActive)
    });

    /* Header: transparent for the whole pinned 86° → 72° story (never a block over the number);
       it turns into the floating glass pill the moment the pin releases, i.e. when the hero has
       finished and starts moving up to reveal the light Problem checker section. */
    ScrollTrigger.create({
      start: () => story.end,
      end: '+=100000',                 // never reached → stays a pill down to the very bottom
      refreshPriority: -1,             // computed after the pin
      onToggle: (self) => setPill(self.isActive)
    });

    return () => haze.disable();
  });

  /* ---------- Mobile action bar: only once the hero "Book a repair" has scrolled out ----------
     Created after the pinning trigger so its start includes the pin's extra scroll distance. */
  ScrollTrigger.create({
    trigger: heroBook,
    pinnedContainer: hero,          // account for the pinned hero's extra scroll distance
    refreshPriority: -1,            // always refresh after the pin (also when matchMedia rebuilds it)
    start: 'bottom top',
    end: '+=100000',                 // never reached → stays visible down to the very bottom
    onToggle: (self) => setBar(self.isActive)
  });
})();
