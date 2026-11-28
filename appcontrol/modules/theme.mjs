// Text, accent and background come from the settings. Series colours are per mode in
// the stylesheet; the mode follows the background's luminance.

let cache = null;
let applied = '';

// Accepts #rgb, #rrggbb and #rrggbbaa (alpha dropped); null otherwise.
export function toHex(color) {
	const s = String(color ?? '').trim().toLowerCase();
	let m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
	if (m) return `#${m[1]}${m[1]}${m[2]}${m[2]}${m[3]}${m[3]}`;
	m = /^#([0-9a-f]{6})(?:[0-9a-f]{2})?$/.exec(s);
	return m ? `#${m[1]}` : null;
}

function rgb(hex) {
	const n = parseInt(hex.slice(1), 16);
	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function hexA(hex, a) {
	const [r, g, b] = rgb(hex);
	return `rgba(${r},${g},${b},${a})`;
}

export function mixHex(from, to, t) {
	const a = rgb(from), b = rgb(to);
	const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
	return `rgb(${c[0]},${c[1]},${c[2]})`;
}

export function mixHexA(from, to, t, alpha) {
	const a = rgb(from), b = rgb(to);
	const c = a.map((v, i) => Math.round(v + (b[i] - v) * t));
	return `rgba(${c[0]},${c[1]},${c[2]},${alpha})`;
}

function luminance(hex) {
	const [r, g, b] = rgb(hex).map(v => {
		const c = v / 255;
		return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function applyColors(s) {
	const text = toHex(s.textColor) ?? '#ffffff';
	const accent = toHex(s.accentColor) ?? '#8084fa';
	const bg = toHex(s.backgroundColor) ?? '#15232d';
	const opacity = s.transparency / 100;

	const key = `${text}|${accent}|${bg}|${opacity}`;
	if (key === applied) return;
	applied = key;

	const root = document.documentElement;
	root.dataset.theme = luminance(bg) > 0.4 ? 'light' : 'dark';
	root.style.setProperty('--text-color', text);
	root.style.setProperty('--accent-color', accent);
	root.style.setProperty('--bg-color', bg);
	root.style.setProperty('--bg-opacity', String(opacity));
	cache = null;
}

function resolved() {
	if (cache) return cache;
	const root = document.documentElement;
	const cs = getComputedStyle(root);
	const get = (n, fallback) => (cs.getPropertyValue(n).trim() || fallback);
	const text = toHex(get('--text-color', '')) ?? '#ffffff';
	const base = toHex(get('--accent-color', '')) ?? '#8084fa';
	const hot = toHex(get('--graph-hot', '')) ?? '#e82418';
	cache = {
		series: [
			get('--series-0', '#2F93DE'),
			get('--series-1', '#C07E33'),
			get('--series-2', '#9A6FD2'),
			get('--series-3', '#3EA275'),
		],
		axisText: hexA(text, 0.5),
		// Single-series ramp: hot at the top of the range, the base colour below.
		graph: {
			hot,
			base,
			download: base,
			upload: toHex(get('--graph-upload', '')) ?? '#34a54e',
		},
	};
	return cache;
}

export function seriesColor(slot) {
	const s = resolved().series;
	return s[slot % s.length];
}

export function graphColors() { return resolved().graph; }
export function axisTextColor() { return resolved().axisText; }
