import React from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  Home,
  CheckSquare,
  Users,
  MoreHorizontal,
  Wifi,
  WifiOff,
  Loader2,
  Sparkles,
} from 'lucide-react';
import type { HubPresence } from './hubPresence.js';
import { useAiTraffic } from '../hooks/useAiTraffic.js';
import { useT, type TranslateFn } from '../../i18n/index.js';

export type { HubPresence } from './hubPresence.js';

interface AppLayoutProps {
  children: React.ReactNode;
  hubPresence: HubPresence;
  hubId: string;
  /**
   * Hub accepted a firmware flash and MQTT may be paused for HTTPS.
   * Prefer "Updating…" over a scary Offline/Connecting chip.
   */
  hubOtaInFlight?: boolean;
  /** Adventure art awaiting parent Approve (arch §1.1). */
  adventureArtPending?: number;
  /** Adventure art currently generating (AI in progress). */
  adventureArtGenerating?: number;
  /** Re-open the inline approval popup (replaces /adventure-art page). */
  onOpenAdventureArt?: () => void;
  /**
   * Tap Connecting/Offline chip → nudge MQTT + hub handshake (homescreen recovery).
   * Online tap still just opens Hub.
   */
  onProbeHubPresence?: () => void;
  /**
   * Setup-path gates for the bottom bar.
   * Kids unlocks after hub is paired+online; Quests after at least one kid has a linked band.
   */
  kidsNavEnabled?: boolean;
  questsNavEnabled?: boolean;
}

const tabs = [
  { to: '/home', labelKey: 'nav.today', icon: Home, gate: null },
  { to: '/quests', labelKey: 'nav.quests', icon: CheckSquare, gate: 'quests' as const },
  { to: '/children', labelKey: 'nav.kids', icon: Users, gate: 'kids' as const },
  { to: '/more', labelKey: 'nav.more', icon: MoreHorizontal, gate: null },
] as const;

