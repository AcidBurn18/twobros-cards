# Twobros Cards for Home Assistant

Eight animated cards that share one look. Install once and every dashboard can use them, so there is no template code to copy between dashboards. No other card (such as button-card) is needed.

![All cards, dark theme](docs/screenshot.png)

<details><summary>Light theme</summary>

![All cards, light theme](docs/screenshot-light.png)

</details>

| Card | Use it for |
|---|---|
| [`twobros-readings`](#readings) | A "Today" section or any grid of live values, with yesterday underneath |
| [`twobros-purifier`](#purifier) | Air purifier: on/off, PM2.5, modes, speed |
| [`twobros-tile`](#tile) | One on/off device, animated while it works |
| [`twobros-plug`](#plug) | Smart plug: watts history, energy, cost, timer |
| [`twobros-stats`](#stats) | Live watts: solar, grid, load, battery |
| [`twobros-battery`](#battery) | Battery charge, charging and discharging |
| [`twobros-rings`](#rings) | Gauges with warning and critical levels |
| [`twobros-timeline`](#timeline) | A daily schedule with the current step highlighted |

## Install

### With the Marketplace (Home Assistant 2026.11 or newer)

1. Settings → **Marketplace** → **Add from link**. Home Assistant asks you to connect GitHub the first time.
2. Paste `https://github.com/AcidBurn18/twobros-cards`. If it asks for a type, choose **Dashboard**.
3. Open **Twobros Cards** and press **Install**.
4. Reload the browser.

### With HACS (Home Assistant 2026.10 or older)

1. HACS → three-dot menu → **Custom repositories**.
2. Paste `https://github.com/AcidBurn18/twobros-cards`, choose type **Dashboard**, press **Add**.
3. Open **Twobros Cards** in HACS and press **Download**.
4. Reload the browser.

### By hand

1. Copy `dist/twobros-cards.js` to `/config/www/twobros-cards.js`. If the `www` folder is new, restart Home Assistant.
2. Settings → Dashboards → three-dot menu → **Resources** → **Add resource**. If Resources is missing, turn on Advanced mode in your profile.
3. URL `/local/twobros-cards.js?v=1.5.0`, type **JavaScript module**.
4. Reload the browser. After an update, change the number after `?v=` so browsers load the new file.

## Use

Edit dashboard → **Add card** → search "Twobros", or choose **Manual** and paste an example from [examples/cards.yaml](examples/cards.yaml).

`color` accepts `red`, `orange`, `amber`, `green`, `teal`, `cyan`, `blue`, `violet`, or your own `"R,G,B"`.

### Readings

```yaml
type: custom:twobros-readings
items:
  - entity: sensor.solar_energy_today
    previous: sensor.solar_energy_yesterday
    name: Solar
    digits: 1
    icon: mdi:solar-power
    color: amber
```

| Option | Needed | Meaning |
|---|---|---|
| `items` | yes | List of values |
| `items[].entity`, `items[].name` | yes | Sensor and label |
| `items[].previous` | no | Second sensor, shown small underneath |
| `items[].unit` | no | Default: the sensor's own unit |
| `items[].digits` | no | Decimals, default 0 |
| `items[].icon`, `items[].color` | no | Look |
| `icon_size` | no | Icon size in pixels, for example `32`. Default: the icon fills its box |
| `previous_text` | no | Word before the previous value, default `yesterday` |
| `paused_text` | no | Shown when no sensor reports |
| `fallback` | no | One item to show when no sensor reports |

A sensor that is not reporting is left out. Tap a value for its history.

### Purifier

```yaml
type: custom:twobros-purifier
entity: fan.bedroom_purifier
pm: sensor.bedroom_purifier_pm25
```

| Option | Needed | Meaning |
|---|---|---|
| `entity` | yes | The `fan` entity |
| `name` | no | Default: the entity's name |
| `pm` | no | PM2.5 sensor |
| `mode` | no | `select` entity with the modes. Without it, the fan's own preset modes are used |
| `level` | no | `number` entity for speed; gives a slider in the manual mode |
| `manual_mode` | no | Mode in which the slider shows, default `Favorite` |
| `color` | no | Default `teal` |

Mode buttons work only while the purifier is on.

### Tile

```yaml
type: custom:twobros-tile
entity: switch.exhaust_fan
kind: fan
icon: mdi:fan
color: cyan
```

| Option | Needed | Meaning |
|---|---|---|
| `entity` | yes | Device |
| `kind` | no | Animation: `fan`, `air`, `heat`, `coil`, `water`, `flow`, `frost`, `screen`, `plug` (default), `rain`, or `steady` for no animation |
| `name`, `icon`, `icon_off`, `color` | no | Look |
| `on_text`, `off_text`, `offline_text` | no | State in your words |
| `on_state` | no | State, or list of states, that counts as on. Default `on` |
| `power` | no | Power sensor in watts, shown while on |
| `idle_below`, `idle_text` | no | Below this many watts, the tile is lit but still |
| `graph` | no | `true` draws the watts behind the tile. Needs `power`. A long press then opens the power sensor |
| `hours` | no | Period of the graph, 1 to 720, default 24 |
| `warn_off` | no | `true`: being off is a problem (a fridge), so pulse red |
| `hide_switch` | no | `true` hides the small switch in the corner |
| `unknown_is_off` | no | `true` shows the state `unknown` as off, not offline. Buttons and scenes do this already |
| `compact` | no | `true` for a small tile |
| `tap_action`, `hold_action` | no | [Home Assistant actions](https://www.home-assistant.io/dashboards/actions/). Default: tap toggles, hold opens details |

For anything risky to switch by accident, add a `confirmation` to `tap_action`, as in the [examples](examples/cards.yaml).

### Plug

```yaml
type: custom:twobros-plug
entity: switch.water_heater
power: sensor.water_heater_power
energy_today: sensor.water_heater_energy_today
energy_month: sensor.water_heater_energy_month
price: 0.30
kind: heat
icon: mdi:water-boiler
color: orange
```

Tap the name for the switch, tap the line or hold anywhere for the watts history. Only the ON/OFF button switches the plug.

| Option | Needed | Meaning |
|---|---|---|
| `entity` | one of the two | The switch. Leave it out for a plug you only want to watch |
| `power` | one of the two | Power sensor |
| `name`, `icon`, `kind`, `color` | no | Look, as on the tile |
| `graph`, `hours` | no | Watts line, on by default, and its period: 1 to 720 hours, default 24 |
| `energy_today`, `energy_month` | no | Energy sensors |
| `energy_total` | no | Lifetime energy sensor. Also gives today and this month if you have no sensors for them |
| `total_from` | no | No lifetime sensor? Name a daily or monthly energy sensor: everything recorded for it is added up, with the month the records start |
| `price` | no | Price of one kWh. Shows the cost |
| `currency` | no | Three-letter code. Default: the currency set in Home Assistant |
| `cost_today`, `cost_month`, `cost_total` | no | Cost sensors, used instead of `price` |
| `voltage`, `current` | no | Sensors |
| `max` | no | Watts at which the bar at the bottom is full, default 2200 |
| `idle_below`, `idle_text`, `warn_off`, `on_text`, `off_text`, `offline_text` | no | As on the tile |
| `on_above` | no | Without `entity`: watts above which it counts as on, default 5 |
| `confirm` | no | Question to ask before the button switches the plug |
| `hide_switch` | no | `true` hides the ON/OFF button |
| `view_only` | no | `true`: the card only shows. No ON/OFF button or timer, switch chips are plain text, and a tap or hold opens the power sensor (or an energy sensor), never the switch |
| `note`, `total_note` | no | Your own words in the details, or after the all-time value |
| `timer` | no | Switch-off timer, see below |
| `chips` | no | Extra buttons, see below |

The line, `total_from` and the values taken from `energy_total` come from Home Assistant's recorded statistics. The sensor needs a `state_class`, which most plugs set. A gap in the line means nothing was recorded.

**Timer.** The plug or an automation of yours does the switching off; the card only sets it. Start saves the minutes, then turns on `enable`, then the plug. If the minutes cannot be saved, the plug is not switched on.

```yaml
timer:
  minutes_entity: number.water_heater_turn_off_in   # a number or input_number
  enable: switch.water_heater_auto_off_enabled      # optional
  ends: sensor.water_heater_auto_off_at             # optional, shows the time left
  minutes: 20                                       # optional, suggested value
```

Without `ends`, the timer can only be started while the plug is off. Start does not ask the `confirm` question.

**Chips.** A switch, light, fan or `input_boolean` toggles; anything else opens its details. One that is unavailable is hidden.

```yaml
chips:
  - { entity: switch.fridge_power_cool, name: Power cool, confirm: Change power cool? }
  - { entity: binary_sensor.fridge_door, name: Door, alert_state: "on" }
```

### Stats

```yaml
type: custom:twobros-stats
items:
  - { entity: sensor.solar_power, name: Solar, kind: sun, icon: "mdi:solar-power", color: amber, on_text: Producing, off_text: No sun }
  - { entity: [sensor.grid_power_1, sensor.grid_power_2], name: Grid, icon: "mdi:transmission-tower", color: blue, on_text: Importing }
  - { entity: sensor.battery_power, name: Battery, kind: charge, icon: "mdi:battery-charging", signed: true, on_text: Charging, off_text: Resting }
```

| Option | Needed | Meaning |
|---|---|---|
| `items` | yes | List of values |
| `items[].entity` | yes | Power sensor, or a list of sensors to add up. If one of them is not reporting, no total is shown |
| `items[].name` | yes | Label |
| `items[].kind` | no | Animation: `flow` (default), `sun`, `charge`, or any kind of the [tile](#tile) |
| `items[].icon`, `items[].color` | no | Look |
| `items[].on_text`, `items[].off_text`, `items[].offline_text` | no | State in your words |
| `items[].on_above` | no | Watts above which it counts as on, default 10 |
| `items[].signed` | no | `true`: below zero means discharging |
| `items[].negative_text`, `items[].negative_color` | no | With `signed`, for values below zero. Default: `Discharging`, `orange` |

kW and mW are converted to watts. Values are shown without a minus sign. Tap a value for the history of its first sensor.

### Battery

```yaml
type: custom:twobros-battery
items:
  - { name: House battery, soc: sensor.battery_charge, voltage: sensor.battery_voltage, power: sensor.battery_power }
  - { name: Lead battery, voltage: sensor.lead_battery_voltage, min: 22, max: 28, warn: 23.5, crit: 23 }
```

| Option | Needed | Meaning |
|---|---|---|
| `items` | yes | List of batteries |
| `items[].name` | yes | Label |
| `items[].soc` | one of the two | Charge in percent |
| `items[].voltage` | one of the two | Voltage. Shown under the percentage, or used for the ring if there is no `soc` |
| `items[].min`, `items[].max` | without `soc` | Empty and full voltage |
| `items[].warn`, `items[].crit` | no | Amber and red at or below this. In percent with `soc` (default 40 and 20), else in volts (default: none) |
| `items[].power` | no | Power sensor, above zero while charging. The ring pulses from 5 W |
| `items[].discharge_positive` | no | `true` if your sensor is above zero while discharging |
| `charging_text`, `discharging_text`, `resting_text`, `offline_text` | no | State in your words |

A ring from voltage is only a rough guide: voltage drops under load and rises while charging.

### Rings

```yaml
type: custom:twobros-rings
items:
  - { entity: sensor.inverter_temperature, name: Inverter, max: 80, warn: 50, crit: 65 }
```

`entity`, `name` and `max` are needed. `warn` (amber), `crit` (red, pulsing), `unit` and `digits` are optional.

### Timeline

```yaml
type: custom:twobros-timeline
color: amber
steps:
  - { time: "06:30", label: Solar starts, icon: "mdi:weather-sunset-up" }
  - { time: "23:00", label: Grid charging, icon: "mdi:transmission-tower" }
```

Put times in quotes, 24-hour. The card only displays the schedule; it does not switch anything. It uses the clock of the phone or computer showing it.

## Problems

| You see | Do this |
|---|---|
| `Custom element doesn't exist: twobros-…` | The file is not loaded. Check the resource, then clear the browser or app cache |
| "Offline" on a device that works | Check the entity name in Developer tools → States |
| No mode buttons on the purifier | The fan has no preset modes; set `mode` to its `select` entity |
| No watts line | The power sensor has no recorded statistics. Check it in Developer tools → Statistics; a new sensor needs about 10 minutes |
| No slider | Set `level`, choose the manual mode, and check that `manual_mode` matches its name |

Animations stop when the device asks for reduced motion.

## Try it without Home Assistant

Open `docs/demo.html` in a browser. It uses the real cards with made-up values.

## Development

`dist/twobros-cards.js` is the source; there is no build step. Before a change goes in, run:

```bash
node scripts/check.mjs
```

It needs Node and Chrome. It runs [test/test.html](test/test.html), which also opens in any browser, and checks that the version, README and [changelog](CHANGELOG.md) agree.

To release: put the date in the changelog, merge to `main`, then push a tag such as `v1.4.0`. GitHub tests that commit again and publishes the release.

## Licence

MIT
