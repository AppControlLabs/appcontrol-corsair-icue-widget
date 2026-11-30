const KB = 1024, MB = KB * 1024, GB = MB * 1024;

export function percent(v) {
	if (v === null || v === undefined) return '—';
	return `${v.toFixed(v < 10 ? 1 : 0)}%`;
}

export function bytes(v) {
	if (v === null || v === undefined) return '—';
	if (v >= GB) return `${(v / GB).toFixed(1)} GB`;
	if (v >= MB) return `${(v / MB).toFixed(1)} MB`;
	if (v >= KB) return `${(v / KB).toFixed(0)} KB`;
	return `${v} B`;
}

// Decimal units, as networking is quoted. Values are already per second.
const KRATE = 1000, MRATE = 1e6, GRATE = 1e9;

export function rate(v) {
	if (v === null || v === undefined) return '—';
	if (v >= GRATE) return `${(v / GRATE).toFixed(1)} GB/s`;
	if (v >= MRATE) return `${(v / MRATE).toFixed(1)} MB/s`;
	if (v >= KRATE) return `${Math.round(v / KRATE)} KB/s`;
	return `${Math.round(v)} B/s`;
}

// iCUE's setting, or ?unit=f in a browser.
export function fahrenheit() {
	try {
		if (typeof iCUE !== 'undefined' && iCUE?.defaultTemperatureUnit) {
			return String(iCUE.defaultTemperatureUnit()).includes('F');
		}
	} catch { /* not iCUE */ }
	return new URLSearchParams(location.search).get('unit') === 'f';
}

// The service reports Celsius.
export function fromCelsius(c) {
	return fahrenheit() ? c * 9 / 5 + 32 : c;
}

export function degrees(v) {
	if (v === null || v === undefined) return '—';
	return `${Math.round(v)}°${fahrenheit() ? 'F' : 'C'}`;
}

export function count(v) {
	if (v === null || v === undefined) return '—';
	return String(v);
}

export function axisTick(v, kind) {
	if (kind === 'percent') return `${Math.round(v)}%`;
	if (kind === 'rate') {
		if (v >= MRATE) return `${(v / MRATE).toFixed(v >= 10 * MRATE ? 0 : 1)}M`;
		if (v >= KRATE) return `${Math.round(v / KRATE)}K`;
		return `${Math.round(v)}`;
	}
	if (kind === 'degrees') return `${Math.round(v)}°`;
	return String(Math.round(v));
}

export function clockTime(ms) {
	const d = new Date(ms);
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
}

export function shortTime(ms) {
	const d = new Date(ms);
	return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// The time of day for today's events, the date for older ones.
export function eventTime(ms) {
	const d = new Date(ms);
	if (d.toDateString() === new Date().toDateString()) return shortTime(ms);
	return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

// EventType_BlockedProcessCreate -> Blocked Process Create
export function eventLabel(t) {
	if (!t) return 'Event';
	return String(t)
		.replace(/^EventType_/, '')
		.replace(/([a-z0-9])([A-Z])/g, '$1 $2')
		.replace(/_/g, ' ');
}
