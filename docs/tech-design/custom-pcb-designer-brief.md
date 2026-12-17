# Tappy Heroes Hub — Custom PCB Designer Brief

| Field | Value |
| :--- | :--- |
| **Document** | Standalone hardware brief for a PCB designer agent |
| **Product** | Tappy Heroes kid hub (glass + NFC Quest Bands) |
| **Reference prototype** | WT32-SC01 Plus / Panlee ZX3D50CE02S-USRC-4832 |
| **Firmware constraint** | **100% drop-in compatible — no firmware / pin-map changes** |
| **Audience** | PCB / electronics design agent or contractor with **no source-code access** |
| **Self-contained** | Yes — all required pinouts, protocols, and constraints are in this file |
| **Production goal** | Industrial-standard package ready to order from a China fab / EMS (JLCPCB, PCBWay, NextPCB, or turnkey CM) |

---

## How to use this document

Paste **§0 Agent prompt** (below) into your PCB designer agent as the task instruction.  
Keep this whole file attached (or paste §1 onward as “required external information”) so the agent does not need the Hero-Forge git repo.

The agent must produce a **complete manufacturing data package** (§10–§14) that Henry can upload or email to a Chinese PCB + SMT house and get quotes / production without further engineering cleanup.

---

## 0. Agent prompt (copy-paste)

```text
You are a principal hardware + industrial PCB designer (schematic, layout, DFM, NPI).

Design a custom drop-in replacement PCB for the Tappy Heroes kid hub.
The shipping prototype today is WT32-SC01 Plus (ESP32-S3 + 3.5″ IPS + touch + I2S amp).
NFC is an external PN532 (HSU UART) on the rear expansion connector.

NON-NEGOTIABLE CONSTRAINTS
1) 100% firmware-compatible — ZERO code / GPIO remaps. Match the exact GPIO table,
   buses, and protocols in the attached brief.
2) Cost-effective: remove WT32 features the shipping firmware never uses (RS485, etc.).
3) Include a microSD / TF footprint on the firmware-reserved SPI pins (GPIO 38–41),
   marked DNP/optional on the first BOM so cost stays low; populating later must not
   require a PCB respin. (Today’s firmware does not mount SD yet — footprint is for
   a future firmware-only enable.)
4) Future-proof with DNP hooks (NFC power switch, RGB, secure element, battery, antenna)
   without stealing mandatory pins.
5) INDUSTRIAL / PRODUCTION READY: match industry standards (IPC Class 2 minimum for
   consumer electronics; follow IPC-2221/2222 design, IPC-7351 footprints, IPC-A-610
   Class 2 assembly acceptance). Deliver a COMPLETE China-fab-ready manufacturing
   package so the customer can order PCB fab + SMT + (optional) full box-build without
   hiring another engineer to clean files. Prefer parts available on LCSC / JLCPCB
   SMT catalog (or documented Alibaba/Digi-Key equivalents with LCSC crossover).
6) MECHANICAL + AI-AUTOROUTER READY (see §7.4–§7.7): lock mounting holes, USB-C,
   buttons, LEDs/light-pipe lands, NFC tap zone, speaker, LCD FPC, and the FCT
   test-point strip INSIDE Edge.Cuts. Park floating SMT (MCU discretes, most R/C,
   regulators not tied to USB, amp, SD, RGB) OUTSIDE the outline for Quilter-class
   auto-place, OR document locked keep-in regions if Quilter is not used.
7) Mounting: four M2.5 holes (Ø2.7 mm), hole centers 3.5–4.0 mm inset from corners.
8) Test points (bare Cu Ø1.0–1.5 mm, 2.54 mm pitch strip): GND, +3V3 (VCC), TX, RX,
   RESET (EN), SWDIO, SWCLK — plus BOOT and +5V recommended. ESP32-S3 primary flash
   remains USB-CDC; UART0 + EN are mandatory fixture nets (see §7.5).

PRODUCT BEHAVIOR (for context)
- 480×320 LVGL UI, Wi-Fi STA + SoftAP captive portal (SSID Kiddoji-Setup-XXXX),
  MQTT over TLS, USB CDC flash/CLI, PN532 NFC Quest Band UID polls, I2S speaker
  cues + streamed voice notes. Quest complete is NFC-only (not on-screen tap).
- Soft-fail OK for NFC or audio; display + touch + Wi-Fi are critical.

Follow every mandatory row in the pin tables. Do not “clean up” pins. Do not switch
the display to SPI. Do not move touch onto I2C0. Do not drop PSRAM. Do not use
<16 MB flash. Do not require a firmware fork for v1 bring-up.

Validation: existing PlatformIO image for wt32-sc01-plus must flash via USB CDC and
boot UI / SoftAP / I2S / PN532 HSU without source changes.

MANDATORY OUTPUT = ORDERABLE PRODUCTION PACKAGE (see brief §10–§14):
Gerbers + NC drill, IPC-356 netlist, BOM (CSV + XLSX) with LCSC/JLCPCB part #s,
CPL/centroid pick-and-place, stackup, impedance notes if controlled, assembly
drawings (top/bottom), fab notes in English + Chinese, DFM checklist, ICT/FCT
test points + fixtures notes, labeling/serialization, packaging, NPI steps
(prototype → EVT → DVT → PVT → MP), quote-ready vendor brief for a China CM.
```
---

