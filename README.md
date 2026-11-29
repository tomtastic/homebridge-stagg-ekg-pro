# homebridge-stagg-ekg-pro

<img width="100" height="100" alt="stagg_ekg_pro_icon" src="https://github.com/user-attachments/assets/ada8283a-e9b8-42fd-a9d5-e59136745c22" />

[![verified-by-homebridge](https://img.shields.io/badge/homebridge-verified-blueviolet?color=%23491F59&style=flat)](https://github.com/homebridge/homebridge/wiki/Verified-Plugins)
[![Homebridge 2.0](https://img.shields.io/badge/Homebridge-2.0%20ready-brightgreen)](https://github.com/homebridge/homebridge/wiki/Updating-To-Homebridge-v2.0)
[![ci](https://github.com/tomtastic/homebridge-stagg-ekg-pro/actions/workflows/ci.yml/badge.svg)](https://github.com/tomtastic/homebridge-stagg-ekg-pro/actions/workflows/ci.yml)
[![npm version](https://badgen.net/npm/v/homebridge-stagg-ekg-pro)](https://www.npmjs.com/package/homebridge-stagg-ekg-pro)
[![npm downloads](https://badgen.net/npm/dt/homebridge-stagg-ekg-pro)](https://www.npmjs.com/package/homebridge-stagg-ekg-pro)

___

Homebridge plugin for the Fellow Stagg EKG Pro, talking to the kettle over Wi-Fi via its built-in HTTP CLI API.
* Set temperature
* Boil water ON/OFF


## Install

The plugin is published to [npm](https://www.npmjs.com/package/homebridge-stagg-ekg-pro). Install it into your Homebridge user directory (e.g. `/homebridge` in the Docker image), or use the plugin installer in Homebridge Config UI X:

```
npm install --save --omit=dev homebridge-stagg-ekg-pro
```

Then restart Homebridge.

The same version is also mirrored to [GitHub Packages](https://github.com/tomtastic/homebridge-stagg-ekg-pro/packages) as `@tomtastic/homebridge-stagg-ekg-pro` for anyone who prefers that registry:

```
registry=https://registry.npmjs.org/
@tomtastic:registry=https://npm.pkg.github.com/
//npm.pkg.github.com/:_authToken=<GitHub npm token>
```

## Config

```json
"platforms": [
    {
        "platform": "StaggKettle",
        "name": "Kettles",
        "kettles": [
            {
                "name": "Kettle",
                "url": "http://192.168.1.32",
                "minTemp": 40,
                "maxTemp": 100,
                "pollIntervalHeating": 10000,
                "pollIntervalIdle": 1800000,
                "syncTime": true,
                "timeZone": "Europe/London"
            }
        ]
    }
]
```

Each entry in `kettles` becomes one accessory in HomeKit.

| Field | Required | Description |
|---|---|---|
| `name` | yes | Name shown in HomeKit |
| `url` | yes | Base URL of the kettle. No trailing slash. |
| `minTemp` | no | Minimum target temp in °C (default: 40) |
| `maxTemp` | no | Maximum target temp in °C (default: 100) |
| `celsiusAsFahrenheit` | no | Use this if your iPhone is set to °F but you want to set the kettle in °C. The Home app shows every accessory in the iPhone's unit, so without this option the only way to see °C is to switch the whole phone. With it on, the Home app shows the kettle's °C numbers under a °F label: 90 in the Home app heats to 90 °C, and the slider runs `minTemp` to `maxTemp` in whole degrees (fractional limits round inward, and `minTemp` is raised to at least 32). The accessory also reports °F as its display unit, so apps such as Eve label the numbers the same way. HomeKit stores the target on a shifted scale (roughly 4.4 to 37.8 °C for the default 40 to 100, never below 0 °C) and the current temperature on the same scale, so saved scenes, temperature-triggered automations and controllers that display °C won't match the kettle's real temperature. Leave it off if your iPhone uses °C (default: `false`) |
| `pollIntervalHeating` | no | Temperature polling interval while heating, in milliseconds (default: 10000 / 10 seconds) |
| `pollIntervalIdle` | no | Temperature polling interval while idle, in milliseconds (default: 1800000 / 30 minutes) |
| `syncTime` | no | Set the kettle clock to the host system's local time when Homebridge starts and once per day (default: `false`) |
| `timeZone` | no | IANA time zone name used for clock sync, e.g. `Europe/London`. Blank = the Homebridge host timezone |

The plugin polls the kettle at `pollIntervalHeating` while HomeKit shows it as
heating, and at `pollIntervalIdle` otherwise. HomeKit-visible heating covers both
the heater running and the kettle holding water at the setpoint, so a kettle that
has boiled and settled into a keep-warm window is still watched closely — that is
exactly the state in which you might switch it off, and the change has to arrive
in seconds rather than at the end of the idle interval. A kettle that is switched
off, standing by on its base or sitting in a menu only touches `/temp` at the
(potentially much longer) idle interval. HomeKit characteristic reads are served
from the last poll, and a live read only happens before the first successful poll,
so reads never wait on the kettle. Both intervals are configured per kettle.

The classification comes from the firmware's own state names:

| Firmware `state` | HomeKit | Poll cadence |
|---|---|---|
| `S_Heat`, `S_StartupToTempr` (ramping to the setpoint), `S_Calib_Started` | Heating | `pollIntervalHeating` |
| `S_Hold` (keep-warm at the setpoint) | Heating | `pollIntervalHeating` |
| `S_Off`, `S_Standby` (powered on, nothing running), `S_OnOff`, `S_HeatOff`, `S_Finished`, `S_TIMEOUT`, `S_NoWater`, `S_FAIL`, the menu/clock states, the OTA states, `S_Calib_Halted`/`_aborted`/`_finish` | Off | `pollIntervalIdle` |
| unreachable, unreadable, or a state name this plugin does not know | last known value | `pollIntervalHeating` for six reads, then `pollIntervalIdle` |

Anything the user does from HomeKit is reported back immediately, without waiting
for the next read: switching the kettle on or setting a setpoint publishes
*Heating* and moves polling to `pollIntervalHeating` for up to 30 seconds, so the
state and the rising temperature arrive in seconds. Switching it off publishes
*Off* and takes one confirmation read at `pollIntervalHeating` before resting at
`pollIntervalIdle`. Changes made at the kettle itself are picked up at the next
poll of the cadence it is currently in. Reads that yield no usable state are
retried at `pollIntervalHeating` six times and then rest, so a kettle that cannot
be read never polls fast forever — including one that was heating and then dropped
off the network.

Each kettle logs the cadence it resolved when Homebridge starts, which makes a
stale deployment or a surprising interval obvious from the log rather than from a
packet capture:

```
[StaggKettle] Kettle: homebridge-stagg-ekg-pro v1.2.5, reading /temp every 10000ms
while heating or holding temperature and every 900000ms otherwise.
```

### State changes and timeouts

The poll loop is a four-state machine: every tick is one `GET /temp`, and the state
the kettle reports decides both the HomeKit value and the delay until the next tick.
A command from HomeKit shortcuts into the same machine — it publishes immediately
rather than waiting for a tick, then takes a confirmation read at the fast cadence.

```mermaid
flowchart TD
    START(["Homebridge starts: setclock, then the first tick"])

    TICK{"tick: GET /temp<br/>5 s fetch timeout,<br/>legacy state CLI as the fallback"}

    HEATING["HEATING<br/>S_Heat, S_StartupToTempr, S_Calib_Started<br/>HomeKit: Heating to the target<br/>next tick: pollIntervalHeating (10 s)"]

    HOLDING["HOLDING<br/>S_Hold, keep-warm at the setpoint<br/>HomeKit: Heating to the target<br/>next tick: pollIntervalHeating (10 s)"]

    RESTING["RESTING<br/>S_Off, S_Standby, S_OnOff, S_HeatOff, S_Finished,<br/>S_TIMEOUT, S_NoWater, S_FAIL, the menu and clock states,<br/>the OTA states, calib halted/aborted/finish<br/>HomeKit: Off<br/>next tick: pollIntervalIdle (1800 s default)"]

    UNKNOWN["UNKNOWN<br/>no reply, HTTP error, malformed JSON,<br/>or an unrecognised S_* name<br/>HomeKit: keeps the last known value<br/>next tick: pollIntervalHeating (10 s)<br/>budget: 6 reads"]

    START --> TICK

    TICK -->|"heater running"| HEATING
    TICK -->|"S_Hold"| HOLDING
    TICK -->|"at rest"| RESTING
    TICK -->|"unusable read"| UNKNOWN

    HEATING -->|"water reaches the setpoint"| HOLDING
    HEATING -->|"powered off at the kettle"| RESTING
    HEATING -->|"reads stop answering"| UNKNOWN
    HOLDING -->|"hold window ends"| RESTING
    HOLDING -->|"switched off at the kettle"| RESTING
    HOLDING -->|"reads stop answering"| UNKNOWN
    RESTING -->|"started at the kettle"| HEATING
    UNKNOWN -->|"1st-6th retry"| UNKNOWN
    UNKNOWN -->|"7th unusable read: budget spent"| RESTING

    ON{{"HomeKit: on"}}
    TARGET{{"HomeKit: set a target"}}
    OFF{{"HomeKit: off"}}
    FAILED{{"command failed"}}

    ON -->|"setstate S_Heat; publish Current=1/Target=1 at once"| HEATING
    TARGET -->|"settempr + setstate S_Heat; echo the °C;<br/>publish Current=1/Target=1 at once"| HEATING
    OFF -->|"setstate S_Off; publish Current=0/Target=0 at once;<br/>one confirmation tick in 10 s"| RESTING
    FAILED -->|"SERVICE_COMMUNICATION_FAILURE;<br/>the tile reverts, cadence unchanged"| RESTING
```

The same diagram as a standalone file: [`docs/polling-flow.mmd`](docs/polling-flow.mmd).

| Timeout | Value | Where it applies |
|---|---|---|
| `pollIntervalHeating` | default 10 000 ms | `/temp` cadence while HomeKit shows heating (heater or hold), during retries, and after a HomeKit command |
| `pollIntervalIdle` | default 1 800 000 ms | `/temp` cadence while resting, and the minimum gap between `CurrentTemperature` publishes when nothing is heating |
| heat confirmation window | 30 000 ms | how long a HomeKit start command holds the fast cadence without the kettle confirming |
| switch-off confirmation | one tick | single fast read after a HomeKit stop, then straight back to idle |
| unknown-read budget | 6 reads (60 s at the defaults) | consecutive unusable reads before the loop rests; bounds the fast cadence in every case |
| HTTP fetch | 5 000 ms | every `/temp` and `/cli` request; a failed `/temp` falls back to the legacy `state` CLI |
| clock sync | at startup, then every 24 h | the first `/temp` tick waits for the initial `setclock` so it cannot queue behind it |

#### Measured against the diagram

Captured on the LAN with `tcpdump` while the kettle boiled, held and was switched
off, configured with `pollIntervalHeating: 10000` and `pollIntervalIdle: 900000`:

| Edge in the diagram | Measured on the wire |
|---|---|
| set a target from HomeKit | `setsetting settempr <whole °F>` and `setstate S_Heat` back to back; the next read reports that setpoint |
| `S_Heat` ramp, then `S_Hold` | 30 consecutive fast reads, gaps 10.1-10.4 s (mean 10.11 s), across the ramp *and* the whole keep-warm window |
| HomeKit switch-off | `setstate S_Off`, then exactly one confirmation `/temp` 7.4 s later |
| switched off at the kettle | keep-warm on one tick, `S_Off`/`pwm=-10` on the next, so HomeKit flips within one heating interval |
| resting afterwards | next `/temp` 900.11 s later, and not one other request to the kettle in between |

### Target temperature precision

The kettle stores its setpoint in whole degrees Fahrenheit, so a HomeKit target
entered in °C is quantised to ~0.56 °C steps: 93 °C is held as 199 °F and the
kettle reports it back as 92.7778 °C. The plugin echoes the °C value you set for
as long as the kettle reports that same stored setpoint, so HomeKit keeps showing
93 °C instead of 92.8 °C. As soon as the reported target moves somewhere else —
turned on the kettle's dial, for example — the kettle's own value is reported
again, at the next read or poll.

## Firmware analysis

The HTTP interface this plugin uses was reverse engineered from the kettle's firmware
images. The full write-ups live in the
[project wiki](https://github.com/tomtastic/homebridge-stagg-ekg-pro/wiki), one page per release:

| Firmware | Analysis | Highlights |
|---|---|---|
| 1.2.26 | [v1.2.26 analysis](https://github.com/tomtastic/homebridge-stagg-ekg-pro/wiki/1.2.26) | Current firmware. Google Cloud IoT Core removed — the only remote dependency is the Fellow OTA server, which now also receives session telemetry. Kettle state is JSON at `GET /temp` (the CLI no longer prints `state`). Adds a triac thermal model, plateau/fast-rise boil heuristics, user calibration and direct heater-test/PWM endpoints. |
| 1.1.76SSP | [v1.1.76SSP analysis](https://github.com/tomtastic/homebridge-stagg-ekg-pro/wiki/1.1.76SSP) | Feature update over v1.1.75SSP: local `/upload` and `/uploadfw` firmware upload, RSA-PSS-signed OTA, an 8-language UI, factory reset, and the new `settempr`, altitude and units CLI commands. |
| 1.1.75SSP | [v1.1.75SSP analysis](https://github.com/tomtastic/homebridge-stagg-ekg-pro/wiki/v1.1.75SSP) | Baseline teardown: ESP32 architecture, cloud MQTT connectivity, the local HTTP API and observed CLI commands, device states, BLE GATT and default credentials. |

Every page covers the local HTTP/CLI interface, the BLE GATT services and Wi-Fi provisioning,
the cloud and OTA endpoints, firmware/ELF hashes for identification, and the changes from the
previous release.

## Wi-Fi CLI

Talks directly to the EKG Pro's built-in HTTP CLI (`/cli?cmd=...`). Requires firmware that supports `setstate` and `setsetting settempr`.

Firmware 1.2.26+ no longer prints `state` output from the CLI endpoint and instead serves the kettle state as JSON at `GET /temp` (e.g. `{"temp":24.86,"temp_set":93.0,"state":"S_Off"}` with °C values and the same `S_*` state tokens). The plugin reads `/temp` first and falls back to the legacy `state` CLI text for older firmware, so both are supported. Control commands (`setstate`, `setsetting`) are unchanged.

The firmware emits a bare `nan` for `temp` (invalid JSON) when the sensor has no reading, for example while the kettle is off its base. The plugin sanitizes this and keeps reporting the last known temperature; the kettle state and target remain available in that situation. If the kettle state cannot be read at all (e.g. a transient `/temp` failure on firmware 1.2.26, where the legacy `state` CLI no longer prints anything), the plugin reports a HomeKit communication failure so the last known values are kept rather than logging a plugin error.

Set `syncTime` to `true` to synchronize the kettle clock with the local time of the system running Homebridge during module initialization and once every 24 hours. The plugin uses the kettle's `setclock` CLI command.

Clock sync uses the host timezone by default, which is UTC in most Docker containers. Set `timeZone` to an IANA zone name (e.g. `Europe/London`, `America/New_York`) to set the kettle clock to a specific zone instead. An unrecognised name is logged once when Homebridge starts and clock sync falls back to the host timezone.

## Homebridge UI

A config schema is included — use the graphical form in Homebridge Config UI X to configure the plugin.

## Releasing

Releases go through the `publish` workflow, which runs the test suite when a `v*` tag is pushed and then:

- publishes `@tomtastic/homebridge-stagg-ekg-pro` to GitHub Packages (built-in `GITHUB_TOKEN`), and
- stages `homebridge-stagg-ekg-pro` on npmjs (`npm stage publish`, using the `NPM_TOKEN` repository secret).

npm is deprecating direct publishing by CI tokens (January 2027), so a staged version is not live until a maintainer promotes it — each release ends with one interactive approval.

1. Create a granular access token on npmjs: Access Tokens → *Generate New Token* → select the `homebridge-stagg-ekg-pro` package with **Read and write (stage only)**. Add it to the repository as the `NPM_TOKEN` secret (Settings → Secrets and variables → Actions).
2. Cut the release:

```
git commit -am "Bump version"   # bump "version" in package.json first
git tag v1.1.2
git push tomtastic main v1.1.2
```

3. Approve the staged version on npmjs. This requires the `trcm` npm account (with 2FA enabled) to be logged in locally — `npm login` once — and the code from your authenticator app. `npm stage list` shows the pending stage and its id:

```
npm stage list
npm stage approve <stage-id> --otp <code>
```

`npm stage view <version>` and `npm stage download <version>` let you inspect a stage before approving; `npm stage reject <version>` discards it. Once approved the version is live on npmjs and Homebridge UI shows the update. Each release needs a new version — republishing an existing version fails.

## Telemetry sent on every boil

Every heat session ends with the kettle POSTing a summary to Fellow:

```
https://qhderznbzup.firmware.fellowproducts.com/send_metrics
```

Firmware 1.2.26 moved this onto the firmware-update host when it dropped Google Cloud IoT Core. There is no switch for it — the on-screen menu has no toggle, no CLI command disables it, and the only related NVS flag (`otadis`) governs OTA rather than metrics. It also runs whether or not you ever pair the kettle with the Fellow app: the request carries device identifiers, not account credentials.

### What leaves the kettle

Apart from the destination and the TLS wrapper, this is the request the kettle sends at the end of an ordinary 96 °C guided boil:

```http
POST /send_metrics HTTP/1.1
User-Agent: ESP32 HTTP Client/1.0
Host: qhderznbzup.firmware.fellowproducts.com
id: b8b0000000000bdfa0000000000e21e
mac: xx:xx:xx:xx:xx:xx
Content-Type: application/json
Content-Length: 494

{
    "device_name": "EKG-xx-xx-xx",
    "fw_version": "1.2.26",
    "mode": "guided",
    "target_temp_c": 96.11,
    "time_to_relay_ms": 0,
    "time_to_target_ms": 0,
    "overshoot_c": 0.0,
    "triac_temp_c": 25.0,
    "temp_noise_c": 0.02,
    "calibration_c": 1.25,
    "altitude_raw": 32768,
    "no_water_events": 0,
    "session_duration_ms": 21390,
    "uptime_s": 14895,
    "heap_free": 4082938,
    "heap_min_free": 4056022,
    "heap_largest_block": 3997696,
    "reset_reason": "sw",
    "wifi_rssi": -50,
    "start_temp_c": 35.61,
    "volume_ml": -1,
    "fast_rise_max_c": 0.16,
    "fast_rise_raw_max_c": 4.38
}
```

On the OTA path the same client adds `fwv` (firmware version), `ota-enabled` and `region` (derived from the language setting).

| Field | Meaning |
|---|---|
| `id`, `mac`, `device_name` | A stable 128-bit device identifier, the interface MAC (`24:dc:c3` is the Espressif module OUI), and the advertised name built from its last three octets |
| `calibration_c` | The offset from the last calibration — 1.25 °C here. It is not shown on the display, and on 1.2.26 the CLI endpoint returns no command output over HTTP at all, so this upload is the only place the number surfaces |
| `mode`, `target_temp_c`, `start_temp_c` | Boil mode (`guided`/`schedule`/`normal`/`pre-boil`), the setpoint, and the water temperature when the session started |
| `session_duration_ms`, `uptime_s` | How long the session ran and how long the kettle has been powered since its last reset |
| `time_to_relay_ms`, `time_to_target_ms`, `overshoot_c`, `fast_rise_max_c`, `fast_rise_raw_max_c`, `triac_temp_c`, `temp_noise_c` | Internals of the thermal model for that session |
| `no_water_events`, `reset_reason` | Lifted-with-no-water count, and why the ESP32 last restarted (`sw` = software reset) |
| `wifi_rssi`, `altitude_raw` | Signal level, and the altitude setting in raw form |
| `heap_free`, `heap_min_free`, `heap_largest_block` | Free heap in bytes — memory headroom, unrelated to anything the user asked |

### Why it is worth blocking

The `id`/`mac` pairing is fixed for the life of the unit, so every boil adds another timestamped row to a per-kettle history. Session duration plus `uptime_s` plus the arrival time of the upload is enough to sketch when a kitchen is in use and roughly where the kettle sits relative to the router (`wifi_rssi`, `altitude_raw`). `calibration_c`, `temp_noise_c` and `triac_temp_c` are per-unit hardware values — a fingerprint rather than a support requirement. HTTPS protects these values in transit but says nothing about what is collected, how long it is kept, or who can see it afterwards, and the device offers no consent, opt-out, or export path. None of it is needed for the kettle — or this plugin — to work.

### Blocking it on your network

Sinkhole the hostname so the kettle can never reach it. In AdGuard Home (Filters → DNS rewrites, or add the domain to a blocking list):

```
qhderznbzup.firmware.fellowproducts.com  A  0.0.0.0
```

The same line works as a Pi-hole blocked domain, a router DNS override, or a single-machine `/etc/hosts` entry:

```
0.0.0.0 qhderznbzup.firmware.fellowproducts.com
```

The kettle handles this gracefully — it logs `http init failed, dropping metrics` and carries on. Heating, hold, schedules, HomeKit, and the local HTTP interface this plugin uses (`/temp`, `/cli`) are all unaffected.

One caveat: the same host serves firmware updates (`get_ota_device_firmware`, `set_firmware_time`, `confirm_firmware_install`). Temporarily disable the rewrite when you want a firmware update, then put it back.
