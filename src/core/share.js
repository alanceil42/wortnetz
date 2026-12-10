// The share line after a solve: the day, the time and the hints, and the page's address, for a
// group chat. It names no word, so it spoils nothing for someone who hasn't played that day.

import { shortDay } from './days.js';
import { fmt } from './timing.js';

/** "ohne Tipp", "1 Tipp", "2 Tipps" */
export const hintsText = n => (n > 0 ? `${n} ${n === 1 ? 'Tipp' : 'Tipps'}` : 'ohne Tipp');

/**
 * The page's address as a player would type it: no query, no fragment, no index.html.
 * @param {string} href location.href
 */
export function pageUrl(href) {
	const u = new URL(href);
	return `${u.origin}${u.pathname.replace(/index\.html$/, '')}`;
}

/**
 * @param {{date?: string, kopfnuss?: number, ms: number, hints: number, words: number, hideTime?: boolean, url?: string}} s
 *   a first solve: the board's day (YYYY-MM-DD) or its Kopfnuss number, its time as the end
 *   screen shows it, the hints used, the words found; hideTime leaves the time out, as the end
 *   screen does
 * @returns {string} "wortnetz Do 3.12.: 2:41, 1 Tipp" ("wortnetz Kopfnuss 5: 8:47, 2 Tipps"), a
 *   row of a green square per word and a bulb per hint, the address; each on a line of its own
 */
export function shareText({ date, kopfnuss, ms, hints, words, hideTime = false, url = '' }) {
	const name = kopfnuss ? `Kopfnuss ${kopfnuss}` : shortDay(date);
	const line = `wortnetz ${name}: ${hideTime ? 'gelöst' : fmt(ms)}, ${hintsText(hints)}`;
	const row = '\u{1F7E9}'.repeat(words) + (hints > 0 ? ` ${'\u{1F4A1}'.repeat(hints)}` : '');
	return [line, row, url].filter(Boolean).join('\n');
}
