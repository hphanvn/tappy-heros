import { describe, it, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { MoreTab } from '../ui/components/MoreTab.js';
import { FirmwareUpdatePromptModal } from '../ui/components/FirmwareUpdatePromptModal.js';
import { I18nProvider } from '../i18n/index.js';
import { APP_VERSION } from '../lib/env.js';
import { formatFirmwareVersionDisplay, formatFirmwareVersionLabel } from '../domain/entities/HubFirmwareUpdate.js';

describe('MoreTab — Info menu', () => {
  it('renders Info button on main More tab without version clutter (all versions live in Info menu only)', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <I18nProvider>
          <MoreTab
            pendingApprovals={0}
            isHubPaired={true}
            hubFirmwareVersion="20261029.2205.105"
          />
        </I18nProvider>
      </MemoryRouter>
    );

    // Verify Info button is present in the rendered markup
    expect(html).toContain('Info');
    const pwaDisplay = formatFirmwareVersionDisplay(APP_VERSION).label || APP_VERSION;
    // On the main menu row, versions must NOT be displayed (Info menu only)
    expect(html).not.toContain(`v${pwaDisplay}`);
    // Hub firmware version must NOT be in the main menu row
    expect(html).not.toContain('2026.10.29 · 22:05 Build #105');
  });

  it('formats app and hub versions correctly with CalVer helpers', () => {
    const hubVer = '20261029.2205.105';
    expect(formatFirmwareVersionLabel(hubVer)).toBe('2026.10.29 · 22:05 Build #105');

    const appVer = '20261029.2230.109';
    expect(formatFirmwareVersionLabel(appVer)).toBe('2026.10.29 · 22:30 Build #109');
    expect(formatFirmwareVersionDisplay(appVer)).toEqual({
      label: '2026.10.29',
      full: '20261029.2230.109',
      buildStamp: '22:30 Build #109',
    });
  });

  it('renders N/A in Info panel when hub is paired but firmware version is unverified', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <I18nProvider>
          <MoreTab
            pendingApprovals={0}
            isHubPaired={true}
            hubFirmwareVersion=""
            initialPanel="info"
          />
        </I18nProvider>
      </MemoryRouter>
    );

    // Should render N/A for unverified hub firmware
    expect(html).toContain('N/A');
    // Should NOT default to build 124 or any random build
    expect(html).not.toContain('124');
  });

  it('renders verified firmware version in Info panel when live firmware is known', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <I18nProvider>
          <MoreTab
            pendingApprovals={0}
            isHubPaired={true}
            hubFirmwareVersion="20261107.1451.153"
            initialPanel="info"
          />
        </I18nProvider>
      </MemoryRouter>
    );

    expect(html).toContain('2026.11.07 · 14:51 Build #153');
  });

  it('renders dash in Info panel when hub is not paired', () => {
    const html = renderToStaticMarkup(
      <MemoryRouter>
        <I18nProvider>
          <MoreTab
            pendingApprovals={0}
            isHubPaired={false}
            hubFirmwareVersion=""
            initialPanel="info"
          />
        </I18nProvider>
      </MemoryRouter>
    );

    expect(html).toContain('—');
  });

  it('renders N/A in FirmwareUpdatePromptModal when hubVersion cannot be retrieved', () => {
    const promptHtml = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          hubVersion=""
          cdnVersion="20261107.1800.160"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );
    expect(promptHtml).toContain('N/A');
    expect(promptHtml).not.toContain('124');

    const updatingHtml = renderToStaticMarkup(
      <I18nProvider>
        <FirmwareUpdatePromptModal
          isOpen={true}
          isUpdating={true}
          hubVersion=""
          cdnVersion="20261107.1800.160"
          onUpdateNow={() => {}}
          onNotNow={() => {}}
        />
      </I18nProvider>
    );
    expect(updatingHtml).toContain('N/A');
    expect(updatingHtml).not.toContain('vUnknown');
  });
});

