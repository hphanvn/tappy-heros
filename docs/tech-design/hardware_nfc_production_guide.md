# Tappy Heroes — Production Hardware & Firmware Guide: PN532 NFC Reliability

**Document Version:** 1.0.0  
**Target Hardware:** ESP32-S3 / WT32-SC01 Plus & Custom Production Mainboard  
**Target Peripheral:** NXP PN532 Near Field Communication (NFC / RFID) Subsystem  
**Audience:** Hardware Engineers, Embedded Firmware Developers, QA & Production Engineers  

---

## 1. Executive Summary & Root Cause Analysis

In consumer-facing interactive hardware (such as smart toys, kiosks, and habit trackers), the NFC tap interface is a primary interaction surface. If a user taps their wristband or card and the device fails to respond, customer trust is immediately broken. 

During bench testing and prototype validation of the PN532 over I2C, a specific failure mode was observed:
* The I2C clock line (`SCL`, GPIO 11) is held permanently LOW (0.0V) by the PN532.
* Wire transactions fail with `Error 263` (I2C transaction timeout / arbitration failure).
* Software reboots of the host ESP32 (`ESP.restart()`) fail to resolve the lockup because the PN532 remains powered and maintains its internal state.
* The only manual remedy is physically unplugging USB power for 3–5 seconds.

```
+-----------------------------------------------------------------------------+
|               HOW THE PN532 I2C LOCKUP OCCURS IN PROTOTYPES                 |
+-----------------------------------------------------------------------------+
| 1. ESP32 sends InListPassiveTarget (RF scan) command over I2C               |
| 2. ESP32 times out (e.g. 50ms) and aborts transaction                       |
| 3. PN532 completes RF scan (150-250ms) and puts response packet in FIFO     |
| 4. PN532 asserts SCL LOW (I2C Clock Stretching) waiting for host to read   |
| 5. Host never drains FIFO -> PN532 holds SCL at 0V indefinitely             |
| 6. Breakout board "RSTO" is an OUTPUT, not reset input -> MCU cannot reset  |
| 7. Power rail is unswitched +5V -> MCU reboot does NOT power-cycle PN532    |
| RESULT: Device bricked until end customer physically unplugs power          |
+-----------------------------------------------------------------------------+
```

This guide details the **hardware design specifications**, **firmware avoidance architecture**, and **multi-tiered autonomous recovery state machine** required to ensure zero unrecoverable NFC failures in mass production.

---

## 2. Production Hardware Architecture (PCB Level)

Off-the-shelf breakout modules (e.g. Elechouse PN532 V3 clones) are designed for hobbyists and contain critical design flaws that must be corrected on custom production PCBs:
1. **No External Reset Input:** The pin labeled `RSTO` on breakouts is a **Reset Output** from the PN532 (driven by the chip to reset external smartcard peripherals), *not* a reset input! The true active-low reset pin is `RSTPD_N` (Pin 40 of the QFN40 package), which breakouts leave unconnected or tied high.
2. **Unswitched Power Rail:** Breakouts tie $V_{\text{CC}}$ directly to the 5V or 3.3V rail. If the PN532 internal 80C51 microcontroller halts or enters an unrecoverable state, power cannot be cut.

### 2.1 Pillar 1: GPIO-Controlled Power Gating (High-Side Load Switch)

**Mandatory Requirement for Production PCB:**  
The PN532 power rail ($V_{\text{CC\_NFC}}$) must be powered through a high-side P-channel MOSFET or an integrated load switch controlled by an ESP32 GPIO (`NFC_PWR_EN`).

```
                              +5V (System Rail)
                                    │
                                ┌───┴───┐
                                │   S   │
                         100k ┌─┤ P-FET ├─┐  (e.g., DMG2305UX / AO3401A)
                        ┌─────┤ │   D   │ │
                        │     └───┬───┬─┘ │
                        │         │   │   │
                        │         │   └───┘
   ESP32-S3             │         │
   GPIO (NFC_PWR_EN) ───┤         ├────────────► +5V_NFC (To PN532 LDO)
   (Active LOW on Gate) │         │
                        │        === 10uF Ceramic + 100nF Decoupling
                       GND        │
                                 GND
```