## 1. Product & architecture context

### 1.1 What the hub is
A wall/table kid device with:
- Color touchscreen UI (LVGL)
- NFC wristband / tag taps (Quest Bands)
- Speaker feedback (success / celebrate / voice notes)
- Wi-Fi sync to parent phone PWA + cloud MQTT
- First-time Wi-Fi setup via SoftAP captive portal

### 1.2 Current reference hardware
| Item | Spec |
| :--- | :--- |
| Board | WT32-SC01 Plus (Panlee ZX3D50CE02S-USRC-4832) |
| MCU module (datasheet family) | WT32-S3-WROVER-style ESP32-S3 with flash + PSRAM |
| Display | 3.5″ IPS, ST7796UI/ST7796S, **480×320** landscape UI |
| Touch | FT6336U (FT5x06 class), I2C 0x38 |
| Audio | Onboard I2S Class-D amp (MAX98357A / NS4168 class), speaker JST |
| NFC | External **PN532**, HSU UART @ 115200 on rear **MX1.25-8P** |
| Storage in shipping FW | **NVS only** (no SD mount, no LittleFS/SPIFFS mount) |
| Battery | **None** (telemetry may report a placeholder mV) |

### 1.3 Doc vs silicon note
Some older narrative docs say “N16R8 / 8 MB Octal PSRAM” or “LittleFS”.  
**For PCB drop-in compatibility, trust this brief’s pin tables and:**
- Flash build size **16 MB**
- PSRAM **Quad (`qio_qspi`)**, practical floor **≥2 MB**
- Runtime storage = **NVS**; SD is a **future** path on reserved SPI pins

---

## 2. MCU / memory / USB (must match firmware build)

| Requirement | Detail |
| :--- | :--- |
| MCU | ESP32-S3, dual-core, 240 MHz |
| Flash | **≥ 16 MB**. Dual OTA app slots (≈6.25 MB each) + NVS + otadata + unused spiffs region (`default_16MB.csv` style) |
| PSRAM | **Required**. Prefer Quad PSRAM (`qio_qspi`), ≥ 2 MB |
| USB | Native USB Serial/JTAG + **CDC** for flash, serial monitor, DEV CLI |
| Wi-Fi | 2.4 GHz STA + SoftAP |
| BLE | Silicon OK; **unused** in shipping product firmware — do not optimize BOM for BLE |
| Antenna | Prefer module SKU with optional **U.FL / external antenna** for future range |

### 2.1 Boot / strapping (do not break)
| GPIO | Role |
| :--- | :--- |
| **0** | LCD_RS **and** BOOT strapping — must remain boot-safe |
| **45** | Backlight PWM; strapping-sensitive — follow Espressif + WT32 practice |
| **46** | LCD_D1; strapping-adjacent — keep quiet at boot |

Provide physical **BOOT** + **EN/RESET** buttons for factory flash.

### 2.2 Approximate 16 MB partition layout (do not shrink without FW change)

| Region | Typical role |
| :--- | :--- |
| NVS | Wi-Fi, MQTT, household, bands, habits, owner client id, etc. |
| otadata | OTA state |
| app0 | Active firmware (~6.25 MB) |
| app1 | Inactive OTA slot (~6.25 MB) |
| spiffs | Present in table but **not mounted** by shipping FW |

OTA: HTTPS download into inactive slot → verify → mark valid / rollback.

---

## 3. Mandatory GPIO map (clone exactly)

These nets are hard-coded in firmware. **Remapping = firmware rewrite = reject.**

### 3.1 Display — ST7796-family IPS, **8-bit MCU8080 parallel** (NOT SPI)

| GPIO | Net | Notes |
| ---: | :--- | :--- |
| 0 | LCD_RS (DC) | Also BOOT |
| 47 | LCD_WR | Write strobe |
| — | LCD_CS | Tie **CS to GND** (firmware uses `pin_cs = -1`) |
| — | LCD_RD | Leave **unconnected** (`pin_rd = -1`) |
| 4 | LCD_RST | **Shared** with touch reset |
| 9 | LCD_D0 | |
| 46 | LCD_D1 | |
| 3 | LCD_D2 | |
| 8 | LCD_D3 | |
| 18 | LCD_D4 | |
| 17 | LCD_D5 | |
| 16 | LCD_D6 | |
| 15 | LCD_D7 | |
| 45 | LCD_BL_PWM | Active **high**, LEDC ~**21.111 kHz**, PWM channel **7** |
| 48 | LCD_TE | Optional; **unused** by current LovyanGFX config |

**Panel config the FW expects:**
- Driver family: ST7796UI / ST7796S compatible with manufacturer init sequence
- IPS: color invert **ON**, BGR order
- Native memory / panel: **320 × 480**
- UI: `setRotation(3)` → landscape **480 × 320** (180° from previous orientation)
- `offset_rotation = 2`
- Parallel write frequency: **20 MHz**
- Readable bus: false

### 3.2 Touch — FT6336U / FT5x06 class