/** Compact brand mark — geometric shield, mint accent (not a generic app icon). */
function BrandMark({ className = '' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden
    >
      <path
        d="M16 3.5c4.2 2.1 7.8 2.8 10.5 3.1v9.2c0 6.4-4.2 10.6-10.5 12.7C9.7 26.4 5.5 22.2 5.5 15.8V6.6C8.2 6.3 11.8 5.6 16 3.5Z"
        fill="var(--cream-mint)"
        stroke="var(--vibrant-mint)"
        strokeWidth="1.5"
      />
      <path
        d="M16 9.2v10.4M12.2 13.4h7.6"
        stroke="var(--vibrant-mint)"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}

function hubStatusTitle(
  t: TranslateFn,
  presence: HubPresence,
  hubId: string,
  hubOtaInFlight: boolean
): string {
  const suffix = hubId ? ` · …${hubId.slice(-4)}` : '';
  if (hubOtaInFlight && presence !== 'online') return t('hub.updating', { suffix });
  if (presence === 'online') return t('hub.online', { suffix });
  if (presence === 'connecting') return t('hub.connecting', { suffix });
  return t('hub.offline', { suffix });
}

/** Parent-only companion shell — kid play lives on the Hero Hub + Quest Band. */
export const AppLayout: React.FC<AppLayoutProps> = ({
  children,
  hubPresence,
  hubId,
  hubOtaInFlight = false,
  adventureArtPending = 0,
  adventureArtGenerating = 0,
  onOpenAdventureArt,
  onProbeHubPresence,
  kidsNavEnabled = true,
  questsNavEnabled = true,
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const t = useT();
  const aiTraffic = useAiTraffic();
  const liveAi = aiTraffic.inFlight > 0;
  const showAiChip = liveAi || adventureArtGenerating > 0;
  const openArt = () => onOpenAdventureArt?.();
  const showUpdating = hubOtaInFlight && hubPresence !== 'online';
  const hubTitle = hubStatusTitle(t, hubPresence, hubId, hubOtaInFlight);
  const onHubChipClick = () => {
    if (hubPresence !== 'online' && !showUpdating) {
      onProbeHubPresence?.();
    }
    navigate('/hub');
  };

  const tabEnabled = (gate: (typeof tabs)[number]['gate']): boolean => {
    if (gate === 'kids') return kidsNavEnabled;
    if (gate === 'quests') return questsNavEnabled;
    return true;
  };

  return (
    <div className="forge-stage min-h-[100dvh] w-full flex justify-center">
      <div className="forge-app-shell w-full max-w-md md:max-w-lg min-h-[100dvh] md:min-h-[min(100dvh,920px)] bg-transparent text-cream-ink flex flex-col relative md:my-6">
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:bg-cream-card focus:px-3 focus:py-2 focus:rounded-lg focus:text-sm focus:font-semibold"
        >
          {t('layout.skipToContent')}
        </a>

        <header className="sticky top-0 z-40 px-3 pt-safe md:pt-3">
          <div className="mt-2.5 mb-1 forge-chrome rounded-[1.35rem] px-3.5 py-2.5 flex items-center justify-between gap-2">
            <div className="min-w-0 flex items-center gap-2.5">
              <BrandMark className="w-8 h-8 shrink-0 drop-shadow-sm" />
              <h1 className="ui-headline truncate">Tappy Heroes</h1>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {showAiChip ? (
                <button
                  type="button"
                  onClick={openArt}
                  className="forge-press inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-cream-sky text-vibrant-sky text-xs font-extrabold ring-1 ring-vibrant-sky/30"
                  title={
                    liveAi
                      ? t('layout.liveAiRequest', { model: aiTraffic.active?.label ?? t('layout.gateway') })
                      : t('layout.artGenerating')
                  }
                  aria-live="polite"
                  data-ai-live={liveAi ? '1' : '0'}
                >
                  <Loader2 className="w-3 h-3 animate-spin" aria-hidden />
                  {liveAi ? t('layout.chipAi') : t('layout.chipArt')}
                </button>
              ) : null}
              {adventureArtPending > 0 ? (
                <button
                  type="button"
                  onClick={openArt}
                  className="forge-press forge-btn-mint inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full text-xs font-extrabold"
                  title={t('layout.artToApprove')}
                >
                  <Sparkles className="w-3 h-3" aria-hidden />
                  {adventureArtPending}
                </button>
              ) : null}
              <button
                type="button"
                onClick={onHubChipClick}
                className={`forge-press inline-flex items-center justify-center gap-1.5 h-9 px-3 rounded-full ring-1 text-xs font-extrabold ${
                  hubPresence === 'online'
                    ? 'bg-cream-mint/80 ring-vibrant-mint/35 text-vibrant-mint'
                    : showUpdating || hubPresence === 'connecting'
                      ? 'bg-cream-sky/80 ring-vibrant-sky/35 text-vibrant-sky'
                      : 'bg-cream-card/70 ring-cream-border/80 text-cream-inkSoft'
                }`}
                title={hubTitle}
                aria-label={hubTitle}
              >
                {hubPresence === 'online' ? (
                  <>
                    <span className="w-1.5 h-1.5 rounded-full bg-vibrant-mint forge-online-dot" />
                    <Wifi className="w-3.5 h-3.5" aria-hidden />
                    <span>{t('hub.chipOnline')}</span>
                  </>
                ) : showUpdating ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 text-vibrant-sky animate-spin" aria-hidden />
                    <span>{t('hub.chipUpdating')}</span>
                  </>
                ) : hubPresence === 'connecting' ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 text-vibrant-sky animate-spin" aria-hidden />
                    <span>{t('hub.chipConnecting')}</span>
                  </>
                ) : (
                  <>
                    <WifiOff className="w-3.5 h-3.5 opacity-70" aria-hidden />
                    <span>{t('hub.chipOffline')}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </header>

        <main id="main-content" className="flex-1 overflow-y-auto px-4 py-6 pb-36">
          <div key={location.pathname} className="animate-forge-page">
            {children}
          </div>
        </main>

        <nav
          className="fixed bottom-0 left-0 right-0 z-40 px-4 pb-safe pointer-events-none"
          aria-label={t('layout.primaryNav')}
        >
          <div className="pointer-events-auto max-w-md md:max-w-lg mx-auto mb-3.5 rounded-[1.65rem] forge-chrome px-2 pt-2 pb-2">
            <div className="flex items-center justify-around gap-0.5">
              {tabs.map(({ to, labelKey, icon: Icon, gate }) => {
                const label = t(labelKey);
                const enabled = tabEnabled(gate);
                if (!enabled) {
                  return (
                    <span
                      key={to}
                      role="link"
                      aria-disabled="true"
                      aria-label={label}
                      className="relative flex flex-col items-center justify-center gap-1 py-2.5 px-2.5 rounded-2xl min-w-[4.5rem] text-cream-inkSoft opacity-35 pointer-events-none select-none"
                    >
                      <span className="relative z-[1] leading-none">
                        <Icon className="w-5 h-5" strokeWidth={1.75} />
                      </span>
                      <span className="relative z-[1] text-sm font-semibold leading-none">
                        {label}
                      </span>
                    </span>
                  );
                }
                return (
                  <NavLink
                    key={to}
                    to={to}
                    className={({ isActive }) => {
                      const active = isActive || (to === '/children' && location.pathname.startsWith('/pets'));
                      return `relative flex flex-col items-center justify-center gap-1 py-2.5 px-2.5 rounded-2xl min-w-[4.5rem] transition-colors duration-200 ease-soft ${
                        active ? 'text-vibrant-mint font-bold' : 'text-cream-inkSoft'
                      }`;
                    }}
                  >
                    {({ isActive }) => {
                      const active = isActive || (to === '/children' && location.pathname.startsWith('/pets'));
                      return (
                        <>
                          {active ? (
                            <span
                              className="absolute inset-0.5 rounded-2xl bg-cream-mint shadow-forge animate-forge-nav-pop"
                              aria-hidden
                            />
                          ) : null}
                          <span className="relative z-[1] leading-none">
                            <Icon className="w-5 h-5" strokeWidth={active ? 2.35 : 1.75} />
                            {to === '/home' && adventureArtGenerating > 0 ? (
                              <span
                                className="absolute -top-1 -right-1.5 w-[0.9rem] h-[0.9rem] rounded-full bg-vibrant-sky text-white flex items-center justify-center shadow-forge"
                                aria-label={t('layout.aiCreatingArt')}
                              >
                                <Loader2 className="w-2.5 h-2.5 animate-spin" aria-hidden />
                              </span>
                            ) : to === '/home' && adventureArtPending > 0 ? (
                              <span className="absolute -top-1 -right-1.5 min-w-[0.9rem] h-[0.9rem] px-0.5 rounded-full bg-vibrant-coral text-white text-xs font-extrabold flex items-center justify-center shadow-forge">
                                {adventureArtPending > 9 ? '9+' : adventureArtPending}
                              </span>
                            ) : null}
                          </span>
                          <span className="relative z-[1] text-sm font-semibold leading-none">
                            {label}
                          </span>
                        </>
                      );
                    }}
                  </NavLink>
                );
              })}
            </div>
          </div>
        </nav>
      </div>
    </div>
  );
};
