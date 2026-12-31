/* twobros-cards: reusable, animated Home Assistant cards. No dependencies, no build step. MIT licence. */
(() => {
  const VERSION = '1.3.2';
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
    getCardSize() { return 3; }
    getGridOptions() { return { columns: 12, rows: 'auto' }; }
  }
  const needList = (c, key, fields) => {
    if (!Array.isArray(c?.[key]) || !c[key].length) throw new Error(`"${key}" must be a list with at least one entry`);
    c[key].forEach((i, n) => fields.forEach(f => { if (i?.[f] === undefined) throw new Error(`${key}[${n}] needs "${f}"`); }));
  };
  const needEntity = c => { if (!c?.entity) throw new Error('"entity" is required'); };
  const more = id => `data-more="${esc(id)}" role="button" tabindex="0"`;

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

@media (prefers-reduced-motion:reduce){.t,.t *,.t *::after{animation:none!important}}`;
  class Tile extends Base {
    check(c) {
      needEntity(c);
      if (c.kind && !KINDS.includes(c.kind)) throw new Error(`"kind" must be one of: ${KINDS.join(', ')}`);
    }
    watch(c) { return [c.entity, c.power]; }
    html(c) {
      const e = this._hass.states[c.entity], s = e?.state;
      // a button that was never pressed says "unknown"; it is ready, not offline
      const ready = s === 'unknown' && (c.unknown_is_off || /^(button|input_button|scene)\./.test(c.entity));
      const na = GONE.includes(s) && !ready;
      const on = !na && [].concat(c.on_state ?? 'on').map(String).includes(s);
      const w = this.num(c.power), idle = on && c.idle_below !== undefined && w < c.idle_below, pct = e?.attributes?.percentage;
      const cls = na ? 'na' : on ? (idle ? 'on idle' : 'on') : c.warn_off ? 'warn' : 'off';
      let text = na ? (c.offline_text || 'Offline') : on ? (idle ? c.idle_text || 'Idle' : c.on_text || 'On') : c.off_text || 'Off';
      if (on && !isNaN(w)) text += ' · ' + Math.round(w) + ' W';
      if (on && pct) text += ' · ' + Math.round(pct) + '%';
      const name = c.name || e?.attributes?.friendly_name || c.entity, tap = c.tap_action?.action || 'toggle';
      return `<style>${TILE_CSS}</style>
<div class="t ${cls} ${this._hass.themes?.darkMode === false ? 'light' : ''} ${c.kind || 'plug'} ${c.compact ? 'compact' : ''} ${tap === 'toggle' && !c.hide_switch ? '' : 'nosw'}" role="button" tabindex="0" aria-label="${esc(name + ', ' + text)}" style="--c:${color(c.color, 'green')};--spd:${pct ? (2.4 - pct / 50).toFixed(2) : 1.1}s">
<div class="fx"><i></i><i></i><i></i></div><div class="sw"></div>
<div class="ic"><ha-icon icon="${esc((!on && !na && c.icon_off) || c.icon || 'mdi:power-socket')}"></ha-icon></div>
<div class="tx"><div class="nm">${esc(name)}</div><div class="st">${esc(text)}</div></div></div>`;
    }
    after() {
      if (this._wired) return;
      this._wired = true;
      // Home Assistant runs the action itself, so confirmation, navigate and perform-action all work
      const act = action => {
        const c = this._config;
        this.fire('hass-action', { action, config: { entity: c.entity, tap_action: c.tap_action || { action: 'toggle' }, hold_action: c.hold_action || { action: 'more-info' } } });
      };
      let timer, held = false;
      const stop = () => clearTimeout(timer), root = this.shadowRoot;
      root.addEventListener('pointerdown', () => { held = false; stop(); timer = setTimeout(() => { held = true; act('hold'); }, 500); });
      ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => this.addEventListener(t, stop));
      root.addEventListener('contextmenu', e => e.preventDefault());
      root.addEventListener('click', () => { stop(); if (!held) act('tap'); held = false; });
      root.addEventListener('keydown', e => { if (!e.repeat && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); held = false; act('tap'); } });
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
        { name: 'on_text', selector: { text: {} } }, { name: 'off_text', selector: { text: {} } }, { name: 'warn_off', selector: { boolean: {} } }] };
    }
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
    ['twobros-purifier', Purifier, 'Twobros Purifier', 'Air purifier with modes, PM2.5 and speed'],
  ]) {
    if (customElements.get(id)) continue;
    customElements.define(id, cls);
    window.customCards.push({ type: id, name, description, preview: true });
  }
  console.info(`twobros-cards ${VERSION}`);
})();
