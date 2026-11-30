// Settings arrive as iCUE-injected globals; in a browser they are read from the URL.

export const EVENT_LIMIT = 200;

// The service caps top_n at 50.
export const MAX_APPS = 50;

export const VIEWS = ['graph', 'graph-apps', 'apps', 'events', 'activity'];
export const EVENT_SETS = ['alerts', 'launches', 'all'];

const query = new URLSearchParams(location.search);

// [iCUE property, URL parameter, default]
const SPEC = {
	view:            ['acView', 'view', 'graph'],
	metric:          ['acMetric', 'metric', 'cpu'],
	span:            ['acSpan', 'span', '5'],
	gpu:             ['acGpu', 'gpu', 'auto'],
	split:           ['acNetSplit', 'split', false],
	sort:            ['acSort', 'sort', 'auto'],
	events:          ['acEvents', 'events', 'alerts'],
	token:           ['acToken', 'token', ''],
	address:         ['acUrl', 'url', 'http://localhost:19780'],
	textColor:       ['textColor', 'text', '#ffffff'],
	accentColor:     ['accentColor', 'accent', '#8084fa'],
	backgroundColor: ['backgroundColor', 'bg', '#15232d'],
	transparency:    ['transparency', 'transparency', 100],
};

// iCUE may inject a property as a window global or a scoped variable. Empty counts as unset.
function injected(name) {
	const usable = (v) => v !== undefined && v !== null && v !== '';
	if (Object.prototype.hasOwnProperty.call(window, name) && usable(window[name])) {
		return window[name];
	}
	try {
		const v = Function(`return typeof ${name} !== "undefined" ? ${name} : undefined`)();
		if (usable(v)) return v;
	} catch { /* not defined */ }
	return undefined;
}

function raw(key) {
	const [prop, param, fallback] = SPEC[key];
	const v = injected(prop);
	if (v !== undefined) return v;
	const q = query.get(param);
	return q !== null && q !== '' ? q : fallback;
}

function oneOf(v, allowed, fallback) {
	const s = String(v).toLowerCase();
	return allowed.includes(s) ? s : fallback;
}

function truthy(v) {
	return v === true || v === 1 || v === '1' || v === 'true';
}

function span(v) {
	const n = Number(String(v).trim());
	return (Number.isInteger(n) && n >= 1 && n <= 5 ? n : 5) * 60 * 1000;
}

// Null for the first available adapter.
function gpu(v) {
	const n = Number(String(v).trim());
	return Number.isInteger(n) && n >= 1 && n <= 255 ? n : null;
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);

// Accepts http://localhost:19780, localhost:19780 or a bare port; null for anything else.
export function portOf(v) {
	const text = String(v).trim();
	const valid = (n) => (Number.isInteger(n) && n > 0 && n < 65536 ? n : null);
	if (/^\d+$/.test(text)) return valid(Number(text));
	let u;
	try {
		u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `http://${text}`);
	} catch {
		return null;
	}
	if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname.toLowerCase())) return null;
	return u.port === '' ? null : valid(Number(u.port));
}

export function insideIcue() {
	return typeof iCUE_initialized !== 'undefined' && !!iCUE_initialized;
}

export function readSettings() {
	const t = Number(raw('transparency'));
	return {
		view: oneOf(raw('view'), VIEWS, 'graph'),
		metric: String(raw('metric')).toLowerCase(),
		windowMs: span(raw('span')),
		gpu: gpu(raw('gpu')),
		split: truthy(raw('split')),
		sort: String(raw('sort')).toLowerCase(),
		events: oneOf(raw('events'), EVENT_SETS, 'alerts'),
		token: String(raw('token')).trim(),
		port: portOf(raw('address')),
		textColor: String(raw('textColor')),
		accentColor: String(raw('accentColor')),
		backgroundColor: String(raw('backgroundColor')),
		transparency: Number.isFinite(t) ? Math.min(100, Math.max(0, t)) : 100,
	};
}