#### Recommended Load Switch IC Alternative:
Instead of discrete MOSFETs, use an ultra-compact integrated load switch with slew rate control and reverse current protection:
* **Texas Instruments TPS22918** (or **TPS22919**): $SOT-23-6$ / $WSON$, 1.0V to 5.5V, $50\text{ m}\Omega$ on-resistance, active-high enable (`ON` pin), quick output discharge (QOD).
* **Diodes Inc AP2141 / AP2151**: USB power switch with thermal and short-circuit protection.

#### Why Power Gating is the Gold Standard:
* **100% Guaranteed Self-Healing:** If firmware detects a bus fault or unresponsive chip, the MCU drives `NFC_PWR_EN` LOW for 20ms and restores power. The PN532 performs a cold boot and re-enters normal operational state with zero user intervention.
* **Sleep Power Conservation:** In energy-saving sleep mode, the PN532 (which draws ~15–30 mA idle and ~120 mA during RF polling) can be powered down entirely, extending battery/thermal life.

---

### 2.2 Pillar 2: True Hardware Reset Routing (`RSTPD_N`)

On the custom PCB schematic, route **Pin 40 (`RSTPD_N`)** of the PN532 QFN40 package directly to a dedicated ESP32-S3 GPIO:
* Signal Name: `NFC_RSTPD_N`
* Pull-up: 10 k$\Omega$ to $3.3\text{V}$
* Operation: Pull LOW for $\ge 15\text{ ms}$ to force a hard hardware reset of the PN532 internal 80C51 core without power cycling.

---

### 2.3 Pillar 3: Protocol Selection (HSU / UART vs I2C)

In mass-production embedded devices (such as Verifone/Ingenico payment terminals, public transit gates, and access controls), **High-Speed UART (HSU)** or **SPI** is preferred over I2C for the PN532.

| Feature | I2C Mode | HSU (UART) Mode | SPI Mode |
| :--- | :--- | :--- | :--- |
| **Physical Layer** | Open-drain with pull-ups | Push-pull differential / CMOS | Push-pull (MOSI/MISO/SCK/CS) |
| **Clock Stretching** | **YES (Primary point of failure)** | **NONE (Impossible to stretch)** | NONE |
| **Bus Hang Risk** | High (stuck SCL locks bus) | **Zero (Point-to-point)** | Very Low (CS resets SPI engine) |
| **Wire Count** | 2 (SDA, SCL) + IRQ = 3 | 2 (TX, RX) + IRQ = 3 | 4 (SCK, MOSI, MISO, CS) + IRQ = 5 |
| **Noise Immunity** | Sensitive to ESD / RF noise | High (standard UART framing) | High |
| **Recovery Mechanism** | Bit-banged clock pulsing | Clear RX buffer / re-sync preamble | Toggle CS high |

#### Production Standard Implementation:
High-Speed UART (HSU) has been officially adopted across the Tappy Heroes codebase as the primary communication protocol:
* Route ESP32-S3 **GPIO 10 as UART_RX** (connected to PN532 SDA/TXD).
* Route ESP32-S3 **GPIO 11 as UART_TX** (connected to PN532 SCL/RXD).
* Configure DIP switches on PN532: `SW1 = OFF (0)`, `SW2 = OFF (0)` (HSU mode).
* UART operates at 115,200 baud (8N1) via dedicated hardware UART2. If a byte glitch occurs, the protocol engine re-synchronizes on the `00 00 FF 00 FF` frame preamble with zero bus locking and zero clock stretching.

---

### 2.4 Pillar 4: Signal Integrity, Pull-Up Sizing, and ESD Protection

If I2C is retained (e.g. for existing WT32-SC01 Plus hardware):
1. **Pull-Up Resistor Values:**
   - Standard 10 k$\Omega$ pull-ups are too weak for fast edge transitions in the presence of 13.56 MHz RF fields.
   - Use **2.2 k$\Omega$ to 3.3 k$\Omega$** metal film pull-ups to $3.3\text{V}$ on SDA and SCL. This stiffens the bus against RF induction and capacitive loading.
2. **Antenna Area ESD Protection:**
   - When users tap cards, static electricity from fingers transfers into the housing.
   - Place a low-capacitance TVS diode array (e.g. **Semtech USBLC6-2SC6** or **TI TPD4E001**) on SDA, SCL, and IRQ right where the ribbon cable enters the board.
   - Diode capacitance must be $< 3.5\text{ pF}$ to preserve I2C rise times.
