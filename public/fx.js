// Small interaction effects. Each one only changes how a control looks and feels, never what it does,
// except holdButton, which asks for a longer press before running its action.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const fine = matchMedia('(hover: hover) and (pointer: fine)');
const clamp = (v, max) => Math.max(-max, Math.min(max, v));

// Magnetic button: main buttons lean a few pixels toward the mouse.
export function magnetic(selector) {
  let held = null;
  const release = () => {
    if (held) held.style.translate = '';
    held = null;
  };
  document.addEventListener('pointermove', (e) => {
    if (!fine.matches || still.matches) return release();
    const el = e.target.closest?.(selector);
    if (el !== held) release();
    if (!el || el.disabled) return;
    held = el;
    // Measure from where the button rests, not from where it has already moved to.
    const box = el.getBoundingClientRect();
    const [ox = 0, oy = 0] = el.style.translate.split(' ').map(parseFloat);
    const x = clamp((e.clientX - (box.left - ox + box.width / 2)) * 0.12, 6);
    const y = clamp((e.clientY - (box.top - (oy || 0) + box.height / 2)) * 0.25, 4);
    el.style.translate = `${x}px ${y}px`;
  });
  document.documentElement.addEventListener('pointerleave', release);
}

// Tap pill glide: one highlight that slides to the chosen tab. Returns a function that moves it.
export function pill(nav) {
  const mark = nav.appendChild(document.createElement('span'));
  mark.className = 'pill';
  mark.setAttribute('aria-hidden', 'true');
  const move = () => {
    const tab = nav.querySelector('[aria-selected=true]:not([hidden])');
    if (!tab) return;
    const phone = document.documentElement.dataset.layout === 'phone';
    const width = phone ? Math.min(56, tab.offsetWidth - 8) : tab.offsetWidth;
    const height = phone ? 30 : 32;
    const top = tab.offsetTop + (phone ? 5 : (tab.offsetHeight - height) / 2);
    mark.style.width = `${width}px`;
    mark.style.height = `${height}px`;
    mark.style.transform = `translate(${tab.offsetLeft + (tab.offsetWidth - width) / 2}px, ${top}px)`;
  };
  new ResizeObserver(move).observe(nav);
  document.fonts?.ready.then(move);
  return move;
}

// Hold to confirm: the button fills while pressed and acts only when full.
// A keyboard or screen reader press (click with detail 0) acts at once, as they cannot hold.
export function holdButton(button, ms, action) {
  let timer;
  const stop = () => {
    clearTimeout(timer);
    button.classList.remove('holding');
  };
  button.style.setProperty('--hold', `${ms}ms`);
  button.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    button.classList.add('holding');
    timer = setTimeout(() => { stop(); action(); }, ms);
  });
  for (const type of ['pointerup', 'pointerleave', 'pointercancel']) button.addEventListener(type, stop);
  button.addEventListener('contextmenu', (e) => e.preventDefault());
  button.addEventListener('click', (e) => e.detail === 0 && action());
}

// Button to progress: the button becomes a filling bar while its request runs.
export async function busy(button, task) {
  if (button.classList.contains('busy')) return undefined;
  button.classList.add('busy');
  button.disabled = true;
  let ok = false;
  try {
    const result = await task();
    ok = true;
    return result;
  } finally {
    if (ok && !still.matches) {
      button.classList.add('done');
      await new Promise((r) => setTimeout(r, 220));
    }
    button.classList.remove('busy', 'done');
    button.disabled = false;
  }
}

// Velocity tilt: the faster the pointer or finger sweeps across, the more the content leans.
export function tilt(area, target) {
  let last;
  let rest;
  area.addEventListener('pointermove', (e) => {
    if (still.matches) return;
    if (last && e.timeStamp > last.t) {
      const speed = (e.clientX - last.x) / (e.timeStamp - last.t);
      const lean = clamp(speed * 3, 4);
      target.style.transform = `perspective(800px) rotateY(${lean}deg) rotate(${lean / 4}deg)`;
    }
    last = { x: e.clientX, t: e.timeStamp };
    clearTimeout(rest);
    rest = setTimeout(() => { target.style.transform = ''; last = null; }, 90);
  });
}

// Grey placeholder lines shown until the real content arrives.
export const skeleton = (...widths) =>
  `<span class="skel" aria-hidden="true">${widths.map((w) => `<i style="width:${w}%"></i>`).join('')}</span>`;

export function handoff(...elements) {
  for (const el of elements) el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 360, easing: 'ease-out' });
}
