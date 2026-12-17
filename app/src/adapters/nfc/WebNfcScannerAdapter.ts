/**
 * @file WebNfcScannerAdapter.ts
 * @description Concrete adapter for reading NFC Quest Bands in the PWA
 * using the standard W3C Web NFC API (NDEFReader).
 */

import { INfcScannerPort } from '../../domain/ports/INfcScannerPort.js';
import { QuestBand } from '../../domain/entities/QuestBand.js';

export class WebNfcScannerAdapter implements INfcScannerPort {
  private abortController: AbortController | null = null;

  public isNfcSupported(): boolean {
    if (typeof window === 'undefined') return false;
    return 'NDEFReader' in window;
  }

  public async scanBandUid(timeoutMs: number = 30000): Promise<string> {
    if (!this.isNfcSupported()) {
      throw new Error("NFC_NOT_SUPPORTED: Web NFC is not available on this browser or device");
    }

    this.cancelScan();
    this.abortController = new AbortController();

    return new Promise<string>(async (resolve, reject) => {
      const timer = setTimeout(() => {
        this.cancelScan();
        reject(new Error("NFC_TIMEOUT: Scan timed out waiting for Quest Band tap"));
      }, timeoutMs);

      try {
        const NDEFReaderClass = (window as any).NDEFReader;
        const reader = new NDEFReaderClass();

        await reader.scan({ signal: this.abortController?.signal });

        reader.addEventListener(
          'reading',
          (event: any) => {
            clearTimeout(timer);
            const rawSerial = event.serialNumber;
            if (!rawSerial) {
              reject(new Error("NFC_NO_SERIAL: Scanned tag did not return a hardware serial UID"));
              return;
            }

            const normalized = QuestBand.normalizeUid(rawSerial);
            if (!QuestBand.isValidUid(normalized)) {
              reject(new Error(`NFC_INVALID_UID: Scanned UID '${rawSerial}' is not a valid 4-byte or 7-byte identifier`));
              return;
            }

            resolve(normalized);
          },
          { once: true }
        );

        reader.addEventListener(
          'readingerror',
          () => {
            clearTimeout(timer);
            reject(new Error("NFC_READ_ERROR: Failed to read Quest Band. Please hold still and tap again."));
          },
          { once: true }
        );
      } catch (err: any) {
        clearTimeout(timer);
        if (err.name === 'AbortError') {
          reject(new Error("NFC_CANCELLED: Scan was cancelled"));
        } else {
          reject(new Error(`NFC_SCAN_FAILED: ${err.message || 'Permission denied or NFC unavailable'}`));
        }
      }
    });
  }

  public cancelScan(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }
}

