import { useEffect, useState } from 'react';
import {
  getAiTrafficSnapshot,
  subscribeAiTraffic,
  type AiTrafficSnapshot,
} from '../../adapters/ai/aiTraffic.js';

/** Live AI HTTP traffic — inFlight means a real gateway request is open. */
export function useAiTraffic(): AiTrafficSnapshot {
  const [snap, setSnap] = useState<AiTrafficSnapshot>(() => getAiTrafficSnapshot());
  useEffect(() => subscribeAiTraffic(setSnap), []);
  return snap;
}
