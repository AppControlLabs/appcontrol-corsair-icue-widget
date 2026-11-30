// Names and publishers from /api/v1/binaries; the stream carries only name and path.

import { fetchBinaries } from './api.mjs';

const meta = new Map();       // binary_id -> { name, description, publisher }
let lastLoad = 0;
let inflight = null;

const REFRESH_MS = 60_000;
// Ids seen in a frame but not cached yet.
const unknown = new Set();

function entry(b) {
	return {
		name: b.name ?? '',
		description: b.description ?? '',
		publisher: b.publisher_name ?? '',
	};
}

export async function loadBinaryMeta(force = false) {
	const now = Date.now();
	if (!force && now - lastLoad < REFRESH_MS) return meta;
	if (inflight) return inflight;

	inflight = (async () => {
		try {
			const rows = await fetchBinaries({ running_only: 1, limit: 1000 });
			for (const b of rows) {
				meta.set(b.binary_id, entry(b));
			}
			lastLoad = Date.now();
			unknown.clear();
		} catch {
			// Rows fall back to the streamed name.
		} finally {
			inflight = null;
		}
		return meta;
	})();

	return inflight;
}

// Processes that have exited are not in the running list; these are resolved in batches.
let flushTimer = 0;

function scheduleUnknownFetch(repaint) {
	if (flushTimer) return;
	flushTimer = setTimeout(async () => {
		flushTimer = 0;
		const ids = [...unknown];
		unknown.clear();
		if (!ids.length) return;
		try {
			const rows = await fetchBinaries({ ids: ids.join(','), limit: 1000 });
			let added = 0;
			for (const b of rows) {
				meta.set(b.binary_id, entry(b));
				added++;
			}
			// A negative entry stops repeated requests.
			for (const id of ids) if (!meta.has(id)) meta.set(id, entry({}));
			if (added) onResolved.forEach(fn => fn());
		} catch { /* fall back to the streamed name */ }
	}, 250);
	if (repaint) onResolved.add(repaint);
}

const onResolved = new Set();
export function onNamesResolved(fn) {
	onResolved.add(fn);
	return () => onResolved.delete(fn);
}

export function displayName(binaryId, fallbackName) {
	const m = meta.get(binaryId);
	if (m) {
		if (m.description) return m.description;
		if (m.name) return m.name;
	} else if (binaryId != null && binaryId >= 0) {
		unknown.add(binaryId);
		scheduleUnknownFetch();
	}
	return fallbackName || (binaryId != null ? `binary ${binaryId}` : 'Unknown');
}

// Empty until the name is known.
export function knownName(binaryId) {
	const m = meta.get(binaryId);
	if (m) return m.description || m.name || '';
	if (binaryId >= 0) {
		unknown.add(binaryId);
		scheduleUnknownFetch();
	}
	return '';
}

export function publisherFor(binaryId) {
	return meta.get(binaryId)?.publisher ?? '';
}
