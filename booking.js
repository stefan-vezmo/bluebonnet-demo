/* Bluebonnet Heating & Air — Booking (section 3)
   Steps: when (2-hour window) → where (address + ZIP) → who (contact) → confirmation.
   POSTs to /api/book (Vercel serverless function). On a local static server (no /api),
   it falls back to a demo mode that logs the payload and shows the confirmation.

   CONFIG below must match the copy at the top of api/book.js: the server re-checks
   everything (service area, slot format, taken slots, urgency) and never trusts the browser. */
(() => {
  const section = document.getElementById('booking');
  const form = section && section.querySelector('[data-bk-form]');
  if (!form) return;

  /* ---------- Config (must match api/book.js) ---------- */
  const CONFIG = {
    timeZone: 'America/Chicago',          // Dallas
    days: 3,                               // today + the next 2 days
    windows: [                             // 2-hour arrival windows (24h start/end)
      { start: 8, end: 10, label: '8–10 am' },
      { start: 10, end: 12, label: '10–12 pm' },
      { start: 12, end: 14, label: '12–2 pm' },
      { start: 14, end: 16, label: '2–4 pm' },
      { start: 16, end: 18, label: '4–6 pm' }
    ],
    // Dallas 75201–75254 + a few close suburbs
    serviceZips: [
      ...Array.from({ length: 54 }, (_, i) => String(75201 + i)),
      '75001',                    // Addison
      '75006',                    // Carrollton
      '75038', '75039', '75061', '75062', // Irving / Las Colinas
      '75040', '75041',           // Garland
      '75080', '75081'            // Richardson
    ],
    phone: '(214) 555-0187',
    tel: 'tel:+12145550187'
  };
  const SYMPTOM_LABELS = {
    noCooling: 'No cooling', noHeat: 'No heat', noise: 'Strange noise',
    water: 'Water leaking', thermostat: 'Thermostat blank', bill: 'High energy bill'
  };
  const URGENCY_LABELS = { emergency: 'Emergency', soon: 'Soon', routine: 'Routine' };

  /* A slot is "taken" by a fixed hash of its date + start hour: the same slots show as taken
     on every load (and the server agrees), roughly 1 in 4. */
  const isTaken = (dateISO, start) => {
    let h = 5381;
    for (const c of `${dateISO}|${start}`) h = ((h << 5) + h + c.charCodeAt(0)) >>> 0;
    return h % 4 === 0;
  };

  /* ---------- Dallas time helpers ---------- */
  function dallasNow() {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: CONFIG.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date());
    const p = Object.fromEntries(parts.map((x) => [x.type, x.value]));
    return { y: +p.year, m: +p.month, d: +p.day, minutes: (+p.hour % 24) * 60 + +p.minute };
  }
  const dayUTC = (now, offset) => new Date(Date.UTC(now.y, now.m - 1, now.d + offset));
  const isoOf = (date) => date.toISOString().slice(0, 10);
  const fmt = (date, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(date);

  /* ---------- Elements ---------- */
  const card      = section.querySelector('[data-bk-card]');
  const chip      = form.querySelector('[data-bk-chip]');
  const chipSym   = form.querySelector('[data-bk-chip-symptom]');
  const chipBadge = form.querySelector('[data-bk-chip-badge]');
  const selectWrap = form.querySelector('[data-bk-select-wrap]');
  const select    = form.querySelector('#bk-symptom');
  const daysEl    = form.querySelector('[data-bk-days]');
  const slotHint  = form.querySelector('[data-bk-slot-hint]');
  const slotNote  = form.querySelector('[data-bk-slot-note]');
  const steps     = [...form.querySelectorAll('[data-bk-step]')];
  const backBtn   = form.querySelector('[data-bk-back]');
  const countEl   = form.querySelector('[data-bk-count]');
  const subEl     = form.querySelector('[data-bk-sub]');
  const fill      = form.querySelector('[data-bk-fill]');
  const live      = form.querySelector('[data-bk-live]');
  const areaMsg   = form.querySelector('[data-bk-area]');
  const formError = form.querySelector('[data-bk-form-error]');
  const submitBtn = form.querySelector('[data-bk-submit]');
  const bar       = document.querySelector('.action-bar');
  const reduce    = window.matchMedia('(prefers-reduced-motion: reduce)');
  const f = (name) => form.elements[name];

  const STEP_NAMES = ['When', 'Where', 'Who'];
  let step = 1;
  let busy = false;

  /* ---------- Problem context: checker result or a select ---------- */
  function checkerState() {
    const live = window.Bluebonnet && window.Bluebonnet.checker;
    if (live && live.completed && live.symptom) return live;
    try {
      const saved = JSON.parse(sessionStorage.getItem('bluebonnet.checker') || 'null');
      if (saved && saved.completed && saved.symptom) return saved;
    } catch (e) { /* ignore */ }
    return null;
  }

  // what the booking currently knows about the problem
  function problem() {
    const c = checkerState();
    if (c) {
      return {
        source: 'checker',
        symptom: c.symptom,
        answers: Object.fromEntries(Object.entries(c.answers || {}).map(([k, v]) => [k, v && v.value])),
        urgency: c.urgency || 'soon'
      };
    }
    // no checker result: the customer picks a symptom; urgency defaults to "Soon"
    return { source: 'select', symptom: select.value || '', answers: {}, urgency: 'soon' };
  }

  function renderContext() {
    const p = problem();
    const fromChecker = p.source === 'checker';
    chip.hidden = !fromChecker;
    selectWrap.hidden = fromChecker;
    if (fromChecker) {
      chipSym.textContent = SYMPTOM_LABELS[p.symptom] || p.symptom;
      chipBadge.textContent = URGENCY_LABELS[p.urgency];
      chipBadge.className = `bk-badge bk-badge--${p.urgency}`;
      clearError(select);
    }
    renderSlots();
  }

  form.querySelector('[data-bk-change]').addEventListener('click', (e) => {
    e.preventDefault();
    const target = document.getElementById('services');
    scrollToEl(target);
  });
  select.addEventListener('change', () => { clearError(select); renderSlots(); });
  // the checker can finish (or restart) while this section is open
  document.addEventListener('bluebonnet:checker', renderContext);

  /* ---------- Step 1: time slots ---------- */
  function renderSlots() {
    const previous = form.querySelector('input[name="slot"]:checked');
    const keep = previous && previous.value;
    const now = dallasNow();
    const emergency = problem().urgency === 'emergency';
    let fastestMarked = false;
    const html = [];

    for (let i = 0; i < CONFIG.days; i++) {
      const date = dayUTC(now, i);
      const iso = isoOf(date);
      const name = i === 0 ? 'Today' : i === 1 ? 'Tomorrow' : fmt(date, { weekday: 'long' });
      const sub = fmt(date, { weekday: 'short', month: 'short', day: 'numeric' });
      // today: hide windows that have already started
      const windows = CONFIG.windows.filter((w) => i > 0 || w.start * 60 > now.minutes);

      const chips = windows.map((w) => {
        const value = `${iso}|${String(w.start).padStart(2, '0')}-${String(w.end).padStart(2, '0')}`;
        const taken = isTaken(iso, w.start);
        const fastest = emergency && i === 0 && !taken && !fastestMarked;
        if (fastest) fastestMarked = true;
        const id = `bk-slot-${iso}-${w.start}`;
        return `
          <span class="bk-slot${fastest ? ' bk-slot--fastest' : ''}">
            <input type="radio" name="slot" id="${id}" value="${value}" ${taken ? 'disabled' : ''} ${keep === value && !taken ? 'checked' : ''}
              data-label="${name}, ${sub} · ${w.label}">
            <label for="${id}">${fastest ? '<span class="bk-slot__tag">Fastest</span>' : ''}${w.label}${taken ? '<span class="sr-only"> (taken)</span>' : ''}</label>
          </span>`;
      });

      html.push(`
        <fieldset class="bk-day">
          <legend class="bk-day__name">${name} <span>${sub}</span></legend>
          ${chips.length
            ? `<div class="bk-slots">${chips.join('')}</div>`
            : '<p class="bk-day__none">No windows left today.</p>'}
        </fieldset>`);
    }
    daysEl.innerHTML = html.join('');
    slotHint.innerHTML = emergency
      ? (fastestMarked
          ? 'Emergency: the fastest window today is marked. Calling is quickest of all: <a href="' + CONFIG.tel + '">' + CONFIG.phone + '</a>.'
          : 'Emergency: no windows left today. Please call <a href="' + CONFIG.tel + '">' + CONFIG.phone + '</a> and we’ll get someone out.')
      : 'Arrival windows are 2 hours. Pick the one that suits you.';
    daysEl.querySelectorAll('input[name="slot"]').forEach((r) => r.addEventListener('change', () => {
      hideError('bk-slot-err');
      updateSlotNote();
    }));
    updateSlotNote();
  }

  // Emergency + a window that isn't today: a gentle nudge (never blocks)
  function updateSlotNote() {
    const picked = form.querySelector('input[name="slot"]:checked');
    const today = isoOf(dayUTC(dallasNow(), 0));
    slotNote.hidden = !(problem().urgency === 'emergency' && picked && picked.value.slice(0, 10) !== today);
  }

  /* ---------- Step 2: service area ---------- */
  const inArea = (zip) => CONFIG.serviceZips.includes(zip);
  const zipEl = f('zip');
  const step2Next = steps[1].querySelector('[data-bk-next]');
  zipEl.addEventListener('input', () => {
    zipEl.value = zipEl.value.replace(/\D/g, '').slice(0, 5);
    clearError(zipEl);
    const outside = zipEl.value.length === 5 && !inArea(zipEl.value);
    areaMsg.hidden = !outside;
    step2Next.disabled = outside;
    if (outside) zipEl.setAttribute('aria-invalid', 'true');
  });

  /* ---------- Validation ---------- */
  const digits = (s) => String(s || '').replace(/\D/g, '');
  // US mobile: 10 digits (optional leading 1); area code and exchange can't start with 0 or 1
  function usPhone(raw) {
    let d = digits(raw);
    if (d.length === 11 && d[0] === '1') d = d.slice(1);
    return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? d : null;
  }
  const prettyPhone = (d) => `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}`;
  const isEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(s);

  function showError(el, msg) {
    const err = form.querySelector(`#${el.id}-err`);
    el.setAttribute('aria-invalid', 'true');
    if (err) { err.textContent = msg; err.hidden = false; }
  }
  function clearError(el) {
    const err = form.querySelector(`#${el.id}-err`);
    el.removeAttribute('aria-invalid');
    if (err) { err.hidden = true; err.textContent = ''; }
  }
  function hideError(id) { const e = form.querySelector(`#${id}`); if (e) e.hidden = true; }

  function validateStep(n) {
    const bad = [];
    if (n === 1) {
      const p = problem();
      if (!p.symptom) { showError(select, 'Please choose what’s going on.'); bad.push(select); }
      if (!form.querySelector('input[name="slot"]:checked')) {
        const err = form.querySelector('#bk-slot-err');
        err.textContent = 'Please pick an arrival window.';
        err.hidden = false;
        bad.push(daysEl.querySelector('input[name="slot"]:not(:disabled)') || err);
      }
    }
    if (n === 2) {
      const street = f('street');
      if (street.value.trim().length < 5) { showError(street, 'Please enter the street address.'); bad.push(street); }
      if (!/^\d{5}$/.test(zipEl.value)) { showError(zipEl, 'Please enter a 5-digit ZIP.'); bad.push(zipEl); }
      else if (!inArea(zipEl.value)) { areaMsg.hidden = false; bad.push(zipEl); }
    }
    if (n === 3) {
      const name = f('name'), phone = f('phone'), email = f('email');
      if (name.value.trim().length < 2) { showError(name, 'Please enter your full name.'); bad.push(name); }
      if (!usPhone(phone.value)) { showError(phone, 'Please enter a US mobile number, e.g. (214) 555-0123.'); bad.push(phone); }
      if (email.value.trim() && !isEmail(email.value.trim())) { showError(email, 'That email doesn’t look right. You can also leave it empty.'); bad.push(email); }
    }
    if (bad.length && bad[0].focus) bad[0].focus();
    return !bad.length;
  }

  // clear a field's error as soon as it's edited; tidy the phone number on blur
  form.querySelectorAll('.bk-input').forEach((el) => el.addEventListener('input', () => clearError(el)));
  f('phone').addEventListener('blur', (e) => { const d = usPhone(e.target.value); if (d) e.target.value = prettyPhone(d); });

  /* ---------- Step navigation ---------- */
  function setProgress() {
    countEl.textContent = `Step ${step} of 3`;
    subEl.textContent = STEP_NAMES[step - 1];
    fill.style.setProperty('--p', (step / 3).toFixed(4));
    form.dataset.step = String(step);
    live.textContent = `Step ${step} of 3, ${STEP_NAMES[step - 1].toLowerCase()}.`;
  }

  function go(n) {
    if (n === step || busy) return;
    const prev = steps[step - 1];
    const next = steps[n - 1];
    const dir = n > step ? 'fwd' : 'back';
    step = n;
    setProgress();
    const focusNext = () => {
      const h = next.querySelector('.bk-step__title');
      if (h) h.focus({ preventScroll: true });
      keepInView();
    };
    if (reduce.matches) {
      prev.hidden = true; next.hidden = false; focusNext();
      return;
    }
    busy = true;
    prev.dataset.dir = next.dataset.dir = dir;
    prev.classList.add('is-leaving');
    setTimeout(() => {
      prev.hidden = true;
      prev.classList.remove('is-leaving');
      next.hidden = false;
      next.classList.add('is-entering');
      void next.offsetHeight;
      requestAnimationFrame(() => next.classList.remove('is-entering'));
      busy = false;
      focusNext();
    }, 120);
  }

  steps.forEach((s, i) => {
    const btn = s.querySelector('[data-bk-next]');
    if (btn) btn.addEventListener('click', () => { if (validateStep(i + 1)) go(i + 2); });
  });
  backBtn.addEventListener('click', () => { if (step > 1) go(step - 1); });

  /* ---------- Scrolling helpers ---------- */
  function headerOffset() {
    const h = document.querySelector('.site-header__inner');
    return (h ? h.getBoundingClientRect().bottom : 0) + 16;
  }
  function scrollToEl(el) {
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY - headerOffset();
    window.scrollTo({ top, behavior: reduce.matches ? 'auto' : 'smooth' });
  }
  function keepInView() {
    const top = card.getBoundingClientRect().top;
    if (top < headerOffset() || top > window.innerHeight * 0.6) scrollToEl(card);
  }

  // Every "Book a repair" / "Book a technician" on the site lands on the booking heading
  const heading = section.querySelector('.booking__title');
  function goToBooking() {
    scrollToEl(heading);
    heading.focus({ preventScroll: true });
  }
  window.Bluebonnet = window.Bluebonnet || {};
  window.Bluebonnet.goToBooking = goToBooking;
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a[href="#booking"]');
    if (!a || e.defaultPrevented) return;
    e.preventDefault();
    goToBooking();
  });

  /* ---------- Hidden fields ---------- */
  const params = new URLSearchParams(window.location.search);
  f('pageUrl').value = window.location.href;
  ['utm_source', 'utm_medium', 'utm_campaign'].forEach((k) => { f(k).value = (params.get(k) || '').slice(0, 100); });

  /* ---------- Submit ---------- */
  function payload() {
    const p = problem();
    const slot = form.querySelector('input[name="slot"]:checked');
    f('timestamp').value = new Date().toISOString();
    return {
      symptom: p.symptom,
      answers: p.answers,
      source: p.source,
      clientUrgency: p.urgency,               // for the record only; the server recomputes it
      slot: slot ? slot.value : '',
      street: f('street').value.trim(),
      zip: zipEl.value.trim(),
      name: f('name').value.trim(),
      phone: f('phone').value.trim(),
      email: f('email').value.trim(),
      notes: f('notes').value.trim(),
      consent: f('consent').checked,
      tracking: {
        pageUrl: f('pageUrl').value,
        utm_source: f('utm_source').value,
        utm_medium: f('utm_medium').value,
        utm_campaign: f('utm_campaign').value,
        timestamp: f('timestamp').value
      },
      company: f('company').value              // honeypot
    };
  }

  const isLocal = () => window.location.protocol === 'file:' ||
    ['localhost', '127.0.0.1', '0.0.0.0', '[::1]', '::1'].includes(window.location.hostname);

  function setLoading(on) {
    submitBtn.disabled = on;
    submitBtn.classList.toggle('is-loading', on);
    submitBtn.setAttribute('aria-busy', String(on));
    submitBtn.querySelector('.bk-submit__label').textContent = on ? 'Sending…' : 'Book my technician';
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    formError.hidden = true;
    // all three steps must be valid (the first two were checked on Continue, but be safe)
    for (const n of [1, 2]) if (!validateStep(n)) { go(n); return; }
    if (!validateStep(3)) return;

    const data = payload();
    setLoading(true);
    let result = null;
    try {
      const res = await fetch('/api/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(data)
      });
      if (isLocal() && [404, 405, 501].includes(res.status)) throw new Error('no-api');
      const body = await res.json().catch(() => null);
      if (!res.ok || !body || !body.ok) {
        setLoading(false);
        formError.textContent = (body && body.error) || 'Something went wrong. Please try again, or call us at ' + CONFIG.phone + '.';
        formError.hidden = false;
        return;
      }
      result = body.booking;
    } catch (err) {
      if (!isLocal()) {
        setLoading(false);
        formError.textContent = 'We couldn’t send that. Please check your connection and try again, or call us at ' + CONFIG.phone + '.';
        formError.hidden = false;
        return;
      }
      // Demo mode: a local static server has no /api/book
      console.info('%c[Bluebonnet] Demo mode: /api/book isn’t available on this local server, so nothing was sent. On Vercel the real function handles this.', 'color:#5CC8FF');
      console.log('[Bluebonnet] Booking payload:', data);
      result = null;
    }
    showConfirmation(result, data);
  });

  /* ---------- Confirmation ---------- */
  function showConfirmation(server, data) {
    const slot = form.querySelector('input[name="slot"]:checked');
    const urgency = (server && server.urgency) || data.clientUrgency;
    const summary = {
      problem: `${SYMPTOM_LABELS[data.symptom]} · ${URGENCY_LABELS[urgency]}`,
      slot: (server && server.slotLabel) || (slot && slot.dataset.label) || '',
      address: (server && server.address) || `${data.street}, ${data.zip}`
    };
    const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    card.innerHTML = `
      <div class="bk-done">
        <span class="bk-done__icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
        </span>
        <h3 class="bk-done__title" tabindex="-1">You’re booked.</h3>
        <p class="bk-done__lead">Mike will call to confirm within 15 minutes.</p>
        <dl class="bk-summary">
          <div><dt>Problem</dt><dd>${esc(summary.problem)}</dd></div>
          <div><dt>Arrival window</dt><dd>${esc(summary.slot)}</dd></div>
          <div><dt>Address</dt><dd>${esc(summary.address)}</dd></div>
        </dl>
        ${urgency === 'emergency' ? `
        <div class="bk-done__urgent">
          <p>It’s urgent. If anything gets worse, call us right away.</p>
          <a class="btn btn--outline" href="${CONFIG.tel}"><svg class="i" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/></svg>Call ${CONFIG.phone}</a>
        </div>` : ''}
      </div>`;
    const title = card.querySelector('.bk-done__title');
    title.focus({ preventScroll: true });
    keepInView();
  }

  /* ---------- Phones: the floating booking pill hides while this section is on screen ---------- */
  if (bar) {
    let ticking = false;
    const check = () => {
      ticking = false;
      const r = section.getBoundingClientRect();
      bar.classList.toggle('is-booking', r.top < window.innerHeight * 0.85 && r.bottom > 0);
    };
    const onScroll = () => { if (!ticking) { ticking = true; requestAnimationFrame(check); } };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    check();
  }

  /* ---------- Init ---------- */
  setProgress();
  renderContext();
  // windows close as the day goes on: refresh the list every few minutes while on step 1
  setInterval(() => { if (step === 1 && !busy) renderSlots(); }, 5 * 60 * 1000);
})();
