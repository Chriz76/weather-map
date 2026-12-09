import { logger } from '../utils/logger';

/**
 * Background poll and wake-up wiring.
 *
 * Owns the timer only: what a tick *does* is injected by the caller (`lifecycleController`), so
 * this module has no dependency on the sync, the map or the models.
 */

/** Interval between background polls. */
const POLL_INTERVAL_MS = 5 * 60 * 1000;

let pollTimer: number | null = null;

/**
 * Starts (or restarts) the background poll.
 * @param tick Called on every interval.
 */
export function start(tick: () => void): void {
  if (pollTimer !== null) clearInterval(pollTimer);
  logger.info('⏰ Polling started.');
  pollTimer = window.setInterval(() => {
    logger.debug('⏰ Regular background poll triggered.');
    tick();
  }, POLL_INTERVAL_MS);
}

/** Stops the background poll. */
export function stop(): void {
  if (pollTimer === null) return;
  clearInterval(pollTimer);
  pollTimer = null;
  logger.info('🛑 Polling stopped (app hidden).');
}

/**
 * Wires the events that bring the app back from a suspended state.
 *
 * A tab that becomes visible, a restored connection and a resumed web app all have to refresh,
 * because the poll timer does not fire while the app is suspended.
 * @param onWake Called when the document becomes visible again.
 * @param onSleep Called when the document is hidden.
 * @param onResume Called when the network returns or the app resumes from a freeze.
 */
export function registerWakeupListeners(onWake: () => void, onSleep: () => void, onResume: () => void): void {
  document.addEventListener('visibilitychange', () => {
    logger.debug(`📄 VisibilityState changed: ${document.visibilityState}`);
    if (document.visibilityState === 'visible') {
      onWake();
      return;
    }
    onSleep();
  });

  window.addEventListener('pageshow', onWake);
  window.addEventListener('focus', onWake);

  window.addEventListener('online', () => {
    logger.info('📶 Network connection restored. Starting recovery sync...');
    onResume();
  });

  window.addEventListener('resume', () => {
    logger.info('📱 App process resumed from deep freeze.');
    onResume();
  });
}