| GPIO | Net | Notes |
| ---: | :--- | :--- |
| 6 | TOUCH_SDA | |
| 5 | TOUCH_SCL | |
| 7 | TOUCH_INT | Active low |
| 4 | Shared RST with LCD | Touch `pin_rst = -1` in LGFX (reset via LCD GPIO 4) |

| Parameter | Value |
| :--- | :--- |
| I2C address | **0x38** |
| I2C speed | **400 kHz** |
| I2C port | **I2C_NUM_1** (firmware keeps I2C0 free) |
| Coordinate range in driver | x/y 0…320 / 0…480 (before rotation) |

Do **not** put other always-on devices on this touch I2C bus.

### 3.3 Audio — I2S TX only (Class-D amp)

| GPIO | Net |
| ---: | :--- |
| 36 | I2S_BCLK |
| 35 | I2S_LRC / WS |
| 37 | I2S_DOUT |
| — | DIN not used |

| Parameter | Value |
| :--- | :--- |
| Port | I2S_NUM_1 |
| Mode | Master TX |
| Sample format | 16-bit, **stereo frames** (mono expanded in software) |
| Typical rate | **22050 Hz** (also reconfigurable for streamed audio) |
| Amp examples | MAX98357A, NS4168, or equivalent tolerant of standard I2S |
| Speaker | JST-style SPK+ / SPK−; design for ~2–3 W class, 4–8 Ω |

**Known firmware quirk (do not “fix” by remapping):**  
First `i2s_driver_install()` can briefly corrupt the LCD_CAM parallel bus; firmware re-initializes the display after audio init. Keep the same pin mux.

### 3.4 NFC — PN532, primary **HSU UART @ 115200 8N1**

| GPIO | MCU net | PN532 side |
| ---: | :--- | :--- |
| 10 | NFC RX | PN532 **TXD / SDA** |
| 11 | NFC TX | PN532 **RXD / SCL** |
| 12 | NFC IRQ | IRQ (MCU INPUT_PULLUP; FW still timeout-polls today) |
| 13 | NFC RST | Production: true **RSTPD_N** (QFN40 pin 40). Breakouts often expose useless RSTO — do not copy that mistake |

| Parameter | Value |
| :--- | :--- |
| Baud | **115200**, 8N1, no flow control |
| DIP / SEL (HSU mode) | **SEL0=OFF/0**, **SEL1=OFF/0** |
| Power | Stiff **+5 V** to PN532 VCC (RF peaks ~**100–150 mA**) |
| Protocol preference | **HSU UART** (not I2C) — avoids clock-stretch lockups and keeps touch I2C free |
| Product use | ISO14443 UID poll for Quest Bands (payload R/W not required for v1) |

Firmware has an I2C fallback on the **same wires** for DIP misconfiguration. Do **not** rely on I2C in production (conflicts with touch on I2C1).

### 3.5 Full mandatory checklist (required for “FW compatible”)

Must be present electrically:
1. ESP32-S3 + USB CDC + PSRAM + ≥16 MB flash  
2. All parallel LCD GPIOs in §3.1 + BL PWM 45  
3. Touch I2C §3.2  
4. I2S trio §3.3 + amp + speaker connector  
5. PN532 HSU + IRQ + RSTPD_N + 5 V NFC rail §3.4  

---

## 4. Cost-down — remove unused WT32 features

Safe to **omit** from the custom BOM (firmware does not use them):

| Remove | Why |
| :--- | :--- |
| RS485 transceiver + connector (GPIOs 1 / 2 / 42 on WT32) | Unused |
| BLE-centric BOM optimizations | Shipping FW uses Wi-Fi SoftAP, not BLE provisioning |
| Relying on LCD_TE | Named on WT32 but unused by LovyanGFX config |
| Populated SD on first SKU | Footprint yes; **stuff later** |
| Battery / fuel gauge on first SKU | Not supported in FW; DNP only |

**Do not cost-down:** parallel LCD path, FT6336U, I2S amp, PN532 path, USB-CDC, PSRAM, 16 MB dual-OTA flash, backlight PWM, NFC 5 V headroom.

---

## 5. microSD / memory card (required footprint, optional populate)

### 5.1 Firmware-reserved SPI SD pins (already in pinout header)

| GPIO | Net |
| ---: | :--- |
| 41 | SD_CS |
| 40 | SD_MOSI |
| 39 | SD_CLK |
| 38 | SD_MISO |

### 5.2 Design requirements
- Include **microSD or TF** card slot + recommended ESD / series resistors / pull-ups per SD-over-SPI practice.
- Mark the SD subsection **DNP / option** on the v1 ship BOM.
- Keep these four GPIOs free of other functions.
- Prefer **SPI SD** (these pins). Do **not** replace them with SDMMC-only wiring unless you **also** keep 38–41 available — shipping pinout is SPI.

### 5.3 Honest capability statement
| Statement | Truth |
| :--- | :--- |
| “SD works with today’s binary” | **No** — shipping FW never calls `SD.begin` / mounts a filesystem |
| “SD can be enabled later without PCB respin” | **Yes** — if footprint + SPI 38–41 are correct |
| “Large media belongs on SD later” | **Yes** — voice cache, art packs; flash OTA slots stay for firmware |