3. **Decoupling:**
   - $10\ \mu\text{F}$ X7R ceramic capacitor in parallel with $100\text{ nF}$ located within 5mm of PN532 pin 40 ($V_{\text{DVDD}}$) and pin 27 ($V_{\text{AVDD}}$).

---

## 3. Firmware Failure Avoidance Architecture

Preventing the PN532 from ever locking up requires strict adherence to three software rules.

### Rule 1: Asynchronous IRQ-Driven Polling (Never Poll I2C Synchronously)

**Antipattern (Do NOT use in production):**
```cpp
// DANGEROUS: Repeatedly polls I2C bus while RF is scanning.
// If timeout expires before PN532 finishes, unread data sits in FIFO,
// and PN532 clock-stretches SCL low, hanging future transactions!
bool found = pn532.readPassiveTargetID(PN532_MIFARE_ISO14443A, uid, &len, 100);
```

**Production Pattern:**
```cpp
// 1. Arm detection asynchronously (single command, PN532 immediately returns ACK)
pn532.startPassiveTargetIDDetection(PN532_MIFARE_ISO14443A);

// 2. DO NOT TOUCH THE I2C BUS while PN532 conducts RF scan!
// Wait passively for the hardware IRQ pin (GPIO 12) to drop LOW.
uint32_t t0 = millis();
while (digitalRead(PIN_NFC_IRQ) != LOW && (millis() - t0 < 300)) {
    vTaskDelay(pdMS_TO_TICKS(10)); // Yield FreeRTOS time slice cleanly
}

// 3. ONLY read I2C when IRQ is LOW (data is ready in FIFO)
if (digitalRead(PIN_NFC_IRQ) == LOW) {
    pn532.readDetectedPassiveTargetID(uid, &len); // Drains FIFO completely
}
```

### Rule 2: Complete FIFO Draining Guarantee

When the PN532 completes an RF detection cycle where **no card was present**, it still generates an I2C response packet containing `NbTg = 0` (0 targets found) and asserts IRQ LOW.
* If firmware gives up early and fails to read this `NbTg = 0` packet, the packet stays in the PN532 FIFO.
* The PN532 keeps SCL pulled low (clock stretching).
* **Firmware Rule:** Every `startPassiveTargetIDDetection()` must be paired with a corresponding `readDetectedPassiveTargetID()`. Even if the application is shutting down or switching screens, the response packet must be drained.

---

## 4. Multi-Tiered Autonomous Self-Healing Ladder

The firmware must incorporate a self-healing state machine that runs automatically without crashing or alerting the user unless all tiers are exhausted.

```mermaid
graph TD
    A[Normal Polling via IRQ] -->|I2C Timeout or SCL Stuck Low| B[Tier 1: Software Bus Un-Wedging]
    B -->|SCL Released HIGH?| C[Drain FIFO & Resume Normal Op]
    B -->|SCL Still Stuck LOW| D[Tier 2: Hardware RSTPD_N Pulse]
    D -->|PN532 Acknowledges?| C
    D -->|Still Unresponsive| E[Tier 3: Cut Power via P-FET / Load Switch]
    E -->|Wait 20ms, Restore VCC| F[Re-initialize I2C Bus & SAMConfig]
    F -->|Chip Online?| C
    F -->|Still Offline after 3 cycles| G[Tier 4: Graceful UI Degradation & Cloud Alert]
```

### Tier 1: Software Bus Un-Wedging (9–16 Clock Pulses + STOP)
If SCL is detected LOW when attempting a transaction:
1. De-initialize the hardware I2C peripheral (`Wire.end()`).
2. Switch SCL to standard GPIO output mode (`pinMode(PIN_NFC_SCL, OUTPUT)`).
3. Clock SCL for 16 cycles at $\approx 100\text{ kHz}$ to cause the PN532 to abort any clock-stretched byte.
4. Generate a clean I2C STOP condition: SDA LOW $\rightarrow$ SCL HIGH $\rightarrow$ SDA HIGH.
5. Switch pins back to `INPUT_PULLUP` and verify lines have returned to $3.3\text{V}$.
6. Re-attach hardware I2C (`Wire.begin()`) and read 32 bytes to empty the FIFO.

