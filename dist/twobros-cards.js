/* twobros-cards: reusable, animated Home Assistant cards. No dependencies, no build step. MIT licence. */
(() => {
  const VERSION = '1.5.0';
  const COLORS = { red: '239,68,68', orange: '249,115,22', amber: '234,179,8', green: '34,197,94', teal: '20,184,166', cyan: '6,182,212', blue: '59,130,246', violet: '139,92,246' };
  const color = (c, fallback) => COLORS[c] || (/^\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*$/.test(c || '') ? c : COLORS[fallback]);
  // Names, units and states can come from devices, so everything put into HTML goes through esc().
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
  const GONE = [undefined, 'unavailable', 'unknown'];

  const PANEL = `:host{display:block}
.pn{box-sizing:border-box;padding:16px;border-radius:20px;text-align:left;background:var(--ha-card-background,var(--card-background-color));border:1px solid rgba(127,127,127,.18)}
[data-more]{cursor:pointer}[data-more]:focus-visible{outline:2px solid rgb(59,130,246);outline-offset:2px}`;

  // icons fill the space they are given (a whole box, or a round badge) unless a card sets a size
  const ICONS = '<style>ha-icon{display:inline-block;margin:auto;--mdc-icon-size:100%}</style>';

  class Base extends HTMLElement {
    setConfig(config) {
      this.check(config);
      this._config = config;
      this._seen = null;
      this._draw();
    }
    set hass(hass) {
      this._hass = hass;
      // hass changes on every state change in the house; redraw only for our own entities
      const now = [...this.watch(this._config).filter(Boolean).map(id => hass.states[id]), hass.themes?.darkMode];
      if (this._seen && now.every((s, i) => s === this._seen[i])) return;
      this._seen = now;
      this._draw();
    }
    get hass() { return this._hass; }
    _draw() {
      if (!this._config || !this._hass || this._busy) return;
      if (!this.shadowRoot) {
        this.attachShadow({ mode: 'open' });
        const more = e => {
          const el = e.target.closest?.('[data-more]');
          if (!el || (e.type === 'keydown' && e.key !== 'Enter' && e.key !== ' ')) return;
          e.preventDefault();
          this.fire('hass-more-info', { entityId: el.dataset.more });
        };
        this.shadowRoot.addEventListener('click', more);
        this.shadowRoot.addEventListener('keydown', more);
      }
      this.shadowRoot.innerHTML = ICONS + this.html(this._config);
      this.after?.();
    }
    fire(type, detail) { this.dispatchEvent(new CustomEvent(type, { bubbles: true, composed: true, detail })); }
    state(id) { return this._hass.states[id]?.state; }
    num(id) { return id ? parseFloat(this.state(id)) : NaN; }
    scaled(id) { return this.num(id) * (SCALE[this._hass.states[id]?.attributes?.unit_of_measurement] ?? 1); }
    getCardSize() { return 3; }
    getGridOptions() { return { columns: 12, rows: 'auto' }; }
  }
  const needList = (c, key, fields) => {
    if (!Array.isArray(c?.[key]) || !c[key].length) throw new Error(`"${key}" must be a list with at least one entry`);
    c[key].forEach((i, n) => fields.forEach(f => { if (i?.[f] === undefined) throw new Error(`${key}[${n}] needs "${f}"`); }));
  };
  const needEntity = c => { if (!c?.entity) throw new Error('"entity" is required'); };
  const more = id => `data-more="${esc(id)}" role="button" tabindex="0"`;

  // Sensors report in different units; the cards work in W, kWh, A and V.
  const SCALE = { mW: .001, kW: 1000, MW: 1e6, Wh: .001, MWh: 1000, mA: .001, mV: .001, kV: 1000 };
  const domain = id => id.split('.')[0];
  const sum = list => list.reduce((t, p) => t + (p.change || 0), 0);

  // tap and long press; the click that follows a long press is ignored
  const pressable = (card, tap, hold) => {
    let timer, held = false;
    const root = card.shadowRoot, stop = () => clearTimeout(timer);
    root.addEventListener('pointerdown', e => {
      stop(); held = false;
      if (e.button === 0 && e.target.tagName !== 'INPUT') timer = setTimeout(() => { held = true; hold(); }, 500);
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => card.addEventListener(t, stop));
    root.addEventListener('contextmenu', e => { if (e.target.tagName !== 'INPUT') e.preventDefault(); });
    root.addEventListener('keydown', () => { held = false; });
    root.addEventListener('click', e => { stop(); if (!held) tap(e); held = false; });
  };

  // [[time, watts], ...] as an SVG path in a 300 x 40 box, and the highest value
  const chart = (points, hours) => {
    if (!points || points.length < 2) return null;
    const now = Date.now(), span = hours * 36e5, gap = (hours > 48 ? 36e5 : 3e5) * 2.2;
    const peak = Math.max(...points.map(p => p[1])), top = Math.max(peak, 10);
    let d = '', last = 0;
    for (const [t, w] of points) {
      // no data means offline: break the line instead of drawing across it
      d += (t - last > gap ? 'M' : 'L') + Math.max(0, 300 - (now - t) / span * 300).toFixed(1) + ' ' + (39 - Math.max(0, w) / top * 36).toFixed(1);
      last = t;
    }
    return { d, peak };
  };

  // ---------- Live: a card that also reads recorded statistics, refreshed every 5 minutes ----------
  class Live extends Base {
    setConfig(config) { this._at = 0; this._data = {}; super.setConfig(config); this.reload(); }
    set hass(hass) { super.hass = hass; this.reload(); }
    get hass() { return super.hass; }
    connectedCallback() { clearInterval(this._timer); this._timer = setInterval(() => { this.reload(); this.tick?.(); }, 30000); this.reload(); }
    disconnectedCallback() { clearInterval(this._timer); }
    async reload() {
      const c = this._config;
      if (!c || !this.isConnected || !this._hass?.callWS || Date.now() - this._at < 3e5) return;
      const jobs = this.jobs(c);
      if (!jobs.length) return;
      this._at = Date.now();
      // one failing query must not hide the others, and keeps its last value
      const done = await Promise.allSettled(jobs.map(j => j()));
      if (c !== this._config) return;
      this._data = Object.assign({}, this._data, ...done.map(r => r.value));
      this._draw();
    }
    async stats(id, start, period, type, end) {
      const r = await this._hass.callWS({ type: 'recorder/statistics_during_period', start_time: start.toISOString(), ...(end ? { end_time: end.toISOString() } : {}),
        statistic_ids: [id], period, types: [type], units: { power: 'W', energy: 'kWh' } });
      return r[id] || [];
    }
    // the highest value of each step, so that short runs stay visible
    async watts(id, hours) {
      const list = await this.stats(id, new Date(Date.now() - hours * 36e5), hours > 48 ? 'hour' : '5minute', 'max');
      return { watts: list.filter(p => p.max !== null && p.max !== undefined).map(p => [new Date(p.start).getTime(), p.max]) };
    }
    get lang() { return this._hass.locale?.language || this._hass.language || 'en'; }
  }
  const checkHours = c => { if (c.hours !== undefined && !(Number(c.hours) >= 1 && Number(c.hours) <= 720)) throw new Error('"hours" must be between 1 and 720'); };

  // ---------- readings: grid of live values, with yesterday underneath when "previous" is set ----------
  class Readings extends Base {
    check(c) { needList(c, 'items', ['entity', 'name']); }
    watch(c) { return [...c.items.flatMap(i => [i.entity, i.previous]), c.fallback?.entity]; }
    html(c) {
      const size = Number(c.icon_size) > 0 ? `;--mdc-icon-size:${Number(c.icon_size)}px` : '';
      const cell = i => {
        const x = this.num(i.entity), p = this.num(i.previous), d = i.digits || 0;
        const unit = i.unit ?? this._hass.states[i.entity]?.attributes?.unit_of_measurement ?? '';
        return `<div class="c" ${more(i.entity)}><ha-icon icon="${esc(i.icon || 'mdi:gauge')}" style="color:rgb(${color(i.color, 'blue')})${size}"></ha-icon>
          <b>${isNaN(x) ? '—' : x.toFixed(d)}<small> ${esc(unit)}</small></b><span>${esc(i.name)}</span>${isNaN(p) ? '' : `<span class="y">${esc(c.previous_text || 'yesterday')} ${p.toFixed(d)}</span>`}</div>`;
      };
      const live = c.items.filter(i => !isNaN(this.num(i.entity)));
      const f = c.fallback;
      const body = live.length ? `<div class="g">${live.map(cell).join('')}</div>`
        : `<div class="none">${esc(c.paused_text || 'Not reporting')}</div>${f && !isNaN(this.num(f.entity)) ? `<div class="g">${cell(f)}</div>` : ''}`;
      return `<style>${PANEL}
.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(86px,1fr));gap:8px}
.c{display:flex;flex-direction:column;align-items:center;gap:3px;padding:11px 4px;border-radius:14px;background:rgba(127,127,127,.1);text-align:center}
.c b{font-size:18px;font-variant-numeric:tabular-nums}.c small{font-size:11px;font-weight:400;opacity:.6}.c span{font-size:11px;opacity:.65}.c .y{font-size:10px}
.none{font-size:13px;opacity:.65;text-align:center;padding:6px 0 10px}</style><div class="pn">${body}</div>`;
    }
    static getStubConfig(hass) {
      const ids = Object.keys(hass.states).filter(id => id.startsWith('sensor.') && !isNaN(parseFloat(hass.states[id].state))).slice(0, 3);
      return { items: (ids.length ? ids : ['sensor.example']).map(entity => ({ entity, name: hass.states[entity]?.attributes?.friendly_name || entity })) };
    }
  }

  // ---------- rings: gauges, amber from warn, red and pulsing from crit ----------
  class Rings extends Base {
    check(c) { needList(c, 'items', ['entity', 'name', 'max']); }
    watch(c) { return c.items.map(i => i.entity); }
    html(c) {
      const cells = c.items.map(i => {
        const x = this.num(i.entity), ok = !isNaN(x), pct = ok ? Math.max(0, Math.min(100, x / Number(i.max) * 100)) : 0;
        const bad = ok && x >= (i.crit ?? Infinity), col = bad ? '#ef4444' : ok && x >= (i.warn ?? Infinity) ? '#f59e0b' : '#22c55e';
        const unit = i.unit ?? this._hass.states[i.entity]?.attributes?.unit_of_measurement ?? '';
        return `<div class="c" ${more(i.entity)}><div class="r ${bad ? 'bad' : ''}" style="background:conic-gradient(${col} ${pct}%,rgba(127,127,127,.18) 0)"><div>${ok ? x.toFixed(i.digits || 0) : '—'}<small>${esc(unit)}</small></div></div><span>${esc(i.name)}</span></div>`;
      }).join('');
      return `<style>${PANEL}
.g{display:flex;flex-wrap:wrap;justify-content:space-around;gap:12px}.c{display:flex;flex-direction:column;align-items:center;gap:6px;font-size:12px}
.r{width:78px;height:78px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.r>div{width:62px;height:62px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:19px;font-weight:600;background:var(--card-background-color)}
small{font-size:10px;opacity:.6;margin-left:1px}.bad{animation:p 1.6s ease-out infinite}
@keyframes p{from{box-shadow:0 0 0 0 rgba(239,68,68,.7)}to{box-shadow:0 0 0 10px rgba(239,68,68,0)}}
@media (prefers-reduced-motion:reduce){.bad{animation:none}}</style><div class="pn"><div class="g">${cells}</div></div>`;
    }
    static getStubConfig() { return { items: [{ entity: 'sensor.example', name: 'Example', max: 100, warn: 70, crit: 90 }] }; }
  }

  // ---------- timeline: a daily schedule, the current step pulses ----------
  class Timeline extends Base {
    check(c) {
      needList(c, 'steps', ['time', 'label']);
      c.steps.forEach((s, n) => { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(s.time)) throw new Error(`steps[${n}].time must be text like "06:30", in quotes`); });
    }
    watch() { return []; }
    connectedCallback() { this._timer = setInterval(() => this._draw(), 30000); this._draw(); }
    disconnectedCallback() { clearInterval(this._timer); }
    html(c) {
      const d = new Date(), now = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
      const steps = [...c.steps].sort((a, b) => a.time.localeCompare(b.time));
      let cur = -1;
      steps.forEach((s, i) => { if (now >= s.time) cur = i; });
      const early = cur < 0;
      if (early) cur = steps.length - 1; // before the first step, last night's step still runs
      const col = color(c.color, 'blue');
      return `<style>${PANEL}
.s{position:relative;display:flex;gap:12px;align-items:center;padding:7px 0;opacity:.45}.s.done{opacity:.75}.s.cur{opacity:1}
.s:not(:last-child)::after{content:"";position:absolute;left:17px;top:43px;height:14px;width:2px;background:rgba(127,127,127,.35)}
.d{width:36px;height:36px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(127,127,127,.18)}.d ha-icon{--mdc-icon-size:24px}
b{display:block;font-size:14px}span{display:block;font-size:11px;opacity:.7}
.cur .d{background:rgb(${col});color:#fff;animation:p 1.8s ease-out infinite}
@keyframes p{from{box-shadow:0 0 0 0 rgba(${col},.7)}to{box-shadow:0 0 0 11px rgba(${col},0)}}
@media (prefers-reduced-motion:reduce){.cur .d{animation:none}}</style><div class="pn">${steps.map((s, i) =>
        `<div class="s ${i === cur ? 'cur' : !early && i < cur ? 'done' : ''}"><div class="d"><ha-icon icon="${esc(s.icon || 'mdi:clock-outline')}"></ha-icon></div><div><b>${esc(s.time)}</b><span>${esc(s.label)}</span></div></div>`).join('')}</div>`;
    }
    static getStubConfig() { return { steps: [{ time: '06:00', label: 'Morning', icon: 'mdi:weather-sunset-up' }, { time: '18:00', label: 'Evening', icon: 'mdi:weather-night' }] }; }
  }

  // ---------- tile: one switchable device; motion means it is doing something ----------
  const KINDS = ['fan', 'air', 'heat', 'coil', 'water', 'flow', 'frost', 'screen', 'plug', 'rain', 'steady']; // steady: lit, no animation
  const TILE_CSS = `:host{display:block;height:100%}.t{cursor:pointer;-webkit-tap-highlight-color:transparent;touch-action:manipulation;user-select:none;-webkit-user-select:none}.t:focus-visible{outline:2px solid rgb(var(--c));outline-offset:2px}
.t{position:relative;overflow:hidden;box-sizing:border-box;height:100%;min-height:104px;padding:12px;border-radius:20px;text-align:left;
  display:flex;flex-direction:column;justify-content:space-between;gap:8px;
  background:var(--ha-card-background,var(--card-background-color));border:1px solid rgba(127,127,127,.18);transition:border-color .4s,transform .15s}
.t:active{transform:scale(.97)}
.t.on{border-color:rgba(var(--c),.55);background:linear-gradient(150deg,rgba(var(--c),.30),rgba(var(--c),.06) 70%),var(--ha-card-background,var(--card-background-color))}
.t.warn{border-color:rgba(239,68,68,.7);background:linear-gradient(150deg,rgba(239,68,68,.26),rgba(239,68,68,.05)),var(--ha-card-background,var(--card-background-color));animation:warn 1.6s ease-in-out infinite}
.t.na{border-style:dashed;opacity:.5;background:repeating-linear-gradient(135deg,rgba(127,127,127,.10) 0 8px,transparent 8px 16px)}
.ic{position:relative;z-index:1;width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(127,127,127,.16);color:var(--secondary-text-color,#8b90a0);transition:background .4s,color .4s}
.on .ic{background:rgb(var(--c));color:#fff;box-shadow:0 0 18px rgba(var(--c),.65)}
.warn .ic{background:#ef4444;color:#fff}
.tx{position:relative;z-index:1;min-width:0}
.nm{font-size:13px;font-weight:600;line-height:1.2;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.st{font-size:11px;opacity:.65;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.sw{position:absolute;z-index:1;top:14px;right:12px;width:26px;height:15px;border-radius:8px;background:rgba(127,127,127,.3);transition:background .3s}
.sw::after{content:"";position:absolute;top:2px;left:2px;width:11px;height:11px;border-radius:50%;background:#fff;transition:left .3s cubic-bezier(.5,1.8,.5,1)}
.on .sw{background:rgb(var(--c))}.on .sw::after{left:13px}
.nosw .sw{display:none}.compact .nm{font-size:11px}.compact{padding:8px;align-items:center;text-align:center}.compact .sw{display:none}.compact .tx{width:100%}
.fx{position:absolute;inset:0;pointer-events:none}
.fx i{position:absolute;display:block}
@keyframes warn{50%{border-color:rgba(239,68,68,.2)}}
@keyframes spin{to{transform:rotate(360deg)}}

/* fans */
.on.fan .ic ha-icon{animation:spin var(--spd,1.1s) linear infinite}
.on.fan .fx i{right:-30px;width:90px;height:2px;border-radius:2px;background:linear-gradient(90deg,transparent,rgba(var(--c),.8),transparent);animation:wind 1.6s linear infinite}
.on.fan .fx i:nth-child(1){top:38%}.on.fan .fx i:nth-child(2){top:56%;animation-delay:-.6s}.on.fan .fx i:nth-child(3){top:74%;animation-delay:-1.1s}
@keyframes wind{from{transform:translateX(60px);opacity:0}30%{opacity:1}to{transform:translateX(-190px);opacity:0}}

/* air purifiers: clean air rings */
.on.air .fx i{left:12px;top:12px;width:40px;height:40px;box-sizing:border-box;border-radius:50%;border:2px solid rgb(var(--c));animation:ring 3s ease-out infinite}
.on.air .fx i:nth-child(2){animation-delay:-1s}.on.air .fx i:nth-child(3){animation-delay:-2s}
@keyframes ring{from{transform:scale(1);opacity:.7}to{transform:scale(3.4);opacity:0}}

/* geysers: bubbles rising in hot water */
.on.heat .fx{background:linear-gradient(0deg,rgba(var(--c),.35),transparent 60%);animation:glow 2.4s ease-in-out infinite}
.on.heat .fx i{bottom:-10px;width:8px;height:8px;border-radius:50%;background:rgba(255,200,150,.75);animation:rise 2.6s ease-in infinite}
.on.heat .fx i:nth-child(1){left:30%}.on.heat .fx i:nth-child(2){left:52%;width:5px;height:5px;animation-delay:-.8s}.on.heat .fx i:nth-child(3){left:72%;animation-delay:-1.7s}
@keyframes glow{50%{opacity:.55}}
@keyframes rise{from{transform:translateY(0);opacity:0}20%{opacity:1}to{transform:translateY(-95px) translateX(8px);opacity:0}}

/* induction: glowing coil, only while it draws power */
.on.coil .fx i{left:2px;top:2px;width:60px;height:60px;box-sizing:border-box;border-radius:50%;border:3px solid rgb(var(--c));animation:coil 2s ease-out infinite}
.on.coil .fx i:nth-child(2){animation-delay:-.66s}.on.coil .fx i:nth-child(3){animation-delay:-1.33s}
.on.coil .fx{background:radial-gradient(circle at 32px 32px,rgba(var(--c),.5),transparent 65%);animation:glow 1.6s ease-in-out infinite}
@keyframes coil{from{transform:scale(.4);opacity:1}to{transform:scale(2.4);opacity:0}}
.on.idle .fx{display:none}
.on.alert .ic{animation:beat 1.4s ease-in-out infinite}

/* water: rolling wave */
.on.water .fx i{left:calc(50% - 350px);width:700px;height:700px;top:66%;border-radius:43%;background:rgba(var(--c),.24);animation:spin 7s linear infinite}
.on.water .fx i:nth-child(2){top:72%;border-radius:40%;animation-duration:11s}.on.water .fx i:nth-child(3){display:none}

/* grid input / house supply: current flowing in */
.on.flow .fx i{left:0;right:0;bottom:0;height:3px;background:repeating-linear-gradient(90deg,rgb(var(--c)) 0 10px,transparent 10px 20px);animation:flow .7s linear infinite}
.on.flow .fx i:nth-child(n+2){display:none}
.on.flow .ic{animation:beat 1.4s ease-in-out infinite}
@keyframes flow{from{background-position:0 0}to{background-position:20px 0}}
@keyframes beat{50%{box-shadow:0 0 4px rgba(var(--c),.3)}}

/* fridges: falling frost */
.on.frost .fx i{top:-8px;width:5px;height:5px;border-radius:50%;background:#e0f2fe;box-shadow:0 0 6px #bae6fd;animation:snow 4s linear infinite}
.on.frost .fx i:nth-child(1){left:42%}.on.frost .fx i:nth-child(2){left:62%;animation-delay:-1.4s}.on.frost .fx i:nth-child(3){left:82%;animation-delay:-2.7s}
@keyframes snow{from{transform:translate(0,0);opacity:0}15%{opacity:.9}to{transform:translate(-14px,115px);opacity:0}}

/* TV: screen light */
.on.screen .fx{background:linear-gradient(110deg,transparent 30%,rgba(var(--c),.35),rgba(236,72,153,.25),transparent 75%);background-size:250% 100%;animation:sweep 4s ease-in-out infinite alternate}
@keyframes sweep{from{background-position:100% 0}to{background-position:0 0}}

/* plugs and relays: live pulse */
.on.plug .ic::after{content:"";position:absolute;inset:-5px;border-radius:50%;border:2px solid rgba(var(--c),.8);animation:ring2 1.8s ease-out infinite}
@keyframes ring2{from{transform:scale(.85);opacity:1}to{transform:scale(1.5);opacity:0}}

/* rainy day */
.on.rain .fx{background-image:radial-gradient(1px 8px at 20% 30%,#bfe0ffcc 60%,transparent),radial-gradient(1px 10px at 70% 60%,#bfe0ff99 60%,transparent),radial-gradient(1px 6px at 45% 80%,#bfe0ff77 60%,transparent);background-size:37px 50px,53px 70px,29px 40px;animation:rain .7s linear infinite}
@keyframes rain{to{background-position:0 50px,0 70px,0 40px}}

/* light theme: pale snow, rain and bubbles would vanish on white, so they take the tile's colour */
.light.on.frost .fx i{background:rgba(var(--c),.75);box-shadow:none}
.light.on.heat .fx i{background:rgba(var(--c),.6)}
.light.on.rain .fx{background-image:radial-gradient(1px 8px at 20% 30%,rgba(var(--c),.8) 60%,transparent),radial-gradient(1px 10px at 70% 60%,rgba(var(--c),.6) 60%,transparent),radial-gradient(1px 6px at 45% 80%,rgba(var(--c),.5) 60%,transparent)}

/* watts line, behind the text on a tile */
.ln{display:block;width:100%;height:40px}.ln path{fill:none;stroke:rgb(var(--c));stroke-width:1.6;stroke-linejoin:round;vector-effect:non-scaling-stroke}
.t>.ln{position:absolute;left:0;bottom:0;height:45%;opacity:.3;pointer-events:none}

@media (prefers-reduced-motion:reduce){.t,.t *,.t *::after{animation:none!important}}`;
  class Tile extends Live {
    check(c) {
      needEntity(c);
      checkHours(c);
      if (c.graph && !c.power) throw new Error('"graph" needs a "power" sensor');
      if (c.kind && !KINDS.includes(c.kind)) throw new Error(`"kind" must be one of: ${KINDS.join(', ')}`);
    }
    watch(c) { return [c.entity, c.power]; }
    jobs(c) { return c.graph ? [() => this.watts(c.power, Number(c.hours) || 24)] : []; }
    html(c) {
      const e = this._hass.states[c.entity], s = e?.state;
      // a button that was never pressed says "unknown"; it is ready, not offline
      const ready = s === 'unknown' && (c.unknown_is_off || /^(button|input_button|scene)\./.test(c.entity));
      const na = GONE.includes(s) && !ready;
      const on = !na && [].concat(c.on_state ?? 'on').map(String).includes(s);
      const w = this.scaled(c.power), idle = on && c.idle_below !== undefined && w < c.idle_below, pct = e?.attributes?.percentage;
      const cls = na ? 'na' : on ? (idle ? 'on idle' : 'on') : c.warn_off ? 'warn' : 'off';
      let text = na ? (c.offline_text || 'Offline') : on ? (idle ? c.idle_text || 'Idle' : c.on_text || 'On') : c.off_text || 'Off';
      if (on && !isNaN(w)) text += ' · ' + Math.round(w) + ' W';
      if (on && pct) text += ' · ' + Math.round(pct) + '%';
      const name = c.name || e?.attributes?.friendly_name || c.entity, tap = c.tap_action?.action || 'toggle';
      const line = c.graph && chart(this._data.watts, Number(c.hours) || 24);
      return `<style>${TILE_CSS}</style>
<div class="t ${cls} ${this._hass.themes?.darkMode === false ? 'light' : ''} ${c.kind || 'plug'} ${c.compact ? 'compact' : ''} ${tap === 'toggle' && !c.hide_switch ? '' : 'nosw'}" role="button" tabindex="0" aria-label="${esc(name + ', ' + text)}" style="--c:${color(c.color, 'green')};--spd:${pct ? (2.4 - pct / 50).toFixed(2) : 1.1}s">
<div class="fx"><i></i><i></i><i></i></div>${line ? `<svg class="ln" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true"><path d="${line.d}"/></svg>` : ''}<div class="sw"></div>
<div class="ic"><ha-icon icon="${esc((!on && !na && c.icon_off) || c.icon || 'mdi:power-socket')}"></ha-icon></div>
<div class="tx"><div class="nm">${esc(name)}</div><div class="st">${esc(text)}</div></div></div>`;
    }
    after() {
      if (this._wired) return;
      this._wired = true;
      // Home Assistant runs the action itself, so confirmation, navigate and perform-action all work
      const act = action => {
        const c = this._config;
        // with a graph, a long press opens the watts it is drawn from
        const entity = action === 'hold' && c.graph && !c.hold_action ? c.power : c.entity;
        this.fire('hass-action', { action, config: { entity, tap_action: c.tap_action || { action: 'toggle' }, hold_action: c.hold_action || { action: 'more-info' } } });
      };
      pressable(this, () => act('tap'), () => act('hold'));
      this.shadowRoot.addEventListener('keydown', e => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); act('tap'); } });
    }
    getCardSize() { return 2; }
    getGridOptions() { return { columns: 6, rows: 2, min_columns: 3 }; }
    static getStubConfig(hass) { return { entity: Object.keys(hass.states).find(id => id.startsWith('switch.')) || 'switch.example', kind: 'plug' }; }
    static getConfigForm() {
      return { schema: [
        { name: 'entity', required: true, selector: { entity: {} } }, { name: 'name', selector: { text: {} } },
        { name: 'kind', selector: { select: { options: KINDS, mode: 'dropdown' } } }, { name: 'icon', selector: { icon: {} } },
        { name: 'color', selector: { select: { options: Object.keys(COLORS), mode: 'dropdown', custom_value: true } } },
        { name: 'power', selector: { entity: { filter: { domain: 'sensor', device_class: 'power' } } } },
        { name: 'graph', selector: { boolean: {} } },
        { name: 'on_text', selector: { text: {} } }, { name: 'off_text', selector: { text: {} } }, { name: 'warn_off', selector: { boolean: {} } }] };
    }
  }

  // ---------- plug: a smart plug with watts, history line, energy, cost, timer and extra buttons ----------
  const PLUG_CSS = `.t.pg{cursor:default;height:auto;min-height:0;justify-content:flex-start;padding:14px;-webkit-touch-callout:none}.t.pg:active{transform:none}
.pg>*{position:relative;z-index:1}.pg>.fx{position:absolute;z-index:0}
button{font:inherit;color:inherit;text-align:left;border:0;background:none;padding:0;margin:0;cursor:pointer}button:focus-visible,input:focus-visible{outline:2px solid rgb(var(--c));outline-offset:2px;border-radius:10px}
.top{display:flex;align-items:center;gap:10px;width:100%}.top .tx{flex:1}.top .nm,.top .st{display:block}.top .nm{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.w{font-size:24px;font-weight:700;white-space:nowrap;font-variant-numeric:tabular-nums}.w small{font-size:12px;font-weight:400;opacity:.55}
.nums{display:grid;grid-template-columns:1fr 1fr;gap:6px}.nums div{padding:6px 9px;border-radius:11px;background:rgba(127,127,127,.13)}
.nums b{display:block;font-size:14px;font-variant-numeric:tabular-nums}.nums span{font-size:10px;opacity:.65}
.meta{font-size:11px;opacity:.65;line-height:1.45}em{font-style:normal;font-weight:700}
.gr{display:block;width:100%}.gr>span{display:flex;justify-content:space-between;font-size:10px;opacity:.65;margin-top:2px}
.chips,.tm{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.chip{font-size:12px;border:1px solid rgba(127,127,127,.25);background:rgba(127,127,127,.14);border-radius:10px;padding:6px 10px}
.chip.lit{background:rgba(var(--c),.35);border-color:rgb(var(--c))}.chip.bad{background:rgba(239,68,68,.3);border-color:#ef4444}
.chip.pw{margin-left:auto;min-width:64px;text-align:center;font-weight:700}.on .chip.pw{background:rgb(var(--c));border-color:rgb(var(--c));color:#fff}
.tm{font-size:12px}.tm input{box-sizing:border-box;width:72px;font:inherit;font-size:16px;color:inherit;padding:5px 8px;border-radius:10px;border:1px solid rgba(127,127,127,.4);background:rgba(127,127,127,.14);user-select:text;-webkit-user-select:text}
.bar{height:3px;border-radius:2px;background:rgba(127,127,127,.18)}.bar i{display:block;height:100%;border-radius:2px;background:rgb(var(--c))}`;
  const SWITCHES = ['switch', 'input_boolean', 'light', 'fan'];
  class Plug extends Live {
    check(c) {
      if (!c?.entity && !c?.power) throw new Error('"entity" (a switch) or "power" (a sensor) is required');
      if (c.kind && !KINDS.includes(c.kind)) throw new Error(`"kind" must be one of: ${KINDS.join(', ')}`);
      if (c.currency && !/^[A-Z]{3}$/.test(c.currency)) throw new Error('"currency" must be a three-letter code such as EUR');
      if (c.price !== undefined && !(Number(c.price) >= 0)) throw new Error('"price" must be a number');
      if (c.timer && !(c.entity && /^(number|input_number)\./.test(c.timer.minutes_entity || ''))) throw new Error('"timer" needs "entity" and a number in "timer.minutes_entity"');
      if (c.chips) needList(c, 'chips', ['entity']);
      checkHours(c);
    }
    watch(c) {
      return [c.entity, c.power, c.voltage, c.current, c.energy_today, c.energy_month, c.energy_total, c.cost_today, c.cost_month, c.cost_total,
        c.timer?.minutes_entity, c.timer?.ends, c.timer?.enable, ...(c.chips || []).map(i => i.entity)];
    }
    jobs(c) {
      const jobs = [], day = new Date(), total = c.energy_total;
      day.setHours(0, 0, 0, 0);
      if (c.power && c.graph !== false) jobs.push(() => this.watts(c.power, Number(c.hours) || 24));
      if (total && !(c.energy_today && c.energy_month)) jobs.push(async () => {
        const month = new Date(day); month.setDate(1);
        // daily statistics lag behind, so add today's to the days before it
        const [now, before] = await Promise.all([this.stats(total, day, '5minute', 'change'), month < day ? this.stats(total, month, 'day', 'change', day) : []]);
        return now.length || before.length ? { today: sum(now), month: sum(before) + sum(now) } : {};
      });
      if (c.total_from && !total) jobs.push(async () => {
        const all = await this.stats(c.total_from, new Date(2000, 0, 1), 'month', 'change');
        return all.length ? { total: sum(all), from: new Date(all[0].start).getTime() } : {};
      });
      return jobs;
    }
    tick() { if (this._shown !== undefined && this.body(this._config) !== this._shown) this._draw(); }
    _draw() { if (this.shadowRoot?.activeElement?.tagName !== 'INPUT') super._draw(); } // never pull the field from under the typing
    money(sensor, units) {
      const c = this._config, x = sensor && !isNaN(this.num(sensor)) ? this.num(sensor) : c.price === undefined ? NaN : units * Number(c.price);
      if (isNaN(x)) return '';
      const currency = c.currency || this._hass.config?.currency, digits = Math.abs(x) < 10 ? 2 : 0;
      try { return ' · ' + new Intl.NumberFormat(this.lang, { ...(currency ? { style: 'currency', currency } : {}), minimumFractionDigits: 0, maximumFractionDigits: digits }).format(x); } catch { return ' · ' + x.toFixed(digits); }
    }
    units(x) { return isNaN(x) ? '—' : x.toLocaleString(this.lang, { maximumFractionDigits: x < 10 ? 2 : x < 100 ? 1 : 0 }); }
    left(c, on) {
      const t = c.timer;
      if (!t || !on) return '';
      if (!t.ends) return t.enable && this.state(t.enable) === 'on' && !isNaN(this.num(t.minutes_entity)) ? Math.round(this.num(t.minutes_entity)) + ' min timer' : '';
      const ms = new Date(this.state(t.ends)).getTime() - Date.now();
      return ms > 0 ? Math.ceil(ms / 60000) + ' min left' : '';
    }
    chip(i, n) {
      const e = this._hass.states[i.entity], s = e?.state;
      if (GONE.includes(s)) return '';
      const sw = SWITCHES.includes(domain(i.entity)), fixed = sw && this._config.view_only, alert = i.alert_state !== undefined && [].concat(i.alert_state).map(String).includes(s);
      const unit = e.attributes?.unit_of_measurement;
      const text = this._hass.formatEntityState?.(e) ?? s + (unit ? ' ' + unit : '');
      const cls = `chip ${alert ? 'bad' : sw && s === 'on' ? 'lit' : ''}`, label = esc(i.name || e.attributes?.friendly_name || i.entity) + ' ' + esc(text);
      return fixed ? `<span class="${cls}">${label}</span>` : `<button class="${cls}" data-act="chip" data-n="${n}"${sw ? ` aria-pressed="${s === 'on'}"` : ''}>${label}</button>`;
    }
    timerRow(c, on) {
      if (on && !c.timer.ends) return '<div class="tm"><span>Turn it off first, then set the timer.</span><button class="chip" data-act="timer">Close</button></div>';
      const a = this._hass.states[c.timer.minutes_entity]?.attributes || {};
      return `<div class="tm"><span>Turn off after</span><input type="number" inputmode="numeric" aria-label="Minutes" required step="1" min="${Math.max(1, Number(a.min) || 1)}" max="${Number(a.max) || 1440}" value="${esc(this._mins)}"><span>min</span>
<button class="chip lit" data-act="start">${on ? 'Set' : 'Start'}</button><button class="chip" data-act="timer">Cancel</button></div>`;
    }
    body(c) {
      const e = this._hass.states[c.entity], w = this.scaled(c.power), hours = Number(c.hours) || 24;
      const na = c.entity ? GONE.includes(e?.state) : isNaN(w), on = !na && (c.entity ? e.state === 'on' : w > (c.on_above ?? 5));
      const idle = on && c.entity && c.idle_below !== undefined && w < c.idle_below;
      const cls = na ? 'na' : on ? (idle ? 'on idle' : 'on') : c.warn_off ? 'warn' : 'off';
      const text = na ? c.offline_text || 'Offline' : on ? (idle ? c.idle_text || 'On, not in use' : c.on_text || (c.entity ? 'On' : 'Drawing power')) : c.off_text || (c.entity ? 'Off' : 'Idle');
      const name = c.name || (e || this._hass.states[c.power])?.attributes?.friendly_name || c.entity || c.power;
      const D = this._data, today = c.energy_today ? this.scaled(c.energy_today) : D.today ?? NaN, month = c.energy_month ? this.scaled(c.energy_month) : D.month ?? NaN;
      const total = c.energy_total ? this.scaled(c.energy_total) : D.total ?? NaN;
      const energy = c.energy_today || c.energy_month || c.energy_total, cell = (x, cost, label) => `<div><b>${this.units(x)} kWh</b><span>${label}${this.money(cost, x)}</span></div>`;
      const v = this.scaled(c.voltage), a = this.scaled(c.current), left = this.left(c, on);
      const mins = e?.last_changed ? Math.max(0, Math.round((Date.now() - new Date(e.last_changed)) / 60000)) : NaN;
      const since = isNaN(mins) ? '' : (on ? 'on' : 'off') + ' for ' + (mins < 60 ? mins + ' min' : mins < 2880 ? Math.round(mins / 60) + ' h' : Math.round(mins / 1440) + ' days');
      const meta = na ? [] : [left && `<em>⏱ ${left}</em>`, !isNaN(v) && Math.round(v) + ' V', !isNaN(a) && a.toFixed(2) + ' A', since, c.note && esc(c.note)].filter(Boolean);
      const from = D.from && !c.energy_total ? ' · since ' + new Date(D.from).toLocaleDateString(this.lang, { month: 'short', year: 'numeric' }) : '';
      const all = isNaN(total) ? '' : `All time ${this.units(total)} kWh${this.money(c.cost_total, total)}${from}${c.total_note ? ' · ' + esc(c.total_note) : ''}`;
      const line = c.power && c.graph !== false && chart(this._data.watts, hours);
      const timer = c.timer && !c.view_only && !na && !GONE.includes(this.state(c.timer.minutes_entity));
      const chips = (timer ? '<button class="chip" data-act="timer">⏱ Timer</button>' : '') + (c.chips || []).map((i, n) => this.chip(i, n)).join('')
        + (c.entity && !na && !c.hide_switch && !c.view_only ? `<button class="chip pw" data-act="toggle" aria-pressed="${on}" aria-label="Turn ${esc(name)} ${on ? 'off' : 'on'}">${on ? 'ON' : 'OFF'}</button>` : '');
      return `<style>${TILE_CSS}${PLUG_CSS}</style>
<div class="t pg ${cls} ${this._hass.themes?.darkMode === false ? 'light' : ''} ${c.kind || 'plug'}" style="--c:${color(c.color, 'green')};--spd:1.1s"><div class="fx"><i></i><i></i><i></i></div>
<button class="top" data-act="info"><span class="ic"><ha-icon icon="${esc(c.icon || 'mdi:power-socket')}"></ha-icon></span><span class="tx"><span class="nm">${esc(name)}</span><span class="st">${esc(text)}</span></span>${c.power ? `<span class="w">${isNaN(w) ? '—' : Math.round(w)}<small> W</small></span>` : ''}</button>
${energy ? `<div class="nums">${cell(today, c.cost_today, 'today')}${cell(month, c.cost_month, 'month')}</div>` : ''}
${meta.length || all ? `<div class="meta">${meta.join(' · ')}${meta.length && all ? '<br>' : ''}${all}</div>` : ''}
${line ? `<button class="gr" data-act="watts" aria-label="Watts history for ${esc(name)}"><svg class="ln" viewBox="0 0 300 40" preserveAspectRatio="none" aria-hidden="true"><path d="${line.d}"/></svg><span><span>Watts, last ${hours} h</span><span>peak ${Math.round(line.peak).toLocaleString(this.lang)} W</span></span></button>` : ''}
${chips ? `<div class="chips">${chips}</div>` : ''}${timer && this._open ? this.timerRow(c, on) : ''}
${c.power ? `<div class="bar"><i style="width:${Math.max(0, Math.min(100, (w || 0) / (Number(c.max) || 2200) * 100))}%"></i></div>` : ''}</div>`;
    }
    html(c) { return this._shown = this.body(c); }
    after() {
      if (this._wired) return;
      this._wired = true;
      const root = this.shadowRoot, more = id => { if (id) this.fire('hass-more-info', { entityId: id }); };
      // the details of a switch contain a switch, so a view-only card opens a sensor instead, or nothing
      const sensor = c => c.power || (c.view_only ? c.energy_today || c.energy_month || c.energy_total : c.entity);
      // a redraw between press and release would lose the tap
      root.addEventListener('pointerdown', () => {
        this._busy = true;
        const up = () => { ['pointerup', 'pointercancel'].forEach(t => window.removeEventListener(t, up)); setTimeout(() => { this._busy = false; this.tick(); }, 50); };
        ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, up));
      });
      root.addEventListener('input', e => { this._mins = e.target.value; });
      root.addEventListener('focusout', () => setTimeout(() => this.tick(), 50));
      root.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); this.start(); } });
      pressable(this, e => {
        const c = this._config, el = e.target.closest?.('[data-act]'), act = el?.dataset.act;
        const toggle = (entity, text) => this.fire('hass-action', { action: 'tap', config: { entity, tap_action: { action: 'toggle', ...(text ? { confirmation: { text } } : {}) } } });
        if (act === 'info') more(c.view_only ? sensor(c) : c.entity || c.power);
        if (act === 'watts') more(c.power);
        if (act === 'toggle') toggle(c.entity, c.confirm);
        if (act === 'chip') { const i = c.chips[el.dataset.n]; SWITCHES.includes(domain(i.entity)) ? toggle(i.entity, i.confirm) : more(i.entity); }
        if (act === 'start') this.start();
        if (act === 'timer') {
          this._open = !this._open;
          this._mins = c.timer.minutes ?? (Math.round(this.num(c.timer.minutes_entity)) || 30);
          this.redraw();
          root.querySelector('.tm input')?.focus();
        }
      }, () => more(sensor(this._config)));
    }
    redraw() { this._busy = false; this.shadowRoot.activeElement?.blur(); this._draw(); }
    async start() {
      const input = this.shadowRoot.querySelector('.tm input'), c = this._config, t = c.timer;
      if (!input || this._starting || !input.reportValidity()) return;
      this._starting = true;
      try {
        // the minutes come first: if they cannot be saved, the device must not start without its timer
        await this._hass.callService(domain(t.minutes_entity), 'set_value', { entity_id: t.minutes_entity, value: Number(input.value) });
        if (t.enable) await this._hass.callService('homeassistant', 'turn_on', { entity_id: t.enable });
        if (this.state(c.entity) !== 'on') await this._hass.callService('homeassistant', 'turn_on', { entity_id: c.entity });
        this._open = false;
        this.redraw();
      } finally { this._starting = false; }
    }
    getCardSize() { return 4; }
    getGridOptions() { return { columns: 12, rows: 'auto', min_columns: 6 }; }
    static getStubConfig(hass) { return { entity: Object.keys(hass.states).find(id => id.startsWith('switch.')) || 'switch.example' }; }
    static getConfigForm() {
      const sensor = device_class => ({ entity: { filter: { domain: 'sensor', device_class } } }), text = { text: {} }, number = { number: { mode: 'box', min: 0, step: 'any' } };
      return { schema: [
        { name: 'entity', selector: { entity: {} } }, { name: 'power', selector: sensor('power') }, { name: 'name', selector: text },
        { name: 'kind', selector: { select: { options: KINDS, mode: 'dropdown' } } }, { name: 'icon', selector: { icon: {} } },
        { name: 'color', selector: { select: { options: Object.keys(COLORS), mode: 'dropdown', custom_value: true } } },
        { name: 'energy_today', selector: sensor('energy') }, { name: 'energy_month', selector: sensor('energy') }, { name: 'energy_total', selector: sensor('energy') }, { name: 'total_from', selector: sensor('energy') },
        { name: 'price', selector: number }, { name: 'voltage', selector: sensor('voltage') }, { name: 'current', selector: sensor('current') },
        { name: 'graph', default: true, selector: { boolean: {} } }, { name: 'idle_below', selector: number }, { name: 'confirm', selector: text }, { name: 'warn_off', selector: { boolean: {} } }, { name: 'view_only', selector: { boolean: {} } }] };
    }
  }

  // ---------- stats: big watt values, each animated while power flows ----------
  const STAT_KINDS = [...KINDS, 'sun', 'charge'];
  const STAT_CSS = `.g{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(150px,100%),1fr));gap:8px;height:100%}.t.stat{min-height:120px}
.val{font-size:28px;font-weight:650;line-height:1.15;letter-spacing:-.02em;white-space:nowrap;font-variant-numeric:tabular-nums}.val small{font-size:14px;font-weight:400;opacity:.55}
.on.sun .ic ha-icon{animation:spin 8s linear infinite}
.on.sun .fx i{left:-18px;top:-18px;width:100px;height:100px;border-radius:50%;background:repeating-conic-gradient(rgba(var(--c),.35) 0 10deg,transparent 10deg 30deg);-webkit-mask:radial-gradient(circle,transparent 24px,#000 26px,transparent 50px);mask:radial-gradient(circle,transparent 24px,#000 26px,transparent 50px);animation:spin 14s linear infinite}
.on.charge .fx i,.on.drain .fx i{left:0;right:0;bottom:0;height:100%;background:linear-gradient(0deg,rgba(var(--c),.38),transparent);transform-origin:bottom;animation:fill 2.6s ease-in-out infinite}.on.drain .fx i{animation-direction:reverse}
.on.sun .fx i:nth-child(n+2),.on.charge .fx i:nth-child(n+2),.on.drain .fx i:nth-child(n+2){display:none}
@keyframes fill{from{transform:scaleY(.1);opacity:.3}to{transform:scaleY(.85);opacity:1}}`;
  const ids = i => [].concat(i.entity);
  class Stats extends Base {
    check(c) {
      needList(c, 'items', ['entity', 'name']);
      c.items.forEach((i, n) => {
        if (!ids(i).length || !ids(i).every(id => id && typeof id === 'string')) throw new Error(`items[${n}].entity must be a sensor or a list of sensors`);
        if (i.kind && !STAT_KINDS.includes(i.kind)) throw new Error(`items[${n}].kind must be one of: ${STAT_KINDS.join(', ')}`);
        if (i.on_above !== undefined && !(Number(i.on_above) >= 0)) throw new Error(`items[${n}].on_above must be a number`);
      });
    }
    watch(c) { return c.items.flatMap(ids); }
    html(c) {
      const light = this._hass.themes?.darkMode === false ? 'light' : '';
      const one = i => {
        // several sensors are added up; if one is missing the total would be wrong, so show none
        const x = ids(i).reduce((t, id) => t + this.scaled(id), 0), na = isNaN(x), on = !na && Math.abs(x) > Number(i.on_above ?? 10);
        const out = on && i.signed && x < 0, kind = out ? 'drain' : i.kind || 'flow';
        const text = na ? i.offline_text || 'Offline' : out ? i.negative_text || 'Discharging' : on ? i.on_text || 'On' : i.off_text || 'Idle';
        const value = na ? '—' : Math.round(Math.abs(x));
        return `<div class="t stat ${na ? 'na' : on ? 'on' : 'off'} ${light} ${kind}" ${more(ids(i)[0])} aria-label="${esc(`${i.name}, ${na ? '' : value + ' W, '}${text}`)}" style="--c:${color(out ? i.negative_color || 'orange' : i.color, 'green')}">
<div class="fx"><i></i><i></i><i></i></div><div class="ic"><ha-icon icon="${esc(i.icon || 'mdi:flash')}"></ha-icon></div>
<div class="tx"><div class="val">${value}<small> W</small></div><div class="nm">${esc(i.name)}</div><div class="st">${esc(text)}</div></div></div>`;
      };
      return `<style>${TILE_CSS}${STAT_CSS}</style><div class="g">${c.items.map(one).join('')}</div>`;
    }
    static getStubConfig(hass) {
      const found = Object.keys(hass.states).filter(id => id.startsWith('sensor.') && hass.states[id].attributes?.device_class === 'power').slice(0, 3);
      return { items: (found.length ? found : ['sensor.example']).map(entity => ({ entity, name: hass.states[entity]?.attributes?.friendly_name || entity })) };
    }
  }

  // ---------- battery: charge as a ring per battery, which pulses while charging or discharging ----------
  class Battery extends Base {
    check(c) {
      needList(c, 'items', ['name']);
      c.items.forEach((i, n) => {
        if (!i.soc && !i.voltage) throw new Error(`items[${n}] needs "soc" (a percentage) or "voltage"`);
        if (!i.soc && !(Number(i.max) > Number(i.min))) throw new Error(`items[${n}]: without "soc", set "min" and "max" to the empty and full voltage`);
      });
    }
    watch(c) { return c.items.flatMap(i => [i.soc, i.voltage, i.power]); }
    html(c) {
      const cells = c.items.map(i => {
        const volts = this.scaled(i.voltage), x = i.soc ? this.num(i.soc) : volts, na = isNaN(x);
        const pct = na ? 0 : Math.max(0, Math.min(100, i.soc ? x : (x - i.min) / (i.max - i.min) * 100));
        // warn and crit are percentages with soc, else volts
        const warn = i.warn ?? (i.soc ? 40 : -Infinity), crit = i.crit ?? (i.soc ? 20 : -Infinity), col = x <= crit ? '#ef4444' : x <= warn ? '#f59e0b' : '#22c55e';
        const w = this.scaled(i.power) * (i.discharge_positive ? -1 : 1), flow = na ? '' : w > 5 ? 'in' : w < -5 ? 'out' : '';
        const value = na ? '—' : i.soc ? Math.round(x) + '%' : x.toFixed(1) + ' V', small = !na && i.soc && !isNaN(volts) ? volts.toFixed(1) + ' V' : '';
        const note = na ? c.offline_text || 'Offline' : flow ? (flow === 'in' ? c.charging_text || 'Charging' : c.discharging_text || 'Discharging') + ' ' + Math.round(Math.abs(w)) + ' W'
          : !isNaN(w) ? c.resting_text || 'Resting' : i.power ? 'No power reading' : i.soc ? '' : 'Voltage only';
        return `<div class="c ${flow}" ${more(i.soc || i.voltage)} aria-label="${esc([i.name, na ? '' : value, note].filter(Boolean).join(', '))}"><div class="r" style="background:conic-gradient(${col} ${pct}%,rgba(127,127,127,.18) 0)"><div><b>${value}</b><small>${small}</small></div></div>
<div class="cap">${esc(i.name)}<br>${esc(note)}</div></div>`;
      }).join('');
      return `<style>${PANEL}
.g{display:flex;flex-wrap:wrap;justify-content:space-around;gap:16px 8px}.c{display:flex;flex-direction:column;align-items:center;gap:8px;border-radius:14px}
.r{position:relative;width:104px;height:104px;border-radius:50%;display:flex;align-items:center;justify-content:center}
.r>div{width:86px;height:86px;border-radius:50%;display:flex;flex-direction:column;align-items:center;justify-content:center;background:var(--card-background-color)}
b{font-size:21px;font-variant-numeric:tabular-nums}small{font-size:11px;opacity:.6}.cap{font-size:12px;line-height:1.4;opacity:.7;text-align:center}
.in .r::after,.out .r::after{content:"";position:absolute;inset:-6px;border-radius:50%;border:2px solid #22c55e;animation:p 1.8s ease-out infinite}.out .r::after{border-color:#f59e0b;animation-direction:reverse}
@keyframes p{from{transform:scale(.85);opacity:1}to{transform:scale(1.5);opacity:0}}
@media (prefers-reduced-motion:reduce){.r::after{animation:none!important}}</style><div class="pn" style="overflow:hidden"><div class="g">${cells}</div></div>`;
    }
    static getStubConfig(hass) { return { items: [{ name: 'Battery', soc: Object.keys(hass.states).find(id => id.startsWith('sensor.') && hass.states[id].attributes?.device_class === 'battery') || 'sensor.example' }] }; }
  }

  // ---------- purifier: on/off, PM2.5, one button per mode, speed slider in the manual mode ----------
  class Purifier extends Base {
    check(c) { needEntity(c); if (!c.entity.startsWith('fan.')) throw new Error('"entity" must be a fan entity'); }
    watch(c) { return [c.entity, c.mode, c.pm, c.level]; }
    call(domain, service, data) {
      return this._hass.callService(domain, service, data);
    }
    html(c) {
      const e = this._hass.states[c.entity], na = GONE.includes(e?.state), on = !na && e.state !== 'off';
      // modes: a separate select entity if given, else the fan's own preset modes
      const sel = c.mode ? this._hass.states[c.mode] : null;
      const mode = c.mode ? sel?.state : e?.attributes?.preset_mode;
      const options = (c.mode ? sel?.attributes?.options : e?.attributes?.preset_modes) || [];
      const manual = c.manual_mode || 'Favorite', isManual = String(mode).toLowerCase() === manual.toLowerCase();
      const lim = this._hass.states[c.level]?.attributes || {}, min = lim.min ?? 0, max = lim.max ?? 14, saved = this.num(c.level);
      if (this._pick && this._pick.sent && (this._pick.value === saved || Date.now() - this._pick.at > 8000)) this._pick = null;
      const level = this._pick ? this._pick.value : saved, pm = this.num(c.pm);
      const name = c.name || e?.attributes?.friendly_name || c.entity;
      const label = GONE.includes(mode) || mode === null ? '' : ' · ' + mode + (isManual && !isNaN(level) ? `, speed ${level} of ${max}` : '');
      const text = na ? 'Offline' : on ? 'Cleaning' + label : options.length ? 'Off · turn on to change mode' : 'Off';
      const icons = { auto: 'mdi:fan-auto', sleep: 'mdi:weather-night', silent: 'mdi:weather-night', favorite: 'mdi:heart', manual: 'mdi:tune' };
      const chips = options.map(o => `<button data-mode="${esc(o)}" class="${on && o === mode ? 'sel' : ''}" aria-pressed="${on && o === mode}" ${on && !(c.mode && GONE.includes(mode)) ? '' : 'disabled'}><ha-icon icon="${icons[o.toLowerCase()] || 'mdi:fan'}"></ha-icon>${esc(o)}</button>`).join('');
      const slider = on && isManual && !isNaN(level) ? `<div class="spd"><span>Speed</span><input type="range" aria-label="Speed for ${esc(name)}" min="${Number(min)}" max="${Number(max)}" step="${Number(lim.step ?? 1)}" value="${level}" style="--f:${(level - min) / (max - min) * 100}%"><b>${level}</b></div>` : '';
      return `<style>:host{display:block}
.p{position:relative;overflow:hidden;box-sizing:border-box;padding:12px;border-radius:20px;text-align:left;pointer-events:auto;
  background:var(--ha-card-background,var(--card-background-color));border:1px solid rgba(127,127,127,.18);transition:border-color .4s}
.p.on{border-color:rgba(var(--c),.55);background:linear-gradient(150deg,rgba(var(--c),.30),rgba(var(--c),.06) 70%),var(--ha-card-background,var(--card-background-color))}
.p.na{border-style:dashed;opacity:.5;background:repeating-linear-gradient(135deg,rgba(127,127,127,.10) 0 8px,transparent 8px 16px)}
button{font:inherit;color:inherit;border:0;background:none;padding:0;cursor:pointer;text-align:left}button:disabled{cursor:default}
button:focus-visible{outline:2px solid rgb(var(--c));outline-offset:2px}
.head{position:relative;display:flex;align-items:center;gap:12px}
.pw{display:flex;align-items:center;gap:12px;flex:1;min-width:0}
.ic{position:relative;flex:none;width:40px;height:40px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:rgba(127,127,127,.16);color:var(--secondary-text-color,#8b90a0)}
.on .ic{background:rgb(var(--c));color:#fff;box-shadow:0 0 18px rgba(var(--c),.65)}
.fx i{display:none}
.on .fx i{display:block;position:absolute;left:12px;top:12px;width:40px;height:40px;box-sizing:border-box;border-radius:50%;border:2px solid rgb(var(--c));pointer-events:none;animation:ring 3s ease-out infinite}
.on .fx i:nth-child(2){animation-delay:-1s}.on .fx i:nth-child(3){animation-delay:-2s}
@keyframes ring{from{transform:scale(1);opacity:.7}to{transform:scale(3.4);opacity:0}}
.tx{flex:1;min-width:0}.nm{display:block;font-size:13px;font-weight:600;line-height:1.2}
.st{display:block;font-size:11px;opacity:.65;line-height:1.3;margin-top:2px}
.pm{flex:none;text-align:right;line-height:1.1}.pm b{display:block;font-size:17px;font-variant-numeric:tabular-nums}.pm small{font-size:10px;opacity:.6}
.sw{position:relative;flex:none;width:34px;height:20px;border-radius:10px;background:rgba(127,127,127,.3);transition:background .3s}
.sw::after{content:"";position:absolute;top:3px;left:3px;width:14px;height:14px;border-radius:50%;background:#fff;transition:left .3s}
.on .sw{background:rgb(var(--c))}.on .sw::after{left:17px}
.btns{position:relative;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(64px,100%),1fr));gap:8px;container-type:inline-size;margin-top:12px}
.btns button{box-sizing:border-box;min-width:0;overflow:hidden;padding:4px 6px;display:flex;align-items:center;justify-content:center;gap:6px;min-height:40px;line-height:1.2;white-space:nowrap;border-radius:12px;font-size:12px;font-weight:600;background:rgba(127,127,127,.16)}
.btns button:disabled{opacity:.4}.btns .sel{background:rgb(var(--c));color:#fff}
/* button-card gives every icon margin:auto, which pushes the label to the edge */
.btns ha-icon{--mdc-icon-size:18px;flex:none;margin:0}
@container (max-width:310px){.btns button{flex-direction:column;gap:2px;min-height:52px}}.btns .wait{animation:wait .8s ease-in-out infinite}
.spd{position:relative;display:flex;align-items:center;gap:12px;margin-top:8px;font-size:12px;font-weight:600}
.spd b{min-width:18px;text-align:right;font-size:15px;font-variant-numeric:tabular-nums}
.spd input{flex:1;min-width:0;height:36px;margin:0;background:none;-webkit-appearance:none;appearance:none;cursor:pointer;touch-action:pan-y}
.spd input:focus-visible{outline:2px solid rgb(var(--c));border-radius:8px}
.spd input::-webkit-slider-runnable-track{height:8px;border-radius:4px;background:linear-gradient(90deg,rgb(var(--c)) var(--f),rgba(127,127,127,.3) var(--f))}
.spd input::-moz-range-track{height:8px;border-radius:4px;background:linear-gradient(90deg,rgb(var(--c)) var(--f),rgba(127,127,127,.3) var(--f))}
.spd input::-webkit-slider-thumb{-webkit-appearance:none;width:22px;height:22px;margin-top:-7px;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}
.spd input::-moz-range-thumb{width:22px;height:22px;border:0;border-radius:50%;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.4)}
@keyframes wait{50%{opacity:.4}}
@media (prefers-reduced-motion:reduce){.p,.p *,.p *::after{animation:none!important;transition:none!important}}
.pm[data-more]{cursor:pointer}.pm ha-icon{--mdc-icon-size:24px}</style>
<div class="p ${na ? 'na' : on ? 'on' : 'off'}" style="--c:${color(c.color, 'teal')}">
<div class="fx"><i></i><i></i><i></i></div>
<div class="head"><button class="pw" ${na ? 'disabled' : ''} aria-label="Turn ${esc(name)} ${on ? 'off' : 'on'}">
<span class="ic"><ha-icon icon="${on || na ? 'mdi:air-purifier' : 'mdi:air-purifier-off'}"></ha-icon></span><span class="tx"><span class="nm">${esc(name)}</span><span class="st">${esc(text)}</span></span><span class="sw"></span></button>
<button class="pm" data-more="${esc(c.entity)}" aria-label="Open details">${c.pm ? `<b>${isNaN(pm) ? '—' : Math.round(pm)}</b><small>PM2.5</small>` : '<ha-icon icon="mdi:dots-vertical"></ha-icon>'}</button></div>
${chips ? `<div class="btns">${chips}</div>` : ''}${slider}</div>`;
    }
    after() {
      const c = this._config, root = this.shadowRoot;
      root.querySelector('.pw').onclick = () => this.call('fan', 'toggle', { entity_id: c.entity });
      root.querySelectorAll('[data-mode]').forEach(b => b.onclick = async () => {
        b.classList.add('wait');
        try {
          await (c.mode ? this.call('select', 'select_option', { entity_id: c.mode, option: b.dataset.mode })
            : this.call('fan', 'set_preset_mode', { entity_id: c.entity, preset_mode: b.dataset.mode }));
        } finally { setTimeout(() => b.classList.remove('wait'), 4000); }
      });
      const input = root.querySelector('input');
      if (!input) return;
      // a redraw would pull the slider from under the finger, so hold redraws while it is touched
      input.onpointerdown = () => {
        this._busy = true;
        const up = () => { ['pointerup', 'pointercancel'].forEach(t => window.removeEventListener(t, up)); this._busy = false; setTimeout(() => this._draw(), 0); };
        ['pointerup', 'pointercancel'].forEach(t => window.addEventListener(t, up));
      };
      input.oninput = () => {
        const value = Number(input.value), mine = { value, at: Date.now() };
        clearTimeout(this._send);
        this._pick = mine;
        input.style.setProperty('--f', (value - input.min) / (input.max - input.min) * 100 + '%');
        input.parentNode.querySelector('b').textContent = value;
        // one command, half a second after the last movement
        this._send = setTimeout(async () => {
          mine.sent = true; mine.at = Date.now();
          try { await this.call('number', 'set_value', { entity_id: c.level, value }); setTimeout(() => this._draw(), 8100); }
          catch (err) { if (this._pick === mine) this._pick = null; this._draw(); throw err; }
        }, 500);
      };
    }
    static getStubConfig(hass) { return { entity: Object.keys(hass.states).find(id => id.startsWith('fan.')) || 'fan.example' }; }
    static getConfigForm() {
      return { schema: [
        { name: 'entity', required: true, selector: { entity: { filter: { domain: 'fan' } } } }, { name: 'name', selector: { text: {} } },
        { name: 'mode', selector: { entity: { filter: { domain: 'select' } } } }, { name: 'pm', selector: { entity: { filter: { domain: 'sensor' } } } },
        { name: 'level', selector: { entity: { filter: { domain: 'number' } } } }, { name: 'manual_mode', selector: { text: {} } }] };
    }
  }

  window.customCards = window.customCards || [];
  for (const [id, cls, name, description] of [
    ['twobros-readings', Readings, 'Twobros Readings', 'Grid of live values, with yesterday underneath if you want it'],
    ['twobros-rings', Rings, 'Twobros Rings', 'Ring gauges with warning and critical levels'],
    ['twobros-timeline', Timeline, 'Twobros Timeline', 'Daily schedule with the current step highlighted'],
    ['twobros-tile', Tile, 'Twobros Tile', 'Animated on/off tile for one device'],
    ['twobros-plug', Plug, 'Twobros Plug', 'Smart plug with watts history, energy, cost and timer'],
    ['twobros-stats', Stats, 'Twobros Stats', 'Big watt values, animated while power flows'],
    ['twobros-battery', Battery, 'Twobros Battery', 'Battery charge as rings that show charging and discharging'],
    ['twobros-purifier', Purifier, 'Twobros Purifier', 'Air purifier with modes, PM2.5 and speed'],
  ]) {
    if (customElements.get(id)) continue;
    customElements.define(id, cls);
    window.customCards.push({ type: id, name, description, preview: true });
  }
  console.info(`twobros-cards ${VERSION}`);
})();