---

## 6. Power tree

```text
USB-C 5V (4.7–5.5 V)
   ├── 5V_SYS ──► PN532 VCC (via recommended NFC_PWR_EN load switch — DNP OK)
   ├── 5V_SYS ──► I2S amp VIN (per amp datasheet)
   └── Buck/LDO 3V3 ──► ESP32-S3, LCD logic, touch, pull-ups
```

| Topic | Spec |
| :--- | :--- |
| Primary input | USB-C **5 V** |
| Logic | **3.3 V** |
| Battery v1 | Not required |
| NFC rail | Direct/stiff **5 V**; size for RF current pulses |
| Typical display board draw (reference) | ~175 mA class with backlight (order-of-magnitude; measure your panel) |

---

## 7. Connectors & mechanical

### 7.1 Reference NFC expansion (WT32 rear MX1.25-8P) — nets to preserve

Prefer **onboard PN532** or a keyed mezzanine using the same nets (eliminate flying cable).

| Socket pin | Label | GPIO | Signal |
| ---: | :--- | ---: | :--- |
| 1 | +5V | — | PN532 VCC |
| 2 | GND | — | GND |
| 3 | EXT_IO1 | 10 | UART RX ← PN532 TXD/SDA |
| 4 | EXT_IO2 | 11 | UART TX → PN532 RXD/SCL |
| 5 | EXT_IO3 | 12 | IRQ |
| 6 | EXT_IO4 | 13 | RSTPD_N (production) |
| 7 | EXT_IO5 | 14 | Reserved expansion |
| 8 | EXT_IO6 | 21 | Reserved expansion |

### 7.2 Other connectors
| Connector | Notes |
| :--- | :--- |
| USB-C | Power + USB data (CDC / flash) |
| Speaker | 2-pin JST-PH class (≈2.0 mm pitch common); SPK+ / SPK− |
| microSD | §5 |
| Optional debug | BOOT, EN; UART0 pads optional if USB-only flash is reliable |

### 7.3 Antenna / LCD
- Keep **480×320** landscape glass usable as the front UI.
- NFC antenna: kid-tap friendly edge/front; no solid metal under antenna; follow NXP PN532 matching guidance.
- Display FPC / backlight LED driver as required by your chosen ST7796 IPS module — electrical nets must still match §3.1.

### 7.4 Board outline & mounting holes (hub — mandatory)

| Item | Requirement | Why |
| :--- | :--- | :--- |
| Outline | Default **100 × 75 mm** (adjust only with enclosure DXF) | Matches KiCad scaffold + leaves room for 3.5″ glass + NFC |
| Holes | **4× M2.5**, footprint drill **Ø2.7 mm** (`MountingHole_2.7mm_M2.5`) | Clearance for M2.5 into printed bosses |
| Inset | Hole **centers 3.5–4.0 mm** from Edge.Cuts on both axes | Boss wall + fillet; avoids outline DRC |
| Keepout | No SMT inside **Ø10 mm** of hole center; copper pullback ≥0.5 mm | Screw head / boss land / no shorts |
| Plate | Prefer **NPTH** isolated; if PTH, thermal-spoke to GND only | Avoid chassis short through metal insert |
| Load path | USB-C insertion force taken by **shell ribs**, not only nearest screw | Kid cable yank |

Place holes first from the **enclosure boss pattern**, then lock the PCB outline to that pattern.

### 7.5 Factory / debug test-point strip (hub — mandatory)

Provide a linear **pogo-friendly** strip on a service edge (or bottom side under hatch):

| Silk / net | Hub connection | Notes |
| :--- | :--- | :--- |
| **GND** | System GND | End of strip; scope return |
| **VCC** | **+3V3** | Name silk `VCC` optional; net must be +3V3 |
| **TX** | UART0 **TXD** (WROOM pad 37) | MCU→fixture |
| **RX** | UART0 **RXD** (WROOM pad 36) | Fixture→MCU |
| **RESET** | **EN** | Active via reset button topology |
| **SWDIO** | USB-JTAG fixture alias **or** documented MTMS if free | ESP32-S3 primary debug is **USB Serial/JTAG** on D+/D−; do not steal SD GPIOs 38–41 |
| **SWCLK** | USB-JTAG fixture alias **or** documented MTCK if free | Same as above |
| BOOT (rec.) | GPIO0 / LCD_RS | Manual boot / fixture |
| +5V (rec.) | +5V_SYS | Power rail check |

| Pad rule | Spec |
| :--- | :--- |
| Copper | Bare pad **Ø1.0–1.5 mm** ENIG (`TestPoint_Pad_D1.0mm` minimum) |
| Pitch | **2.54 mm** preferred (cheap jigs) |
| Edge clearance | Pad center ≥ **2.5 mm** inside Edge.Cuts |
| Mask | ≥0.5 mm dam between pads |

Primary field programming remains **USB-C CDC**. TPs exist for FCT / UART bring-up / recovery.

### 7.6 Quilter / AI autorouter placement rules (hub)

