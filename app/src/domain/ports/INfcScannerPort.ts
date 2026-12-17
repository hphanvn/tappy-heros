/**
 * @file INfcScannerPort.ts
 * @description Inverted port interface for reading passive NFC wristbands
 * via browser Web NFC or native smartphone wrappers.
 */

export interface INfcScannerPort {
  /**
   * Checks if the current browser environment and device support NFC reading.
   */
  isNfcSupported(): boolean;

  /**
   * Prompts user and scans for an NFC tag, resolving with the normalized 7-byte UID.
   */
  scanBandUid(timeoutMs?: number): Promise<string>;

  /**
   * Aborts an ongoing NFC scan operation.
   */
  cancelScan(): void;
}

