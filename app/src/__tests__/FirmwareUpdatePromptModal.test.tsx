import React from 'react';
import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { FirmwareUpdatePromptModal } from '../ui/components/FirmwareUpdatePromptModal.js';
import { I18nProvider } from '../i18n/I18nProvider.js';

describe('FirmwareUpdatePromptModal', () => {
  it('renders update prompt with version info and update button', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          hubVersion="2026.10.20.100"
          cdnVersion="2026.11.06.200"
          releaseNotes="Bug fixes and awesome new pets!"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('Hub update available');
    expect(html).toContain('2026.10.20 · build #100');
    expect(html).toContain('2026.11.06 · build #200');
    expect(html).toContain('Bug fixes and awesome new pets!');
    expect(html).toContain('Update now');
  });

  it('renders real-time upgrade screen when isUpdating is true', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          isUpdating={true}
          hubVersion="2026.10.20.100"
          cdnVersion="2026.11.06.200"
          progressPercent={65}
          progressStatus="Writing to flash..."
          progressStage="downloading"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );

    // Should render updating header
    expect(html).toContain('Upgrading Hub Firmware');
    // Should render real-time percentage
    expect(html).toContain('65%');
    // Should render live hub status message
    expect(html).toContain('Writing to flash...');
    // Should render keep plugged in warning
    expect(html).toContain('Keep the hub plugged in and connected to Wi-Fi');
  });

  it('switches to progress view when busy with a progress percent (no stuck Starting update)', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          busy={true}
          isUpdating={false}
          hubVersion="2026.10.20.100"
          cdnVersion="2026.11.06.200"
          progressPercent={5}
          progressStatus="Connecting to hub…"
          progressStage="sending"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('Upgrading Hub Firmware');
    expect(html).toContain('5%');
    expect(html).not.toContain('Starting update');
  });

  it('shows raw OTA state under the progress bar in developer mode', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          isUpdating={true}
          hubVersion="2026.10.20.100"
          cdnVersion="2026.11.06.200"
          progressPercent={42}
          progressStatus="Pouring in magic... don't unplug!"
          progressStage="downloading"
          progressLive={true}
          showDevState={true}
          devStateExtra="presence=connecting"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('ota-dev-state');
    expect(html).toContain('stage=downloading');
    expect(html).toContain('percent=42');
    expect(html).toContain('live=1');
    expect(html).toContain('presence=connecting');
    // Apostrophe is HTML-escaped by renderToStaticMarkup
    expect(html).toMatch(/status=Pouring in magic\.\.\. don(&#x27;|')t unplug!/);
  });

  it('renders completion screen when progress reaches 100%', () => {
    const html = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          isUpdating={true}
          hubVersion="2026.10.20.100"
          cdnVersion="2026.11.06.200"
          progressPercent={100}
          progressStatus="All set! Restarting the hub..."
          progressStage="restarting"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );

    expect(html).toContain('100%');
    expect(html).toContain('All set! Restarting the hub...');
    expect(html).toContain('Hub updated successfully!');
  });
});