**Fixed — must stay inside Edge.Cuts (lock before autoroute):**
- 4× mounting holes  
- USB-C + USBLC6 + CC 5.1 kΩ + PTC (USB power entry cluster)  
- BOOT + EN buttons  
- LCD FPC connector  
- Speaker connector  
- NFC connector / PN532 keep-in  
- WS2812 land if used as case light-pipe (else DNP park)  
- Full §7.5 test-point strip  
- Antenna keep-out polygon (no parts)  
- NFC coil keep-out (no solid pour)

**Floating — park outside Edge.Cuts for Quilter auto-place (or inside labeled keep-in regions if not using Quilter):**
- ESP32-S3 module (unless height/antenna forces a fixed pocket — then lock module + keepout)  
- Bulk of R/C discretes  
- I2S amp (keep eventual region away from antenna)  
- NFC P-FET + bulk (near NFC connector region after place)  
- microSD footprint (DNP)  
- Extra decoupling  

**4-layer region intent after place:**
| Region | Contents |
| :--- | :--- |
| RF | Module antenna to board edge; Espressif keep-out |
| Power | USB→5V→LDO→3V3; short stubs to MCU caps |
| Digital | LCD 8080 / touch escapes toward FPC |
| Audio | Amp + speaker away from antenna |
| NFC | Antenna / module; no solid GND under coil |

### 7.7 Companion wearable (Quest Band) — mechanical guidance (future PCB SKU)

Not required to share the hub PCB, but enclosure/system design must plan:

| Topic | Guidance |
| :--- | :--- |
| Mounting | Prefer **snaps / adhesive**; if screws, **2× M1.6** max, never through battery or NFC loop |
| Battery | Thickest cavity; ≥3 mm keepout from any screw |
| NFC coil | Max area on outer/tap face; no steel logos over coil |
| TPs | Mini strip under service hatch: GND, VCC, SWDIO, SWCLK (or USB pads) |
| Antenna | 2.4 GHz keep-out if band has radio; else NFC-only passive tag |

Hub PCB deliverable in this brief remains the **stationary glass hub**; band is a separate design package.

---

## 8. Future hooks (route now, DNP OK)

| Feature | Suggestion |
| :--- | :--- |
| **NFC_PWR_EN** high-side load switch on 5 V NFC | Free GPIO e.g. **14**. Active policy per chosen FET/IC. FW can ignore until coded. **Strongly recommended** for production NFC reliability. |
| True **RSTPD_N** | Already mandatory on GPIO **13** — QFN40 pin 40, 10 kΩ pull-up to 3.3 V, ≥15 ms low pulse |
| WS2812 / status RGB | GPIO **21** + level/power as needed |
| Ambient light | ADC path on a free GPIO (do not steal mandatory pins) |
| Secure element (ATECC608 / SE050) | Dedicated **I2C0** bus (not touch I2C1), DNP |
| Battery + charger + fuel gauge | DNP LiPo / charge IC / gauge; USB-only default |
| External Wi-Fi antenna | U.FL module SKU + keep-out |
| I2S mic (future) | Optional DIN pad near I2S — unused now |
| Expansion header | 3V3 / GND / 5V + documented free GPIOs with ESD |

### 8.1 Production NFC reliability extract (for schematic)

**Problem with hobby PN532 breakouts:**
- Pin labeled RSTO is often **reset output**, not reset input.
- VCC is unswitched → MCU reboot cannot clear a hung PN532.

**Production pillars:**
1. **GPIO power gate** on NFC 5 V (P-FET or load switch e.g. TPS22918/AP2151 class).  
2. **RSTPD_N** wired to GPIO 13.  
3. Prefer **HSU UART** over I2C for host link.

Example P-FET sketch (illustrative — verify polarity for your FET):

```text
+5V_SYS ---- S (P-FET) D ---- +5V_NFC ---- PN532 VCC
               |
              Gate <---- NFC_PWR_EN (via resistor network per FET)
              100k pull to keep default OFF or ON as you choose
+5V_NFC ---- 10uF + 100nF to GND
```

---

## 9. Firmware bring-up expectations (no code changes)

After assembling a board that matches this brief:

1. Flash the existing **PlatformIO `wt32-sc01-plus`** (or equivalent) firmware image over USB CDC.  
2. Display shows LVGL UI at **480×320**; touch navigates.  
3. With empty Wi-Fi NVS, SoftAP **`Kiddoji-Setup-XXXX`** appears; captive portal at **192.168.4.1**.  
4. I2S plays audio cues / streams; LCD recovers after I2S install (known quirk).  
5. PN532 in HSU DIP mode detects ISO14443 UIDs.  
6. Continuity: required GPIOs match §3 exactly.  
7. SD unpopulated: boot unchanged. SD populated: SPI 38–41 electrically healthy for a future mount test.

NFC or audio init failure must not brick the board (FW continues); missing display/touch/Wi-Fi does.

---

## 10. Industrial standards (mandatory)

Design and documentation must meet consumer-electronics industrial practice suitable for Chinese EMS / PCB houses.