### Tier 2: Hardware `RSTPD_N` Assertion
If Tier 1 fails to release the bus:
1. Pull `PIN_NFC_RSTPD_N` LOW for $20\text{ ms}$.
2. Release `PIN_NFC_RSTPD_N` HIGH (wait $15\text{ ms}$ for internal oscillator startup).
3. Re-send `SAMConfig()` to re-arm the secure access module and I2C transceiver.

### Tier 3: Hardware Power Cycle (P-FET / Load Switch)
If Tier 2 fails (or on prototype boards without `RSTPD_N`):
1. Pull `PIN_NFC_PWR_EN` to disable the P-FET / Load Switch (cutting $V_{\text{CC}}$ to $0\text{V}$).
2. Wait $50\text{ ms}$ to allow decoupling capacitors to fully discharge.
3. Assert `PIN_NFC_PWR_EN` to restore $+5\text{V}$ power.
4. Wait $30\text{ ms}$ for PN532 boot cycle.
5. Re-run `Wire.begin()` and `pn532.begin()`.

### Tier 4: Graceful UI Degradation (Customer Experience Protection)
If the hardware fails after 3 consecutive Tier 3 power cycles:
1. **Never Freeze the UI:** The FreeRTOS display thread continues at 60 FPS.
2. **On-Screen Fallback:** Display a discreet on-screen fallback (e.g. "Tap to select quest" or "Enter 4-digit Hero PIN") so the child/parent can continue their daily routine.
3. **Telemetry:** Dispatch an error event to the cloud backend (via Wi-Fi/MQTT) with firmware diagnostics (`ERR_NFC_HARDWARE_FAILURE`) for remote fleet telemetry.

---

## 5. Production Implementation Checklist

| Category | Item | Verification Method | Status |
| :--- | :--- | :--- | :--- |
| **Protocol** | Standardize on pure High-Speed UART (HSU) | HardwareSerial(2) @ 115,200 baud, DIP SW1=OFF, SW2=OFF | [x] Production Standard |
| **Hardware** | Controlled power switch (P-FET / Load Switch) on $V_{\text{CC\_NFC}}$ | Verify GPIO can cycle power to PN532 | [ ] Mandatory for Next PCB |
| **Hardware** | Route `RSTPD_N` (Pin 40) to MCU GPIO | Verify 20ms pulse resets chip | [ ] Mandatory for Next PCB |
| **Hardware** | TVS ESD protection array on header pins | ESD gun test $\pm 8\text{ kV}$ contact | [ ] Mandatory for Next PCB |
| **Firmware** | Dedicated hardware UART isolation (UART2 vs I2C0) | Zero I2C bus traffic or mutex contention | [x] Implemented |
| **Firmware** | Asynchronous IRQ detection (`startPassiveTargetIDDetection`) | Zero polling loops during RF scan window | [x] Implemented |
| **Firmware** | Mandatory FIFO drain on all paths (even $0$ tags) | Packet drained completely after scan timeout | [x] Implemented |
| **Firmware** | UI never blocks on NFC failures | LVGL maintains 60 FPS under all conditions | [x] Implemented |

---

## 6. Multi-Child Household Band Management: The Hub-Side "Tap-to-Assign" Model

Managing and assigning multiple passive NFC wristbands ("Quest Bands") in a single multi-child household is a classic IoT onboarding friction point. While smartphones possess NFC antennas, **Apple WebKit blocks the W3C Web NFC API entirely in iOS Safari**. Requiring a parent to scan wristbands with an iPhone web app fails instantly with `ReferenceError: NDEFReader is not defined`.

Tappy Heroes resolves this by offloading physical NFC tag discovery directly to the **ESP32-S3 Hero Hub's native PN532 / FM17550 hardware reader**:

```
+-------------------------------------------------------------------------------+
|                 HUB-SIDE HARDWARE "TAP-TO-ASSIGN" WORKFLOW                    |
+-------------------------------------------------------------------------------+
| 1. Parent opens Kidoji PWA -> Quest Bands -> "Add Quest Band"                 |
| 2. PWA subscribes to MQTT: households/{h_id}/hubs/{hub_id}/setup              |
| 3. Physical Tap: Child/Parent taps new silicone band to Hero Hub PN532        |
| 4. Hub reads 7-byte factory UID (e.g. 04A1B2C3D4E5F6) from unencoded tag     |
| 5. Hub publishes MQTT event: {"action": "new_band_scanned", "uid": "..."}     |
| 6. PWA intercepts event in <100ms: Slides up "New Band Detected! Who is this?"|
| 7. Parent taps [Leo] -> Cloud commits binding in PostgreSQL & Redis           |
| 8. Cloud dispatches MQTT confirmation to Hub: {"action": "band_assigned",...} |
| 9. Hub persists to NVS QuestBandRegistry, plays Hero Chime & displays Avatar! |
| 10. Hub is armed: Offline & online taps immediately log habits for Leo!       |
+-------------------------------------------------------------------------------+
```

