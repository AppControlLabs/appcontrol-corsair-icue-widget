export const STATE = {
	NO_TOKEN: 'no-token',
	BAD_ADDRESS: 'bad-address',
	CONNECTING: 'connecting',
	LIVE: 'live',
	RECONNECTING: 'reconnecting',
	UNAUTHORIZED: 'unauthorized',
	UNLICENSED: 'unlicensed',
	STARTING: 'starting',
	OFFLINE: 'offline',
};

// The manifest permits localhost only.
const endpoint = { base: 'http://localhost:19780', token: '' };

export function configure({ port, token }) {
	endpoint.base = `http://localhost:${port}`;
	endpoint.token = token;
}

// EventSource cannot set headers, so the token goes in the query.
export function url(path, params = {}) {
	const u = new URL(endpoint.base + path);
	u.searchParams.set('token', endpoint.token);
	for (const [k, v] of Object.entries(params)) {
		if (v !== undefined && v !== null && v !== '') u.searchParams.set(k, v);
	}
	return u.toString();
}

function httpError(status) {
	const e = new Error(`HTTP ${status}`);
	e.status = status;
	return e;
}

function stateForStatus(status) {
	if (status === 401) return STATE.UNAUTHORIZED;
	if (status === 403) return STATE.UNLICENSED;
	if (status === 503) return STATE.STARTING;
	return STATE.OFFLINE;
}

// A blocked request has no status and reads as offline.
export function stateForError(err) {
	return stateForStatus(err?.status);
}

const REQUEST_TIMEOUT_MS = 10000;
const PROBE_TIMEOUT_MS = 4000;

// A request that has not finished in time is aborted, and rejects like any other failure.
async function withTimeout(ms, request) {
	const ctrl = new AbortController();
	const timer = setTimeout(() => ctrl.abort(), ms);
	try {
		return await request(ctrl.signal);
	} finally {
		clearTimeout(timer);
	}
}

function getJson(path, params) {
	return withTimeout(REQUEST_TIMEOUT_MS, async (signal) => {
		const res = await fetch(url(path, params), { cache: 'no-store', signal });
		if (!res.ok) throw httpError(res.status);
		return res.json();
	});
}

// Returns oldest first.
export async function backfillSystem(windowMs) {
	const end = Date.now();
	const body = await getJson('/api/v1/monitoring', {
		type: 'system', start_time: end - windowMs, end_time: end, limit: 1000,
	});
	return (body.data ?? []).slice().sort((a, b) => a.timestamp - b.timestamp);
}

// The service returns newest first.
export async function fetchHistory(limit, filters = {}) {
	const body = await getJson('/api/v1/history', { ...filters, limit });
	return (body.data ?? []).slice().reverse();
}

export async function fetchHardware() {
	return getJson('/api/v1/hardware', {});
}

export async function fetchBinaries(params) {
	const body = await getJson('/api/v1/binaries', params);
	return body.data ?? [];
}

const RETRY_MS = 5000;

// EventSource gives up on an HTTP error and cannot report its status, so that case is
// retried here and one probe request classifies it.
export function openStream(path, params, handlers) {
	let es = null;
	let closed = false;
	let retryTimer = 0;
	let failed = false;
	// Counts opens, so a probe that outlives a reconnect is recognised as stale.
	let opens = 0;

	const setState = (s) => { if (!closed) handlers.onState?.(s); };

	async function classifyFailure() {
		try {
			return await withTimeout(PROBE_TIMEOUT_MS, async (signal) => {
				const res = await fetch(url(path, params), { cache: 'no-store', signal });
				// A probe that got through has opened a stream of its own.
				res.body?.cancel().catch(() => {});
				return res.ok ? STATE.RECONNECTING : stateForStatus(res.status);
			});
		} catch {
			return STATE.OFFLINE;
		}
	}

	function connect() {
		if (closed) return;
		es = new EventSource(url(path, params));

		es.addEventListener('open', () => {
			opens++;
			setState(STATE.LIVE);
			if (failed) { failed = false; handlers.onReopen?.(); }
		});

		for (const [name, fn] of Object.entries(handlers.events ?? {})) {
			es.addEventListener(name, (ev) => {
				try { fn(JSON.parse(ev.data)); }
				catch (err) { console.warn(`bad ${name} frame`, err); }
			});
		}

		es.addEventListener('error', async () => {
			if (closed) return;
			failed = true;
			const source = es;
			const seen = opens;
			if (source.readyState === EventSource.CLOSED && !retryTimer) {
				retryTimer = setTimeout(() => { retryTimer = 0; connect(); }, RETRY_MS);
			}
			const state = await classifyFailure();
			if (closed || source !== es || seen !== opens) return;
			setState(state);
		});
	}

	setState(STATE.CONNECTING);
	connect();

	return {
		close() {
			closed = true;
			clearTimeout(retryTimer);
			es?.close();
		},
	};
}