### 10.1 Design & documentation standards
| Standard | Apply as |
| :--- | :--- |
| **IPC-2221 / IPC-2222** | Generic / rigid PCB design rules (clearances, annular rings, currents) |
| **IPC-7351** (or IPC-7351B land patterns) | SMD footprints — use manufacturer recommended lands; no hobby “guess” pads |
| **IPC-A-600** | Bare-board acceptance (Class **2** minimum) |
| **IPC-A-610** | Assembled board acceptance (Class **2** minimum; Class 3 only if justified) |
| **IPC-J-STD-001** | Soldering process requirements for the CM |
| **IPC-7351 / manufacturer datasheets** | Footprints for connectors, modules, QFN (thermal pads + vias) |
| **Gerber RS-274X** + **Excellon** drill | Fab data exchange |
| **IPC-356** | Netlist for fab AOI / electrical test |
| **ODb++ or IPC-2581** | Optional advanced package (nice-to-have alongside Gerbers) |
| **RoHS / REACH** | All BOM lines RoHS; flag any exemption |
| **UL 94 V-0** | PCB laminate flammability (standard FR-4 is fine; state in fab notes) |
| **ISO 9001 CM preferred** | Prefer fab/assembly houses with quality system |

### 10.2 Typical fab capability to design for (China mid-volume friendly)
Design so **JLCPCB / PCBWay / NextPCB**-class process can build without exotic fees unless justified:

| Parameter | Target (prefer) |
| :--- | :--- |
| Layers | **4-layer** recommended (signal / GND / PWR / signal); 2-layer only if proven EMI-safe (unlikely with parallel LCD + Wi-Fi + NFC) |
| Material | FR-4, Tg ≥ 150 °C (Tg170 preferred for lead-free reflow) |
| Thickness | 1.6 mm default (state if different for mechanical fit) |
| Copper | 1 oz outer / 1 oz inner (upgrade power pours if needed) |
| Min trace / space | ≥ 0.15 mm (6 mil) preferred; never below house capability without note |
| Min drill | ≥ 0.3 mm finished preferred |
| Solder mask | LPI, green (or black if cosmetic — state), **no** tented vias over QFN thermal if CM requires open |
| Silkscreen | White; reference designators legible; polarity marks on diodes/ICs/electrolytics |
| Surface finish | **ENIG** preferred for fine pitch / USB / NFC; HASL lead-free OK if all parts allow |
| Impedance | Control USB D+/D− (~90 Ω diff) if on PCB; document stackup |
| Edge | Prefer no castellated unless module-on-carrier; keep board outline DXF |

### 10.3 RF / EMC / safety (industrial expectations)
- Solid **GND plane** under ESP32-S3 / antenna keep-out per module datasheet.
- USB ESD (e.g. USBLC6 / equivalent) on D+/D−/VBUS as appropriate.
- Series resistors / ESD on SD, display FPC, NFC UART as needed.
- Decoupling: 100 nF + bulk per IC; NFC 5 V stiff ceramics near PN532.
- Creepage/clearance for 5 V / USB connector per consumer practice.
- Mark **FCC/CE intentional radiator** path: if using a **pre-certified ESP32-S3 module** (WROOM/WROVER class), keep module antenna / keep-out identical to module guide to leverage modular approvals where possible. Bare die ESP32-S3 chip-down requires full RF certification — **prefer module** for first MP unless cost model forces chip-down later.

---

## 11. China production package (must be complete enough to order)

Henry will send this package to a company in China (PCB fab + SMT, optionally full turnkey).  
**Every item below is required** unless marked optional.

### 11.1 Folder structure to deliver

```text
TappyHeroes_Hub_PCB_<REV>/
├── 00_README_ORDERING.md          # English + Chinese: how to quote & build
├── 01_Schematic/
│   ├── schematic.PDF              # Searchable PDF, all pages
│   └── source/                    # KiCad 8 / Altium project
├── 02_PCB_Fab/
│   ├── Gerber/                    # RS-274X
│   ├── Drill/                     # Excellon + tool list
│   ├── IPC-356.net
│   ├── stackup.pdf                # Layer stack, copper, dielectric, impedance
│   ├── fab_notes_EN.pdf
│   ├── fab_notes_ZH.pdf           # 中文工艺说明
│   └── board_outline.DXF
├── 03_Assembly_SMT/
│   ├── BOM_ship.csv               # v1 cost-down populate
│   ├── BOM_ship.xlsx
│   ├── BOM_full.csv               # includes DNP options stuffed
│   ├── CPL_top.csv                # centroid / pick-and-place
│   ├── CPL_bottom.csv
│   ├── assembly_top.pdf           # refdes + polarity
│   ├── assembly_bottom.pdf
│   ├── 3D_step.STEP               # optional but preferred
│   └── paste_stencil_notes.pdf
├── 04_Mechanical/
│   ├── keepout_2d.DXF
│   ├── lcd_fpc_connector_spec.pdf
│   ├── speaker_jst_spec.pdf
│   └── enclosure_fit_notes.pdf    # if known; else “TBD enclosure”
├── 05_Test_QA/
│   ├── test_points.xlsx           # net, XY, purpose
│   ├── ICT_FCT_plan.md            # power rails, USB enum, display, NFC UID, audio beep
│   └── golden_sample_checklist.md
├── 06_Labeling_Packaging/
│   ├── silkscreen_labels.pdf
│   ├── serial_number_format.md
│   └── carton_label_example.pdf
└── 07_NPI/
    ├── rev_history.md
    ├── EVT_DVT_PVT_plan.md
    └── known_risks.md
```

