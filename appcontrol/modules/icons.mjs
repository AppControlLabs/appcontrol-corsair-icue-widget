// One <img> per app is kept and moved into whichever row shows it. iCUE blocks blob:
// and data: URLs.

import { url } from './api.mjs';

// Icons kept; least recently shown go first.
const KEEP = 400;
// Before retrying an icon that did not load.
const RETRY_MS = 2 * 60 * 1000;
// The service returns the smallest size at least this big.
const SIZES = [32, 48, 64, 128];

const icons = new Map();   // binary id -> { img, state: 'loading' | 'ok' | 'none', at }

export function forgetMissingIcons() {
	for (const [id, entry] of icons) {
		if (entry.state === 'none') icons.delete(id);
	}
}

function trim() {
	if (icons.size <= KEEP) return;
	for (const [id, entry] of icons) {
		if (icons.size <= KEEP) break;
		if (!entry.img?.isConnected) icons.delete(id);
	}
}

// Null when the app has no icon to show.
export function iconFor(id, cssPx) {
	if (!(id > 0)) return null;

	let entry = icons.get(id);
	if (entry) {
		if (entry.state === 'none') {
			if (Date.now() - entry.at < RETRY_MS) return null;
			entry = null;
		} else {
			// Map order is order of last use.
			icons.delete(id);
			icons.set(id, entry);
			return entry.img;
		}
	}

	const want = cssPx * (window.devicePixelRatio || 1);
	const size = SIZES.find(n => n >= want) ?? SIZES[SIZES.length - 1];
	const img = new Image();
	img.alt = '';
	img.decoding = 'async';
	entry = { img, state: 'loading', at: Date.now() };
	img.addEventListener('load', () => { entry.state = 'ok'; img.dataset.ready = '1'; });
	img.addEventListener('error', () => {
		entry.state = 'none';
		entry.at = Date.now();
		entry.img = null;
		img.remove();
	});
	img.src = url(`/api/v1/binaries/${id}/icon`, { size });
	icons.delete(id);
	icons.set(id, entry);
	trim();
	return img;
}

// A copy, for a list that shows one app in several rows. Null until the icon has loaded.
export function iconCopy(id, cssPx) {
	const img = iconFor(id, cssPx);
	return img?.dataset.ready ? img.cloneNode() : null;
}
