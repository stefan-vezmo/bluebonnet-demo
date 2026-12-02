/* Bluebonnet Heating & Air — Problem checker (section 2)
   Symptom → 2–3 quick questions → result card.
   The outcome lives in window.Bluebonnet.checker (+ sessionStorage "bluebonnet.checker")
   so the booking section can pick it up. A "bluebonnet:checker" event fires on every change. */
(() => {
  const root = document.querySelector('[data-pc]');
  if (!root) return;

  const section  = root.closest('.checker');
  const stage    = root.querySelector('[data-pc-stage]');
  const backBtn  = root.querySelector('[data-pc-back]');
  const countEl  = root.querySelector('[data-pc-count]');
  const subEl    = root.querySelector('[data-pc-sub]');
  const fill     = root.querySelector('[data-pc-fill]');
  const live     = root.querySelector('[data-pc-live]');
  const symStep  = stage.querySelector('[data-pc-step="symptom"]');
  const cards    = [...symStep.querySelectorAll('[data-symptom]')];
  const booking  = document.getElementById('booking');
  const bar      = document.querySelector('.action-bar');
  const reduce   = window.matchMedia('(prefers-reduced-motion: reduce)');
  const STORE    = 'bluebonnet.checker';

  /* ---------- Lucide icons (stroke 1.75) ---------- */
  const ICON = {
    check:    '<path d="M20 6 9 17l-5-5"/>',
    checkCircle: '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
    power:    '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
    tag:      '<path d="M12.586 2.586A2 2 0 0 0 11.172 2H4a2 2 0 0 0-2 2v7.172a2 2 0 0 0 .586 1.414l8.704 8.704a2.426 2.426 0 0 0 3.42 0l6.58-6.58a2.426 2.426 0 0 0 0-3.42z"/><circle cx="7.5" cy="7.5" r=".5" fill="currentColor"/>',
    arrowRight: '<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>',
    calendar: '<path d="M8 2v4"/><path d="M16 2v4"/><rect width="18" height="18" x="3" y="4" rx="2"/><path d="M3 10h18"/><path d="m9 16 2 2 4-4"/>',
    phone:    '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    alert:    '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
    chevron:  '<path d="m6 9 6 6 6-6"/>',
    restart:  '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>'
  };
  const icon = (name, size = 20, cls = 'i') =>
    `<svg class="${cls}" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICON[name]}</svg>`;
  // symptom icons are defined once, in the cards' markup
  const symIcon = (key) => cards.find((c) => c.dataset.symptom === key).querySelector('svg').outerHTML;

  /* ---------- Questions ---------- */
  const YES_NO_UNSURE = [
    { value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }, { value: 'unsure', label: 'Not sure' }
  ];
  const vulnerable = {
    id: 'vulnerable', short: 'Vulnerable person at home',
    q: 'Is anyone at home elderly, a baby, or with a health condition?',
    help: 'Heat and cold hit them hardest, so we put these calls first.',
    options: [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]
  };

  /* "Try this first": only safe, honest checks. Never opening the unit, never electrical work. */
  const TRY = {
    coolSetting: 'Make sure the thermostat is set to Cool, the fan to Auto, and the temperature a few degrees below the room.',
    heatSetting: 'Make sure the thermostat is set to Heat and the temperature a few degrees above the room.',
    breaker:     'Look in your electrical panel for a tripped breaker marked AC, HVAC, furnace or air handler. Switch it fully off, then on again, once. If it trips again, leave it off and call us.',
    filter:      'Check the air filter. If it’s grey and clogged, swap it for a new one of the same size.',
    batteries:   'Replace the thermostat batteries. Most models take AA or AAA.'
  };

  const SYMPTOMS = {
    noCooling: {
      label: 'No cooling', tone: 'cool',
      questions: [
        { id: 'outdoorRunning', short: 'Outdoor unit running', q: 'Is the outdoor unit running?',
          help: 'Look or listen for the big fan spinning in the unit outside.', options: YES_NO_UNSURE },
        { id: 'started', short: 'Started', q: 'When did it start?',
          options: [{ value: 'today', label: 'Today' }, { value: 'week', label: 'This week' }, { value: 'longer', label: 'Longer' }] },
        vulnerable
      ],
      diagnose: (a) => ({
        cause: {
          no:     'The outdoor unit isn’t starting, most often a tripped breaker or a failed capacitor.',
          yes:    'It runs but doesn’t cool: usually a clogged filter, a frozen coil or low refrigerant.',
          unsure: 'Usually a failed capacitor, a clogged filter freezing the coil, or low refrigerant.'
        }[a.outdoorRunning],
        tryFirst: [TRY.coolSetting, TRY.breaker, TRY.filter]
      })
    },

    noHeat: {
      label: 'No heat', tone: 'warm',
      questions: [
        { id: 'makingSound', short: 'Making a sound', q: 'Is the furnace or heat pump making any sound?',
          help: 'Listen near the indoor unit and the unit outside.', options: YES_NO_UNSURE },
        { id: 'below40', short: 'Below 40°F outside', q: 'Is it below 40°F outside?', options: YES_NO_UNSURE },
        vulnerable
      ],
      diagnose: (a) => ({
        cause: {
          no:     'It isn’t starting at all: usually a tripped breaker, blown fuse or safety switch.',
          yes:    'It runs but won’t heat: often a dirty flame sensor, igniter or low refrigerant.',
          unsure: 'Usually a dirty flame sensor or igniter, a clogged filter, or a power problem.'
        }[a.makingSound],
        tryFirst: [TRY.heatSetting, TRY.breaker, TRY.filter]
      })
    },

    noise: {
      label: 'Strange noise', tone: 'neutral',
      questions: [
        { id: 'kind', short: 'Sound', q: 'What kind of noise is it?',
          options: [{ value: 'banging', label: 'Banging' }, { value: 'squealing', label: 'Squealing' },
                    { value: 'buzzing', label: 'Buzzing' }, { value: 'clicking', label: 'Clicking' }] },
        { id: 'where', short: 'Coming from', q: 'Does it come from the indoor or the outdoor unit?',
          options: [{ value: 'indoor', label: 'Indoor unit' }, { value: 'outdoor', label: 'Outdoor unit' }, { value: 'unsure', label: 'Not sure' }] }
      ],
      diagnose: (a) => {
        const w = { indoor: ' in the indoor unit', outdoor: ' in the outdoor unit', unsure: '' }[a.where];
        return {
          cause: {
            banging:   `A loose or broken part${w}, often a fan blade or a motor mount.`,
            squealing: `Usually a worn motor bearing or a slipping belt${w}.`,
            buzzing:   `A weak capacitor or worn contactor${w}, struggling to start.`,
            clicking:  `A relay or starting part${w} that keeps failing to start the system.`
          }[a.kind],
          tryFirst: []
        };
      }
    },

    water: {
      label: 'Water leaking', tone: 'neutral',
      questions: [
        { id: 'where', short: 'Where', q: 'Where is the water?',
          options: [{ value: 'indoor', label: 'Indoor unit' }, { value: 'ceiling', label: 'Ceiling' }, { value: 'outdoor', label: 'Outdoor' }] },
        { id: 'nearElectrical', short: 'Near electrical', q: 'Is the water near any electrical outlets or the unit’s wiring?',
          help: 'Don’t touch anything to check. Just look from where you are.', options: YES_NO_UNSURE }
      ],
      diagnose: (a) => ({
        cause: {
          indoor:  'Most likely a clogged condensate drain, so the drain pan overflows. Quick to clear.',
          ceiling: 'Probably a clogged drain line or an overflowing drain pan in your attic.',
          outdoor: 'A little water is normal; a steady puddle can mean a refrigerant problem.'
        }[a.where],
        // near (or maybe near) electrics: no DIY at all, only the safety note
        tryFirst: a.nearElectrical === 'no' && a.where !== 'outdoor' ? [TRY.filter] : []
      })
    },

    thermostat: {
      label: 'Thermostat blank', tone: 'neutral',
      questions: [
        { id: 'batteries', short: 'Uses batteries', q: 'Does your thermostat use batteries?', options: YES_NO_UNSURE },
        { id: 'powerOut', short: 'Recent power cut', q: 'Did the power go out recently?', options: YES_NO_UNSURE }
      ],
      diagnose: (a) => ({
        cause: a.batteries === 'yes'
          ? 'Most likely flat batteries, the most common reason a thermostat goes blank.'
          : a.powerOut === 'yes'
            ? 'A power cut has likely tripped the system’s breaker or blown its small control fuse.'
            : 'Likely no power from the system: a tripped breaker, blown fuse or drain switch.',
        tryFirst: [...(a.batteries !== 'no' ? [TRY.batteries] : []), TRY.breaker]
      })
    },

    bill: {
      label: 'High energy bill', tone: 'neutral',
      questions: [
        { id: 'age', short: 'System age', q: 'How old is your system?',
          options: [{ value: 'under10', label: 'Under 10 years' }, { value: 'over10', label: 'Over 10 years' }, { value: 'unsure', label: 'Not sure' }] },
        { id: 'maintenance', short: 'Last maintenance', q: 'When was the last maintenance?',
          options: [{ value: 'recent', label: 'In the last year' }, { value: 'older', label: 'Over a year ago' }, { value: 'never', label: 'Never or not sure' }] }
      ],
      diagnose: (a) => ({
        cause: a.age === 'over10'
          ? 'Older systems lose efficiency each year, so they run longer for the same comfort.'
          : a.maintenance !== 'recent'
            ? 'Likely dirty coils, a clogged filter or low refrigerant making it work harder.'
            : 'Newer system? Often a slow refrigerant leak, a failing part or leaky ducts.',
        tryFirst: [TRY.filter]
      })
    }
  };

  /* ---------- Urgency rules ---------- */
  const URGENCY = {
    emergency: 'Emergency · same day',
    soon:      'Soon · this week',
    routine:   'Routine'
  };
  function urgencyFor(key, a) {
    if ((key === 'noCooling' || key === 'noHeat') && a.vulnerable === 'yes') {
      return ['emergency', `Someone at home is vulnerable to the ${key === 'noCooling' ? 'heat' : 'cold'}, so it’s same-day.`];
    }
    if (key === 'noHeat' && a.below40 === 'yes') {
      return ['emergency', 'Below 40°F outside, a home without heat is a same-day job.'];
    }
    if (key === 'water' && a.nearElectrical !== 'no') {   // "Not sure" is treated as a yes
      return ['emergency', a.nearElectrical === 'yes'
        ? 'Water near electrical parts is a safety risk, so it’s same-day.'
        : 'Water may be near electrical parts, so it’s same-day.'];
    }
    if (key === 'bill') return ['routine', 'Nothing urgent. Book a visit when it suits you.'];
    return ['soon', 'Not dangerous now, but best fixed this week.'];
  }

  /* ---------- State (shared with the booking section) ---------- */
  window.Bluebonnet = window.Bluebonnet || {};
  const state = window.Bluebonnet.checker = {
    symptom: null, symptomLabel: null, tone: 'neutral',
    answers: {},            // { id: { question, value, label } }
    urgency: null, urgencyLabel: null, urgencyReason: null,
    cause: null, tryFirst: [], safetyNote: false,
    completed: false, updatedAt: null
  };
  const values = () => Object.fromEntries(Object.entries(state.answers).map(([k, v]) => [k, v.value]));

  function save() {
    state.updatedAt = new Date().toISOString();
    try { sessionStorage.setItem(STORE, JSON.stringify(state)); } catch (e) { /* private mode */ }
    document.dispatchEvent(new CustomEvent('bluebonnet:checker', { detail: state }));
  }
  function resetOutcome() {
    Object.assign(state, { urgency: null, urgencyLabel: null, urgencyReason: null, cause: null, tryFirst: [], safetyNote: false, completed: false });
  }

  /* ---------- View helpers ---------- */
  const html = (str) => { const t = document.createElement('template'); t.innerHTML = str.trim(); return t.content.firstElementChild; };
  let view = { step: 'symptom' };
  let current = symStep;
  let busy = false;
  let leaveTimer;

  function setTone(tone) { section.dataset.tone = tone; }

  function setProgress() {
    const sym = SYMPTOMS[state.symptom];
    let step = 1, sub = 'Choose a symptom', p = 1 / 3, say;
    if (view.step === 'q') {
      const n = sym.questions.length;
      step = 2; sub = 'Quick questions';
      p = 1 / 3 + ((view.i + 1) / n) * (1 / 3);
      say = `Step 2 of 3, question ${view.i + 1} of ${n}.`;
    } else if (view.step === 'result') {
      step = 3; sub = 'Your result'; p = 1;
      say = `Step 3 of 3, your result. Urgency: ${state.urgencyLabel.replace(' · ', ', ')}.`;
    } else {
      say = 'Step 1 of 3, choose a symptom.';
    }
    countEl.textContent = `Step ${step} of 3`;
    subEl.textContent = sub;
    fill.style.setProperty('--p', p.toFixed(4));
    root.dataset.view = view.step;
    live.textContent = say;
  }

  // Bring the checker's top edge into view (below the floating header) if it's off-screen
  function keepInView() {
    const top = root.getBoundingClientRect().top;
    const header = document.querySelector('.site-header__inner');
    const offset = (header ? header.getBoundingClientRect().bottom : 0) + 16;
    if (top < offset || top > window.innerHeight * 0.6) {
      window.scrollTo({ top: window.scrollY + top - offset, behavior: reduce.matches ? 'auto' : 'smooth' });
    }
  }

  // Swap the visible step: short fade + 16px slide, stage height eases between the two
  function show(next, dir = 'fwd', { focus = true } = {}) {
    clearTimeout(leaveTimer);
    stage.querySelectorAll('.is-leaving').forEach((n) => { n.remove(); n.classList.remove('is-leaving', 'is-gone'); });
    stage.style.height = '';

    const prev = current;
    current = next;
    setProgress();

    if (reduce.matches || prev === next) {
      if (prev !== next) prev.replaceWith(next);
    } else {
      const h0 = stage.offsetHeight;
      next.dataset.dir = prev.dataset.dir = dir;
      next.classList.add('is-entering');
      stage.appendChild(next);
      prev.classList.add('is-leaving');
      const h1 = next.offsetHeight;
      stage.style.height = `${h0}px`;
      void stage.offsetHeight;                 // commit the start height
      stage.style.height = `${h1}px`;
      requestAnimationFrame(() => {
        next.classList.remove('is-entering');
        prev.classList.add('is-gone');
      });
      leaveTimer = setTimeout(() => {
        prev.remove();
        prev.classList.remove('is-leaving', 'is-gone');
        stage.style.height = '';
      }, 280);
    }

    watchResultActions(next);
    if (focus) {
      const target = next.querySelector('[tabindex="-1"]');
      if (target) target.focus({ preventScroll: true });
      keepInView();
    }
  }

  /* ---------- Step 1: symptom ---------- */
  cards.forEach((card) => card.addEventListener('click', () => {
    if (busy) return;
    const key = card.dataset.symptom;
    if (state.symptom !== key) { state.answers = {}; }
    resetOutcome();
    state.symptom = key;
    state.symptomLabel = SYMPTOMS[key].label;
    state.tone = SYMPTOMS[key].tone;
    cards.forEach((c) => c.classList.toggle('is-chosen', c === card));
    setTone(state.tone);
    save();
    goQuestion(0, 'fwd');
  }));

  // Other parts of the page (footer "Services" links) can jump straight to a symptom.
  // Uses the card's own click, so it behaves exactly like tapping that row (even mid-flow).
  window.Bluebonnet.pickSymptom = (key) => {
    const card = cards.find((c) => c.dataset.symptom === key);
    if (!card || busy) return false;
    card.click();
    return true;
  };

  /* ---------- Step 2: one question per screen ---------- */
  function goQuestion(i, dir) {
    view = { step: 'q', i };
    show(renderQuestion(i), dir);
  }

  function renderQuestion(i) {
    const sym = SYMPTOMS[state.symptom];
    const q = sym.questions[i];
    const picked = state.answers[q.id] && state.answers[q.id].value;
    const el = html(`
      <div class="pc-step" data-pc-step="q">
        <div class="pc-q">
          <p class="pc-q__meta"><span class="pc-sym">${symIcon(state.symptom)}${sym.label}</span><span aria-hidden="true">·</span><span>Question ${i + 1} of ${sym.questions.length}</span></p>
          <h3 class="pc-q__title" id="pc-q-${q.id}" tabindex="-1">${q.q}</h3>
          ${q.help ? `<p class="pc-q__help">${q.help}</p>` : ''}
          <div class="pc-options" role="group" aria-labelledby="pc-q-${q.id}" style="--cols:${q.options.length}">
            ${q.options.map((o) => `
              <button type="button" class="pc-opt" data-value="${o.value}" aria-pressed="${picked === o.value}">
                <span class="pc-opt__mark" aria-hidden="true">${icon('check', 14)}</span><span>${o.label}</span>
              </button>`).join('')}
          </div>
        </div>
      </div>`);

    el.querySelectorAll('.pc-opt').forEach((btn) => btn.addEventListener('click', () => {
      if (busy) return;
      const opt = q.options.find((o) => o.value === btn.dataset.value);
      state.answers[q.id] = { question: q.q, value: opt.value, label: opt.label };
      resetOutcome();
      save();
      el.querySelectorAll('.pc-opt').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      // let the tick register for a moment, then move on
      busy = true;
      setTimeout(() => {
        busy = false;
        if (i + 1 < sym.questions.length) goQuestion(i + 1, 'fwd');
        else goResult('fwd');
      }, reduce.matches ? 0 : 160);
    }));
    return el;
  }

  /* ---------- Step 3: result ---------- */
  function goResult(dir, opts) {
    const key = state.symptom;
    const a = values();
    const { cause, tryFirst } = SYMPTOMS[key].diagnose(a);
    const [urgency, reason] = urgencyFor(key, a);
    Object.assign(state, {
      cause, tryFirst, urgency,
      urgencyLabel: URGENCY[urgency],
      urgencyReason: reason,
      safetyNote: key === 'water' && urgency === 'emergency',
      completed: true
    });
    save();
    view = { step: 'result' };
    show(renderResult(), dir, opts);
  }

  function renderResult() {
    const sym = SYMPTOMS[state.symptom];
    const n = state.tryFirst.length;
    const el = html(`
      <div class="pc-step" data-pc-step="result">
        <article class="pc-ticket pc-ticket--${state.urgency}" aria-labelledby="pc-result-title">
          <div class="pc-ticket__main">
            <div class="pc-result__top">
              <span class="badge badge--${state.urgency}"><span class="badge__dot" aria-hidden="true"></span>${state.urgencyLabel}</span>
              <span class="pc-sym">${symIcon(state.symptom)}${sym.label}</span>
            </div>
            <p class="pc-result__why">${state.urgencyReason}</p>
            <h3 class="pc-result__label" id="pc-result-title" tabindex="-1">Likely cause</h3>
            <p class="pc-result__cause">${state.cause}</p>
            ${state.safetyNote ? `
            <div class="pc-safety" role="note">
              ${icon('power')}
              <p><strong>Safety first.</strong> Switch the system off at the thermostat until a technician arrives.</p>
            </div>` : ''}
          </div>

          <div class="pc-ticket__side">
            <p class="pc-price">${icon('tag')}<span><strong>Diagnostic visit $89</strong>, credited to your repair.</span></p>
            <div class="pc-actions">
              <a class="btn btn--primary" href="#booking" data-pc-book>Book a technician${icon('arrowRight', 18, 'btn__arrow')}</a>
              <a class="btn btn--outline" href="tel:+12145550187">${icon('phone', 18)}Call (214) 555-0187</a>
            </div>
            <ul class="pc-answers" aria-label="Your answers">
              ${sym.questions.map((q) => `<li>${q.short}: <b>${state.answers[q.id].label}</b></li>`).join('')}
              <li class="pc-answers__restart">
                <button type="button" class="pc-restart" data-pc-restart>${icon('restart', 16)}Start over</button>
              </li>
            </ul>
          </div>

          ${n ? `
          <div class="pc-checks">
            <button type="button" class="pc-checks__toggle" aria-expanded="false" aria-controls="pc-checks-list">
              ${icon('checkCircle')}<span>${n} quick check${n === 1 ? '' : 's'} before you book</span>${icon('chevron', 20)}
            </button>
            <div class="pc-checks__panel" id="pc-checks-list" data-open="false">
              <div class="pc-checks__inner">
                <ol>${state.tryFirst.map((t) => `<li><span>${t}</span></li>`).join('')}</ol>
              </div>
            </div>
          </div>` : ''}

          <p class="pc-gas">${icon('alert', 16)}Smell gas? Leave the house and call your gas company or 911.</p>
        </article>
      </div>`);

    el.querySelector('[data-pc-book]').addEventListener('click', (e) => {
      e.preventDefault();
      // booking.js lands on the booking heading (below the header); fall back to the section
      if (window.Bluebonnet.goToBooking) window.Bluebonnet.goToBooking();
      else {
        booking.scrollIntoView({ behavior: reduce.matches ? 'auto' : 'smooth', block: 'start' });
        booking.focus({ preventScroll: true });
      }
    });
    el.querySelector('[data-pc-restart]').addEventListener('click', restart);

    // "N quick checks before you book": collapsed by default, expands smoothly
    const toggle = el.querySelector('.pc-checks__toggle');
    if (toggle) toggle.addEventListener('click', () => {
      const open = toggle.getAttribute('aria-expanded') !== 'true';
      toggle.setAttribute('aria-expanded', String(open));
      el.querySelector('.pc-checks__panel').dataset.open = String(open);
    });
    return el;
  }

  function restart() {
    state.symptom = state.symptomLabel = null;
    state.tone = 'neutral';
    state.answers = {};
    resetOutcome();
    try { sessionStorage.removeItem(STORE); } catch (e) { /* ignore */ }
    save();
    cards.forEach((c) => c.classList.remove('is-chosen'));
    setTone('neutral');
    view = { step: 'symptom' };
    show(symStep, 'back');
  }

  /* ---------- Back ---------- */
  backBtn.addEventListener('click', () => {
    if (busy) return;
    if (view.step === 'result') goQuestion(SYMPTOMS[state.symptom].questions.length - 1, 'back');
    else if (view.step === 'q' && view.i > 0) goQuestion(view.i - 1, 'back');
    else if (view.step === 'q') {
      view = { step: 'symptom' };
      show(symStep, 'back');
      const chosen = cards.find((c) => c.classList.contains('is-chosen'));
      if (chosen) chosen.focus({ preventScroll: true });
    }
  });

  /* ---------- Phones: the floating booking pill steps aside while the result buttons are visible ---------- */
  // plain scroll/resize check (rAF-throttled): works everywhere, including in-app browsers
  let watchFn = null;
  function watchResultActions(stepEl) {
    if (watchFn) {
      window.removeEventListener('scroll', watchFn);
      window.removeEventListener('resize', watchFn);
      watchFn = null;
    }
    if (bar) bar.classList.remove('is-yielding');
    const actions = stepEl.querySelector('.pc-actions');
    if (!actions || !bar) return;
    let ticking = false;
    const check = () => {
      ticking = false;
      const r = actions.getBoundingClientRect();
      bar.classList.toggle('is-yielding', r.bottom > 0 && r.top < window.innerHeight);
    };
    watchFn = () => { if (!ticking) { ticking = true; requestAnimationFrame(check); } };
    window.addEventListener('scroll', watchFn, { passive: true });
    window.addEventListener('resize', watchFn);
    watchFn();
  }

  /* ---------- Rows stagger in the first time the list scrolls into view ---------- */
  const rowList = symStep.querySelector('.pc-rows');
  if (rowList && !reduce.matches) {
    rowList.classList.add('is-pending');
    let ticking = false;
    const reveal = () => {
      window.removeEventListener('scroll', onScroll);
      rowList.classList.add('is-in');
      rowList.classList.remove('is-pending');
    };
    const check = () => {
      ticking = false;
      const r = rowList.getBoundingClientRect();
      // early (top of the list 90% down the viewport), and also when it's already been scrolled
      // past, so a fast scroll or a jump never leaves the list hidden
      if (r.top < window.innerHeight * 0.9) reveal();
    };
    function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(check); } }
    window.addEventListener('scroll', onScroll, { passive: true });
    rowList.addEventListener('focusin', reveal, { once: true });   // keyboard users never wait
    check();
  }

  /* ---------- Restore a finished result after a reload (same tab only) ---------- */
  try {
    const saved = JSON.parse(sessionStorage.getItem(STORE) || 'null');
    const sym = saved && SYMPTOMS[saved.symptom];
    if (saved && saved.completed && sym && sym.questions.every((q) => saved.answers[q.id])) {
      Object.assign(state, saved);
      cards.forEach((c) => c.classList.toggle('is-chosen', c.dataset.symptom === saved.symptom));
      setTone(state.tone);
      goResult('fwd', { focus: false });
      return;
    }
  } catch (e) { /* ignore broken storage */ }

  setProgress();
})();