### 11.2 Gerber / drill naming (common China fab friendly)
Provide clear layer names, e.g.:
- `TH_Hub_<REV>-F_Cu.gbr`, `B_Cu`, `In1_Cu`, `In2_Cu`
- `F_Mask`, `B_Mask`, `F_Silk`, `B_Silk`, `F_Paste`, `B_Paste`
- `Edge_Cuts`
- `PTH.drl`, `NPTH.drl` (or single Excellon with plated flag)

Include a **Gerber viewer screenshot** PDF proving layers align.

### 11.3 BOM columns (mandatory)
CSV **and** XLSX with at least:

| Column | Example |
| :--- | :--- |
| Item | 1 |
| Qty | 2 |
| RefDes | C12, C13 |
| Value / Part number | 100nF 16V X7R 0402 |
| Footprint | C_0402 |
| Manufacturer | Samsung / Murata / … |
| MPN | CL05B104KO5NNNC |
| **LCSC** | C14663 (or blank + Digi-Key) |
| **JLCPCB SMT part #** | if using JLC assembly |
| DNP | Y/N |
| Populate in “ship” SKU | Y/N |
| Populate in “full” SKU | Y/N |
| Voltage / tolerance | |
| Notes | substitute OK list |

Rules:
- Prefer **LCSC / JLCPCB basic+extended** parts for first MP.
- Every unique line needs a real MPN (no “capacitor 100n”).
- Mark **critical** parts (ESP32-S3 module, ST7796 panel, FT6336U, PN532, amp) — no silent substitutes without Henry approval.
- Separate **PCB fab qty** from **SMT assembly qty** instructions.

### 11.4 Centroid / CPL (pick-and-place)
CSV with: `RefDes, Layer (Top/Bottom), X(mm), Y(mm), Rotation(deg), Value`  
Origin: board lower-left or documented datum matching fab notes.  
Rotations must match the CM’s convention — **document the convention** (KiCad vs JLCPCB).

### 11.5 Fab notes (EN + ZH) must include
- Board size (mm), thickness, layer count, copper weight  
- Surface finish (ENIG / HASL)  
- Solder mask / silkscreen colors  
- Min trace/space/drill  
- Impedance requirements (USB)  
- Blind/buried vias: **none** preferred  
- Edge plating / castellations: none unless specified  
- UL mark / date code / PB-FREE marking if required  
- Panelization preference: **CM to propose**; provide single-board outline + suggested v-cut/stamp-hole notes  
- Electrical test: flying probe / fixture  

### 11.6 Assembly notes
- Lead-free reflow profile class (IPC)  
- Moisture sensitive devices (MSD levels) for modules  
- QFN / BGA: X-ray sample rate suggestion  
- Hand-solder / press-fit: none preferred  
- Press LCD FPC / connector torque notes if applicable  
- Torque/support for USB-C mechanical  

### 11.7 Test plan for factory (FCT — minimum)
After SMT, each board (or sample rate for EVT) must support:
1. USB 5 V present; 3.3 V rail in range  
2. USB CDC enumerates  
3. Flash golden firmware (scripted)  
4. Display shows UI; touch responds  
5. SoftAP beacon visible  
6. I2S beep / cue audible  
7. PN532 reads a known test tag UID  
8. Optional: SD detect if stuffed  

Provide **test point XY map** for the §7.5 strip: GND, +3V3 (VCC), TX, RX, RESET (EN), SWDIO, SWCLK, plus BOOT and +5V. Include pogo pitch (2.54 mm) and side (top service edge vs bottom).

### 11.8 Ordering quantities & NPI stages
Document recommended path:

| Stage | Qty (typical) | Goal |
| :--- | :--- | :--- |
| EVT | 5–10 | First light, FW drop-in proof |
| DVT | 20–50 | DFM fixes, thermal, NFC yield |
| PVT | 50–100 | Line process freeze |
| MP | 500+ | Mass; locked BOM |

Include rough **target unit PCB+SMT cost** estimate bands for 100 / 500 / 1000 pcs (agent should estimate with LCSC pricing).

### 11.9 Vendor brief (Chinese CM cover letter)

Include a one-page `00_README_ORDERING.md` with:

**English**
> Please quote: (1) bare PCB, (2) PCB + SMT top/bottom, (3) optional turnkey with sourced parts.  
> Design files are in this ZIP. Follow fab_notes_ZH.pdf. Class 2 IPC-A-610.  
> Critical MPNs must not be substituted without written approval.  
> First build: EVT qty ___. Lead time and DFM feedback within 48–72 hours preferred.

**中文（给工厂）**
> 请报价：（1）光板，（2）SMT贴片（含钢网），（3）可选一站式代采。  
> 按 `fab_notes_ZH.pdf` 生产，IPC-A-610 **Class 2**。  
> BOM中标注 Critical 的物料不得擅自替换。  
> 首单 EVT 数量：___。请在 48–72 小时内返回 DFM 与交期。

List contacts placeholder: Henry / company / email / WeChat.

