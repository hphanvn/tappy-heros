// =============================================================================
// Tappy Heroes — Adapters: PN532 NFC Hardware Adapter
// High-Speed UART (HSU) on GPIO 10/11, with I2C fallback on the same wires.
// =============================================================================
#pragma once

#include <Adafruit_PN532.h>
#include <HardwareSerial.h>
#include <Wire.h>
#include "hal/INfcReader.h"
#include "board/HardwarePinout.h"

namespace tappyheroes::adapters {

class Pn532NfcAdapter : public hal::INfcReader {
 public:
  Pn532NfcAdapter(uint8_t rxPin = PIN_NFC_RX,
                  uint8_t txPin = PIN_NFC_TX,
                  int8_t irqPin = PIN_NFC_IRQ,
                  int8_t rstPin = PIN_NFC_RST,
                  uint8_t uartNum = 2)
      : m_rx(rxPin),
        m_tx(txPin),
        m_irq(irqPin),
        m_rst(rstPin),
        m_uartNum(uartNum),
        m_serial(nullptr),
        m_i2c(nullptr),
        m_nfc(nullptr),
        m_initialized(false),
        m_useI2c(false),
        m_firmwareVersion(0) {}

  Pn532NfcAdapter(uint8_t rxPin, uint8_t txPin, void* /*unused*/)
      : Pn532NfcAdapter(rxPin, txPin, PIN_NFC_IRQ, PIN_NFC_RST, 2) {}

  ~Pn532NfcAdapter() override { teardownTransport(); }

  bool initialize() override {
    TH_LOGLN("\n[NFC] Initializing PN532 (HSU first, I2C fallback)...");
    TH_LOGF("[NFC] Pins: RX/SDA=GPIO %u, TX/SCL=GPIO %u, IRQ=GPIO %d, RST=GPIO %d\n",
                  m_rx, m_tx, (int)m_irq, (int)m_rst);
    TH_LOGLN("[NFC] HSU DIP: SW1=OFF SW2=OFF | I2C DIP: SW1=OFF SW2=ON");

    teardownTransport();
    hardwareResetPulse();

    if (tryHsu(m_rx, m_tx)) {
      return finishInit(false);
    }

    TH_LOGLN("[NFC] No response on primary HSU RX/TX. Trying reversed UART orientation...");
    hardwareResetPulse();
    if (tryHsu(m_tx, m_rx)) {
      const uint8_t swap = m_rx;
      m_rx = m_tx;
      m_tx = swap;
      return finishInit(false);
    }

    TH_LOGLN("[NFC] HSU failed - trying I2C on the same EXT_IO pins (common DIP mismatch)...");
    hardwareResetPulse();
    if (tryI2c()) {
      return finishInit(true);
    }

    TH_LOGLN("[FAIL] PN532 did not respond on HSU or I2C.");
    TH_LOGLN("[HINT] Check EXT_IO wiring and DIP switches (HSU: both OFF; I2C: SW2 ON).");
    m_initialized = false;
    teardownTransport();
    return false;
  }

  bool pollTag(hal::NfcTagResult& outResult, uint32_t timeoutMs = 40) override {
    outResult.detected = false;
    if (!m_initialized || !m_nfc) return false;

    if (!m_useI2c && m_serial) {
      while (m_serial->available()) {
        (void)m_serial->read();
      }
    }

    uint8_t uid[7] = {0};
    uint8_t uidLength = 0;
    const bool success = m_nfc->readPassiveTargetID(
        PN532_MIFARE_ISO14443A, uid, &uidLength, timeoutMs);
    if (!success || uidLength == 0) return false;

    outResult.detected = true;
    outResult.uidLength = uidLength;
    outResult.tagType = 1;
    for (uint8_t i = 0; i < uidLength && i < 7; ++i) {
      outResult.uid[i] = uid[i];
    }
    return true;
  }

  bool readPayload(uint8_t /*blockAddr*/, uint8_t* /*outBuffer*/,
                   size_t /*bufferSize*/) override {
    return false;
  }

  bool writePayload(uint8_t /*blockAddr*/, const uint8_t* /*inBuffer*/,
                    size_t /*bufferSize*/) override {
    return false;
  }

  bool isOperational() const override { return m_initialized; }

