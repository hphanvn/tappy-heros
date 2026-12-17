/**
 * Keep premium routes on-screen while hub presence is still resolving after reload.
 * Only bounce to /hub when unpaired or confirmed offline.
 */

import React from 'react';
import { Navigate } from 'react-router-dom';
import type { HubPresence } from './hubPresence.js';
import { useT } from '../../i18n/index.js';

export interface PremiumHubGateProps {
  hubReadyForPremium: boolean;
  isHubPaired: boolean;
  hubPresence: HubPresence;
  /** Short product label, e.g. "Hero Coach" / "Rewards" */
  label: string;
  title?: string;
  blurb?: string;
  children: React.ReactNode;
}

export const PremiumHubGate: React.FC<PremiumHubGateProps> = ({
  hubReadyForPremium,
  isHubPaired,
  hubPresence,
  label,
  title,
  blurb,
  children,
}) => {
  const t = useT();
  if (hubReadyForPremium) return <>{children}</>;

  if (!isHubPaired || hubPresence === 'offline') {
    return <Navigate to="/hub" replace />;
  }

  if (hubPresence === 'connecting') {
    return (
      <div className="rounded-4xl forge-surface p-6 space-y-2 animate-forge-rise">
        <p className="ui-section text-vibrant-mint">{label}</p>
        <h2 className="ui-title">{title ?? t('gates.reconnectingTitle')}</h2>
        <p className="ui-subhead">{blurb ?? t('gates.reconnectingBlurb')}</p>
      </div>
    );
  }

  return <Navigate to="/hub" replace />;
};
