/**
 * Industrial logging facade.
 * Debug/info/warn are silenced in release builds; error always reports.
 * When developer mode is on (or DEV), lines also mirror into the in-app Log page.
 */
import { pushAppLog, type AppLogLevel } from './appEventLog.js';
import { isDevModeEnabled } from './devMode.js';
import { IS_DEV } from './env.js';

type LogArgs = unknown[];

/** Unwrapped console — safe to call from tees / pushAppLog without recursion. */
const rawConsole = {
  debug: console.debug.bind(console),
  info: console.info.bind(console),
  warn: console.warn.bind(console),
  error: console.error.bind(console),
  log: console.log.bind(console),
};

function formatArg(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value instanceof Error) return value.stack || value.message || String(value);
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function formatMessage(args: LogArgs): string {
  return args.map(formatArg).join(' ').trim();
}

function mirrorAppLog(level: AppLogLevel, args: LogArgs): void {
  if (!isDevModeEnabled()) return;
  const message = formatMessage(args);
  if (!message) return;
  pushAppLog(message, level, 'pwa');
}

export const log = {
  debug: (...args: LogArgs) => {
    if (IS_DEV) rawConsole.debug(...args);
    mirrorAppLog('debug', args);
  },
  info: (...args: LogArgs) => {
    if (IS_DEV) rawConsole.info(...args);
    mirrorAppLog('info', args);
  },
  warn: (...args: LogArgs) => {
    if (IS_DEV) rawConsole.warn(...args);
    mirrorAppLog('warn', args);
  },
  error: (...args: LogArgs) => {
    rawConsole.error(...args);
    mirrorAppLog('error', args);
  },
};

/**
 * Gate legacy `console.log/info/debug/warn` calls in release bundles.
 * Call once at app startup (main.tsx). `console.error` remains active.
 * In DEV, tee console into the in-app Log page when developer mode is on.
 */
export function installDevConsole(): void {
  if (IS_DEV) {
    const tee =
      (level: AppLogLevel, original: (...args: LogArgs) => void) =>
      (...args: LogArgs) => {
        original(...args);
        if (!isDevModeEnabled()) return;
        const message = formatMessage(args);
        if (message) pushAppLog(message, level, 'pwa');
      };
    console.log = tee('info', rawConsole.log);
    console.info = tee('info', rawConsole.info);
    console.debug = tee('debug', rawConsole.debug);
    console.warn = tee('warn', rawConsole.warn);
    console.error = tee('error', rawConsole.error);
    return;
  }
  const noop = (): void => undefined;
  console.log = noop;
  console.info = noop;
  console.debug = noop;
  console.warn = noop;
}