### 11.10 Compliance / certifications (plan, not necessarily finish in EVT)
| Item | Note |
| :--- | :--- |
| FCC / CE / IC | Prefer **pre-certified module** to simplify first MP |
| RoHS / REACH | BOM compliant |
| USB-IF | Not required for private product; still follow USB-C CC hardware correctly |
| Children’s product | Enclosure/mechanical may need CPSIA / toy standards later — call out as **system-level**, not PCB-only |
| Battery | N/A for v1 ship SKU |

---

## 12. Design deliverables checklist (engineering + factory)

### 12.1 Engineering
- [ ] Block diagram  
- [ ] Power tree (5 V / 3.3 V / gated NFC 5 V)  
- [ ] Complete schematic PDF + source  
- [ ] Pin matrix vs §3 (empty diff on required nets)  
- [ ] Risk register: I2S↔LCD_CAM, NFC RF current, GPIO0 boot, CS-GND, RSTO vs RSTPD_N  
- [ ] Bring-up procedure matching §9  

### 12.2 Factory-ready (China order)
- [ ] Gerbers + Excellon + IPC-356  
- [ ] Stackup + fab notes EN/ZH  
- [ ] BOM ship + BOM full (CSV/XLSX) with LCSC / JLC columns  
- [ ] CPL top/bottom with rotation convention documented  
- [ ] Assembly drawings top/bottom  
- [ ] Paste stencil notes  
- [ ] Test point list + FCT plan  
- [ ] Panelization suggestion  
- [ ] Ordering README EN/ZH  
- [ ] NPI (EVT→MP) plan + rev history  
- [ ] 3D STEP (preferred)  
- [ ] Quote estimate table (100/500/1000)  

---

## 13. Explicitly out of scope / reject criteria

Reject designs that:
- Remap any mandatory GPIO “for cleanliness”
- Convert the LCD to SPI / RGB without a firmware project
- Move touch to I2C0 or share it with PN532 I2C
- Drop PSRAM or use &lt;16 MB flash
- Require a custom firmware branch for first light
- Omit the SPI SD footprint on 38–41
- Copy hobby PN532 **RSTO** instead of **RSTPD_N**
- Starve the NFC 5 V rail
- Deliver only a “concept schematic” without Gerbers/BOM/CPL
- Use non-orderable fantasy part numbers with no LCSC/Digi-Key crossover
- Ignore IPC Class 2 / DFM for Chinese mid-volume houses
- Chip-down ESP32-S3 without calling out full RF certification cost/schedule
- Omit the four M2.5 corner mounting holes or place them &lt;3 mm from Edge.Cuts
- Omit the §7.5 FCT test-point strip (GND / VCC / TX / RX / RESET / SWDIO / SWCLK)
- For Quilter handoff: leave USB/buttons/holes/TPs outside the outline, or leave all discretes mixed with no fixed/float split

---

## 14. Quick reference — complete pin table

| GPIO | Function | Required? |
| ---: | :--- | :--- |
| 0 | LCD_RS / BOOT | **Yes** |
| 3 | LCD_D2 | **Yes** |
| 4 | LCD_RST + touch reset share | **Yes** |
| 5 | TOUCH_SCL | **Yes** |
| 6 | TOUCH_SDA | **Yes** |
| 7 | TOUCH_INT | **Yes** |
| 8 | LCD_D3 | **Yes** |
| 9 | LCD_D0 | **Yes** |
| 10 | NFC UART RX | **Yes** |
| 11 | NFC UART TX | **Yes** |
| 12 | NFC IRQ | **Yes** |
| 13 | NFC RSTPD_N | **Yes** |
| 14 | Expansion (NFC_PWR_EN or ALS) | Hook |
| 15 | LCD_D7 | **Yes** |
| 16 | LCD_D6 | **Yes** |
| 17 | LCD_D5 | **Yes** |
| 18 | LCD_D4 | **Yes** |
| 21 | Expansion (WS2812) | Hook |
| 35 | I2S_LRC | **Yes** |
| 36 | I2S_BCLK | **Yes** |
| 37 | I2S_DOUT | **Yes** |
| 38 | SD_MISO | Footprint |
| 39 | SD_CLK | Footprint |
| 40 | SD_MOSI | Footprint |
| 41 | SD_CS | Footprint |
| 45 | LCD_BL_PWM | **Yes** |
| 46 | LCD_D1 | **Yes** |
| 47 | LCD_WR | **Yes** |
| 48 | LCD_TE | Optional / unused today |

---

## 15. One-line summary

**Design a cheaper ESP32-S3 hub PCB that is a pin-compatible clone of the Tappy Heroes WT32-SC01 Plus firmware map (parallel ST7796 + FT6336U + I2S amp + PN532 HSU), omit unused WT32 features, include an unpopulated SPI microSD on GPIOs 38–41 plus DNP future hooks, lock mechanicals (M2.5 holes, USB, buttons, FCT TP strip) for enclosure + Quilter, meet IPC Class 2 industrial practice, and hand Henry a complete China-fab-ready Gerber/BOM/CPL/test package he can order for production without further cleanup.**

---

*End of brief. This file is intentionally self-contained for agents without repository access.*