 private:
  void teardownTransport() {
    if (m_nfc) {
      delete m_nfc;
      m_nfc = nullptr;
    }
    if (m_serial) {
      m_serial->end();
      delete m_serial;
      m_serial = nullptr;
    }
    if (m_i2c) {
      m_i2c->end();
      delete m_i2c;
      m_i2c = nullptr;
    }
    m_useI2c = false;
  }

  void hardwareResetPulse() {
    // RSTPD_N is an input on the PN532 — pulse low for a clean boot.
    if (m_rst < 0) return;
    pinMode(static_cast<uint8_t>(m_rst), OUTPUT);
    digitalWrite(static_cast<uint8_t>(m_rst), HIGH);
    delay(5);
    digitalWrite(static_cast<uint8_t>(m_rst), LOW);
    delay(20);
    digitalWrite(static_cast<uint8_t>(m_rst), HIGH);
    delay(80);
  }

  bool tryHsu(uint8_t rxPin, uint8_t txPin) {
    if (m_irq >= 0) {
      pinMode(static_cast<uint8_t>(m_irq), INPUT_PULLUP);
    }

    m_serial = new HardwareSerial(m_uartNum);
    m_serial->setRxBufferSize(256);
    m_serial->begin(115200, SERIAL_8N1, rxPin, txPin);
    delay(30);
    while (m_serial->available()) {
      (void)m_serial->read();
    }

    // CRITICAL: Adafruit UART ctor always pinMode(reset, OUTPUT).
    // Passing -1 becomes GPIO 255 → "Invalid pin selected" (matches Henry's log).
    const uint8_t resetPin =
        (m_rst >= 0) ? static_cast<uint8_t>(m_rst) : static_cast<uint8_t>(rxPin);
    m_nfc = new Adafruit_PN532(resetPin, m_serial);
    m_nfc->begin();

    // Adafruit begin() calls ser_dev->begin(115200) WITHOUT pins and can drop
    // ESP32 pinmux — re-bind RX/TX, wake the module, then SAMConfig.
    m_serial->begin(115200, SERIAL_8N1, rxPin, txPin);
    delay(20);
    while (m_serial->available()) {
      (void)m_serial->read();
    }
    const uint8_t wake[] = {0x55, 0x55, 0x00, 0x00, 0x00};
    m_serial->write(wake, sizeof(wake));
    delay(30);
    while (m_serial->available()) {
      (void)m_serial->read();
    }
    m_nfc->SAMConfig();

    const uint32_t version = m_nfc->getFirmwareVersion();
    if (!version) {
      teardownTransport();
      return false;
    }
    m_firmwareVersion = version;
    return true;
  }

  bool tryI2c() {
    if (m_irq < 0 || m_rst < 0) return false;

    m_i2c = new TwoWire(1);
    // Same EXT_IO1/2 wires: SDA=RX pin, SCL=TX pin when DIP is in I2C mode.
    m_i2c->begin(m_rx, m_tx);
    m_i2c->setClock(100000);
    delay(20);

    pinMode(static_cast<uint8_t>(m_irq), INPUT_PULLUP);
    m_nfc = new Adafruit_PN532(static_cast<uint8_t>(m_irq),
                               static_cast<uint8_t>(m_rst), m_i2c);
    m_nfc->begin();

    const uint32_t version = m_nfc->getFirmwareVersion();
    if (!version) {
      teardownTransport();
      return false;
    }
    m_firmwareVersion = version;
    m_useI2c = true;
    return true;
  }

  bool finishInit(bool i2c) {
    const uint8_t chip = (m_firmwareVersion >> 24) & 0xFF;
    const uint8_t fwMajor = (m_firmwareVersion >> 16) & 0xFF;
    const uint8_t fwMinor = (m_firmwareVersion >> 8) & 0xFF;
    TH_LOGF("[NFC] PN532 online via %s! Chip PN5%02X, Firmware v%d.%d\n",
                  i2c ? "I2C" : "HSU (UART)", chip, fwMajor, fwMinor);

    m_nfc->SAMConfig();
    m_nfc->setPassiveActivationRetries(0x01);
    m_initialized = true;
    m_useI2c = i2c;
    return true;
  }

  uint8_t m_rx;
  uint8_t m_tx;
  int8_t m_irq;
  int8_t m_rst;
  uint8_t m_uartNum;
  HardwareSerial* m_serial;
  TwoWire* m_i2c;
  Adafruit_PN532* m_nfc;
  bool m_initialized;
  bool m_useI2c;
  uint32_t m_firmwareVersion;
};

}  // namespace tappyheroes::adapters