### 6.1 Step-by-Step Provisioning Flow

1. **Zero Bluetooth Complexity:** Quest Bands contain passive **NXP NTAG213 / NTAG215** chips. They require no batteries, no BLE pairing PINs, and no background scanning.
2. **Unencoded Off-the-Shelf Tags:** Bands require **zero proprietary pre-flashing or factory encryption**. The Hub reads the permanent 7-byte hardware UID burned into silicon (e.g., `04:A1:B2:C3:D4:E5:F6`).
3. **The Physical Tap on Hub Hardware:** The parent or child taps the new band against the Hero Hub's front NFC faceplate.
4. **Real-Time MQTT Discovery Broadcast:**
   - The Hub's `t_nfc_scan` task detects the tag via PN532 IRQ.
   - If the UID is not yet registered in local storage, the Hub publishes a lightweight JSON packet to `households/{h_id}/hubs/{hub_id}/setup`:
     ```json
     {
       "action": "new_band_scanned",
       "hub_id": "HF-HUB-4A1B",
       "household_id": "hh-90210",
       "uid": "04A1B2C3D4E5F6",
       "tag_type": "NTAG213",
       "timestamp": "2026-09-07T20:15:30Z"
     }
     ```
5. **Instant Child Association in PWA:**
   - The PWA (connected via secure WebSocket MQTT) catches the event and triggers an animated child-selection sheet:
     * `[ Avatar ] Leo (Age 7)`
     * `[ Avatar ] Maya (Age 4)`
     * `[ + Add New Child ]`
   - The parent selects "Leo", picks a band color (Dragon Crimson), and taps "Confirm Assignment".
6. **Authoritative Confirmation & Local Hub Arming:**
   - The backend records the mapping and dispatches an MQTT packet to the Hub:
     ```json
     {
       "action": "band_assigned",
       "hub_id": "HF-HUB-4A1B",
       "household_id": "hh-90210",
       "uid": "04A1B2C3D4E5F6",
       "child_id": "c7a1f2e0-4b8c-4912-b03a-86e921d7b102",
       "nickname": "Leo",
       "color": "crimson",
       "assigned_at": "2026-09-07T20:15:32Z",
       "status": "ACTIVE"
     }
     ```
   - The Hub commits the mapping into its local `QuestBandRegistry` (stored in encrypted NVS flash).
   - The Hub plays a triumphant celebratory chime via the MAX98357A I2S Class-D amplifier and displays Leo's hero avatar on the 3.5" LCD screen.
   - When Leo taps the Hub in the future, the Hub resolves his identity locally in `< 5ms`, fully resilient to internet outages.

### 6.2 Edge Case Strategies & Reliability Guarantees

* **1,500ms Sliding Debounce Filter:**
  - Firmware enforces a 1.5-second debounce window on identical UIDs to prevent rapid double-tapping from flooding the MQTT setup topic.
* **"Oops, Wrong Kid" Instant Reassignment:**
  - If siblings swap wristbands based on color preferences, the parent taps **"Reassign Band"** in the PWA.
  - The cloud immediately dispatches an updated `band_assigned` payload with the new `child_id`.
  - The Hub atomically overwrites the UID entry in its local NVS `QuestBandRegistry` without requiring a device reboot or factory reset.
* **Fallback Serial Code & Manual Entry:**
  - Silicone bands also feature a laser-etched 6-character alphanumeric Serial Code on the inner clasp. Parents configuring bands remotely can type this code into the PWA.
* **Visual Differentiation:**
  - Bands are manufactured in distinct colorways (Dragon Crimson, Phoenix Gold, Emerald Forest, Cyber Slate) and feature standard attachment slots for collectible charms ("jibbitz") to avoid physical confusion between siblings.


