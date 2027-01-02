# Changelog

Versions follow [Semantic Versioning](https://semver.org): new cards and options raise the middle number, fixes the last one.

## [1.5.0] - 2027-01-02

### Added
- `twobros-stats`: big watt values that move while power flows. One value can add up several sensors, and a signed sensor can show charging and discharging.
- `twobros-battery`: charge as a ring per battery, green, amber or red, pulsing while it charges or discharges. Works from a percentage or, without one, from the voltage.
- `twobros-plug`: `view_only` for dashboards that should only show. It removes the ON/OFF button and the timer, makes switch chips plain text, and opens the watts history instead of the switch.

## [1.4.0] - 2027-01-01

### Added
- `twobros-plug`: a smart plug with live watts, a watts history line, energy and cost for today, this month and all time, a switch-off timer and extra buttons.
- `twobros-tile`: `graph: true` draws the watts of the last 24 hours behind the tile. `hours` changes the period. With a graph, a long press opens the power sensor unless you set `hold_action`.
- Automatic tests and a release check: `node scripts/check.mjs`.

### Fixed
- `twobros-tile`: power sensors in kW or mW are shown correctly in W.
- `twobros-tile`: a right click no longer counts as a long press.

## [1.3.2] - 2026-12-31

- First public version: readings, rings, timeline, tile and purifier.
