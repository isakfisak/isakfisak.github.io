'use strict';

(() => {
  const key = 'politix.theme.v1';
  const root = document.documentElement;
  const system = matchMedia('(prefers-color-scheme: dark)');
  const choices = ['light', 'dark', 'system'];
  let preference = 'system', problem = '';
  try {
    const saved = localStorage.getItem(key);
    if (saved !== null) {
      if (!choices.includes(saved)) throw new Error('Okänt temaval');
      preference = saved;
    }
  } catch (error) {
    problem = 'Temavalet kunde inte läsas. Enhetens tema används.';
    console.warn(problem, error);
  }

  function applyTheme() {
    const previous = root.dataset.theme;
    root.dataset.theme = preference === 'system' ? (system.matches ? 'dark' : 'light') : preference;
    root.dataset.themePreference = preference;
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      button.disabled = false;
      button.setAttribute('aria-pressed', String(button.dataset.themeChoice === preference));
    });
    const status = document.getElementById('theme-status');
    if (status) status.textContent = problem;
    if (previous && previous !== root.dataset.theme) document.dispatchEvent(new Event('themechange'));
  }

  applyTheme();
  system.addEventListener('change', () => {
    if (preference === 'system') applyTheme();
  });
  document.addEventListener('DOMContentLoaded', () => {
    applyTheme();
    document.querySelectorAll('[data-theme-choice]').forEach(button => {
      button.addEventListener('click', () => {
        preference = button.dataset.themeChoice;
        try {
          localStorage.setItem(key, preference);
          problem = '';
        } catch (error) {
          problem = 'Temat ändrades men kunde inte sparas till nästa besök.';
          console.warn(problem, error);
        }
        applyTheme();
      });
    });
  });
})();

// Decorative brand detail: clicking the pixel flag sets it alight; it burns away and then returns.
document.addEventListener('DOMContentLoaded', () => {
  const button = document.querySelector('.brand-flag-wrap');
  if (!button) return;
  const svg = button.querySelector('.brand-flag');
  const art = svg.querySelector('.brand-flag-art');
  const fire = svg.querySelector('.brand-burn');
  const width = 16, height = 10, tick = 80;
  const char = ['#3a2014', '#24140d'];
  const flame = ['#ffc23a', '#f26b1d', '#c62f1c'];
  // The yellow cloth is the more flammable one: fire races through it, flares tall and is gone in a few frames.
  // The blue cloth catches reluctantly, creeps, and smoulders red before charring.
  const fuels = {
    yellow: { spread: .4, heat: ['#fff4b8', '#ffc23a', '#c62f1c'], flames: 3 },
    blue: { spread: 1.5, heat: ['#ffc23a', '#f26b1d', '#f26b1d', '#c62f1c', '#c62f1c', '#c62f1c'], flames: 2 }
  };
  const isCross = index => { const x = index % width, y = Math.floor(index / width); return x === 5 || x === 6 || y === 4 || y === 5; };
  const cell = (value, max) => Math.min(max, Math.max(0, Math.floor(value)));
  const random = max => Math.floor(Math.random() * max);

  button.addEventListener('click', event => {
    if (button.dataset.burn) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const box = svg.getBoundingClientRect();
    // Keyboard activation has no pointer position, so the fire starts at the fly end.
    const pointer = event.detail > 0 && box.width > 0;
    const ox = pointer ? cell((event.clientX - box.left) / box.width * width, width - 1) : width - 1;
    const oy = pointer ? cell((event.clientY - box.top) / box.height * height, height - 1) : height - 1;
    // Material follows the rendered colour, so the dark theme's inverted flag burns the same way.
    const crossYellow = getComputedStyle(art.querySelector('.brand-flag-cross')).fill === 'rgb(254, 204, 2)';
    const fuel = Array.from({ length: width * height }, (_, index) => fuels[isCross(index) === crossYellow ? 'yellow' : 'blue']);
    // Ignition time = cheapest path from the origin. Fire climbs faster than it spreads sideways or creeps downward,
    // and each step costs the fuel of the cell it enters, so the flames run along yellow before soaking into blue.
    const reach = fuel.map(() => Infinity), done = fuel.map(() => false);
    reach[oy * width + ox] = 0;
    for (let n = 0; n < reach.length; n++) {
      let at = -1;
      reach.forEach((time, index) => { if (!done[index] && (at < 0 || time < reach[at])) at = index; });
      done[at] = true;
      const x = at % width, y = Math.floor(at / width);
      for (const [dx, dy, cost] of [[1, 0, 1.1], [-1, 0, 1.1], [0, -1, .6], [0, 1, 1.8]]) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        reach[next] = Math.min(reach[next], reach[at] + cost * fuel[next].spread * (.7 + Math.random() * .6));
      }
    }
    const lit = reach.map(time => Math.floor(time + Math.random() * 1.5));
    const life = index => fuel[index].heat.length + char.length;
    const last = Math.max(...lit.map((start, index) => start + life(index)));
    let frame = 0, embers = [];
    button.dataset.burn = 'burning';

    const step = () => {
      const cells = new Map(), flames = new Map();
      const paint = (layer, fill, x, y) => layer.set(fill, (layer.get(fill) || '') + `M${x} ${y}h1v1h-1z`);
      lit.forEach((start, index) => {
        const x = index % width, y = Math.floor(index / width), age = frame - start, { heat, flames: tallest } = fuel[index];
        if (age < 0) paint(cells, isCross(index) ? 'var(--flag-cross)' : 'var(--flag-field)', x, y);
        else if (age < heat.length) {
          paint(cells, heat[age], x, y);
          if (!still) for (let up = 1, tall = 1 + random(tallest); up <= tall && y - up >= -5; up++) paint(flames, flame[up - 1], x, y - up);
        } else if (age < life(index)) {
          paint(cells, char[age - heat.length], x, y);
          if (!still && age === heat.length && Math.random() < .3) embers.push({ x, y: y - 1, left: 3 + random(3) });
        }
      });
      embers = embers.filter(ember => ember.left-- > 0 && ember.y >= -7);
      for (const ember of embers) {
        paint(flames, ember.left > 1 ? '#ffc23a' : '#c62f1c', ember.x, ember.y);
        ember.y -= 1;
        if (Math.random() < .3) ember.x = cell(ember.x + (Math.random() < .5 ? -1 : 1), width - 1);
      }
      fire.innerHTML = [cells, flames].flatMap(layer => [...layer].map(([fill, d]) => `<path style="fill:${fill}" d="${d}"/>`)).join('');
      if (frame++ < last || embers.length) setTimeout(step, still ? tick * 1.5 : tick);
      else setTimeout(() => {
        fire.replaceChildren();
        delete button.dataset.burn;
        if (!still) art.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 480, easing: 'steps(6, end)' });
      }, 900);
    };
    step();
  });
});
