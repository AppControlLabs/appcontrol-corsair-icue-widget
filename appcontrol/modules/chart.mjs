// Canvas stepped-area chart over a fixed, advancing time window.

import { axisTick, shortTime } from './format.mjs';
import { seriesColor, axisTextColor, graphColors, mixHex, mixHexA, hexA } from './theme.mjs';
import { KneeSolver, YScale } from './knee.mjs';

// A step longer than this is a gap. Wider than the sampling period because history
// lags the live stream by about 3 s.
const GAP_MS = 6000;

// The right edge trails real time, so a sample arrives before the edge reaches it.
const EDGE_LAG_MS = 2000;
// A sample this close to the edge is drawn at its predecessor's height, then eases to its own.
const TAIL_MS = 500;
const ANIM_MS = 167;
const SAME_HEIGHT = 0.001;
// Steps smaller than this fraction of the plot are dropped.
const SIMPLIFY = 0.01;
const FILL_TOP = 0.4;
const RAMP_STOPS = 24;
// Temperature strip, in 10px-label units.
const STRIP_H = 12, STRIP_GAP = 8;
const AXIS_GAP = 10;

// Reduced motion: no easing or pulse, one redraw a second.
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
const CALM_FRAME_MS = 1000;

function easeInOutCubic(t) {
	return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export function createChart(canvas, metric, opts = {}) {
	const ctx = canvas.getContext('2d');
	const windowMs = opts.windowMs ?? 5 * 60 * 1000;
	let points = [];          // { t, v: { key: number } }, oldest first
	let series = [];
	let dim = false;
	// Kept between frames: the knee solver's thresholds are hysteresis.
	const kneeSolver = metric.knee ? new KneeSolver() : null;
	let scale = null;
	// Dimensions are written for a 10px label and multiplied by k.
	let k = 1;
	let fontFamily = 'sans-serif';
	// Per series: timestamp -> { from, to, start }; start is null once arrived.
	const books = new Map();
	let hasStrip = false;
	let gutter = 0;

	// opts.thermal(sample) -> { level: 0..1 or undefined, text }.
	function entry(sample) {
		const thermal = opts.thermal?.(sample);
		if (thermal) hasStrip = true;
		return { t: sample.timestamp, v: metric.read(sample, opts), lv: thermal?.level, rd: thermal?.text };
	}

	function measureGutter() {
		ctx.font = `${10 * k}px ${fontFamily}`;
		const widest = { percent: ['100%'], rate: ['999K', '9.9M'], degrees: ['212°'] }[metric.unit] ?? ['100'];
		if (opts.thermal) widest.push('100°C', '212°F');
		gutter = Math.ceil(Math.max(...widest.map(t => ctx.measureText(t).width)));
	}

	function resolveSeries(sample) {
		const next = metric.seriesFor(sample, opts);
		if (!next.length) return;
		if (next.length !== series.length || next.some((s, i) => s.key !== series[i].key)) {
			series = next;
		}
	}

	function trim() {
		const cutoff = Date.now() - EDGE_LAG_MS - windowMs - GAP_MS;
		let i = 0;
		while (i < points.length && points[i].t < cutoff) i++;
		if (!i) return;
		for (const p of points.splice(0, i)) {
			for (const book of books.values()) book.delete(p.t);
		}
	}

	function schedule() { lastFrame = 0; }

	function push(sample) {
		if (!sample || sample.timestamp == null) return;
		resolveSeries(sample);
		const last = points[points.length - 1];
		if (last && sample.timestamp <= last.t) { patch(sample); return; }
		points.push(entry(sample));
		trim();
		schedule();
	}

	// Correction frames carry no system block, so only real numbers are merged.
	function patch(sample) {
		if (!sample || sample.timestamp == null) return;
		const p = points.find(p => p.t === sample.timestamp);
		if (!p) return;
		let changed = false;
		for (const [key, val] of Object.entries(metric.read(sample, opts))) {
			if (typeof val === 'number') { p.v[key] = val; changed = true; }
		}
		if (changed) schedule();
	}

	function seed(samples) {
		const have = new Set(points.map(p => p.t));
		for (const s of samples) {
			if (!s || s.timestamp == null || have.has(s.timestamp)) continue;
			resolveSeries(s);
			points.push(entry(s));
		}
		points.sort((a, b) => a.t - b.t);
		trim();
		schedule();
	}

	function latest() {
		return points.length ? points[points.length - 1] : null;
	}

	function setDim(on) { dim = on; schedule(); }

	// The lowest and highest values on show, rounded outwards to the axis step.
	function visibleRange(t0, edge) {
		const axis = metric.axis;
		const samples = [];
		if (axis.fixed) return { min: axis.possible[0], max: axis.possible[1], samples };

		let lo = Infinity, hi = -Infinity;
		for (const p of points) {
			// Samples the edge has not reached must not move the scale.
			if (p.t > edge) break;
			if (p.t < t0 - 1000) continue;
			for (const s of series) {
				const val = p.v[s.key];
				if (typeof val !== 'number') continue;
				if (val < lo) lo = val;
				if (val > hi) hi = val;
				if (kneeSolver) samples.push(val);
			}
		}
		if (lo > hi) { lo = hi = axis.possible ? axis.possible[0] : 0; }
		if (axis.zeroBased) lo = 0;

		const step = axis.step === 'magnitude'
			? (hi > 0 ? Math.pow(10, Math.floor(Math.log10(hi))) : 10)
			: axis.step;
		let min = Math.floor(lo / step) * step;
		let max = Math.ceil(hi / step) * step;
		if (axis.possible) {
			const [low, high] = axis.possible;
			min = Math.min(Math.max(min, low), high - step);
			max = Math.min(Math.max(max, low + step), high);
		}
		if (max <= min) max = min + step;
		return { min, max, samples };
	}

	function scaleFor(w, h) {
		const strip = hasStrip ? (STRIP_H + STRIP_GAP) * k : 0;
		const pad = { l: 8 * k, r: AXIS_GAP * k + gutter + 4 * k, t: 10 * k, b: 18 * k + strip };
		const plotW = Math.max(1, w - pad.l - pad.r);
		const plotH = Math.max(1, h - pad.t - pad.b);

		const edge = Date.now() - EDGE_LAG_MS;
		const t0 = edge - windowMs;

		const range = visibleRange(t0, edge);
		scale = kneeSolver
			? kneeSolver.solve(range.samples, range.min, range.max)
			: YScale.linear(range.min, range.max);

		return {
			pad, plotW, plotH, t0, edge, scale,
			axisX: pad.l + plotW + AXIS_GAP * k,
			x: (t) => pad.l + ((t - t0) / windowMs) * plotW,
			// rel is a fraction of the plot height: linear to the knee, logarithmic above.
			y: (rel) => pad.t + plotH - rel * plotH,
		};
	}

	function resize() {
		const dpr = window.devicePixelRatio || 1;
		const style = getComputedStyle(canvas);
		k = (parseFloat(style.fontSize) || 10) / 10;
		fontFamily = style.fontFamily || 'sans-serif';
		measureGutter();
		const r = canvas.getBoundingClientRect();
		const w = Math.max(1, Math.round(r.width));
		const h = Math.max(1, Math.round(r.height));
		if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
			canvas.width = w * dpr;
			canvas.height = h * dpr;
		}
		ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
		draw();
	}

	function heightOf(a, tick) {
		if (a.start === null) return a.to;
		if (reducedMotion.matches) { a.start = null; return a.to; }
		const progress = (tick - a.start) / ANIM_MS;
		if (progress >= 1) { a.start = null; return a.to; }
		return a.from + (a.to - a.from) * easeInOutCubic(progress);
	}

	// Runs of { t, y }, split wherever a sample is missing.
	function runsFor(key, S, tick) {
		let book = books.get(key);
		if (!book) books.set(key, book = new Map());
		const first = book.size === 0 && !reducedMotion.matches;
		const tailStart = S.edge - TAIL_MS;

		const runs = [];
		let run = null;
		let prev = null;
		for (const p of points) {
			const val = p.v[key];
			if (typeof val !== 'number') { run = null; continue; }
			if (run && p.t - prev.t > GAP_MS) run = null;

			const target = S.scale.relativeOf(val);
			let a = book.get(p.t);
			let y;
			if (run && p.t > tailStart) {
				y = prev.y;
				if (a) { a.from = a.to = y; a.start = null; }
				else book.set(p.t, { from: y, to: y, start: null });
			} else {
				if (!a) {
					a = first ? { from: 0, to: target, start: tick } : { from: target, to: target, start: null };
					book.set(p.t, a);
				} else if (Math.abs(a.to - target) > SAME_HEIGHT) {
					a.from = heightOf(a, tick);
					a.to = target;
					a.start = tick;
				}
				y = heightOf(a, tick);
			}

			if (!run) runs.push(run = []);
			prev = { t: p.t, y };
			run.push(prev);
		}
		return runs;
	}

	function simplified(run) {
		const kept = [];
		let lastY = 0;
		for (let i = 0; i < run.length; i++) {
			const ends = i === 0 || i === run.length - 1;
			if (!ends && Math.abs(run[i].y - lastY) < SIMPLIFY) continue;
			kept.push(run[i]);
			lastY = run[i].y;
		}
		return kept;
	}

	function draw() {
		const r = canvas.getBoundingClientRect();
		const w = Math.max(1, r.width), h = Math.max(1, r.height);
		ctx.clearRect(0, 0, w, h);
		if (!series.length) return;

		const S = scaleFor(w, h);
		const tick = performance.now();
		ctx.globalAlpha = dim ? 0.4 : 1;

		drawAxes(S, w, h);

		const single = series.length === 1;
		const dots = [];

		ctx.save();
		ctx.beginPath();
		ctx.rect(S.pad.l, 0, S.plotW, h);
		ctx.clip();

		for (const s of series) {
			const runs = runsFor(s.key, S, tick);
			for (let i = 0; i < runs.length; i++) {
				const run = simplified(runs[i]);
				const newest = run[run.length - 1];
				// Only the last run holds its value out to the edge, and only while fresh.
				const live = i === runs.length - 1 && S.edge - newest.t <= GAP_MS;
				strokeRun(run, s, S, single, live && newest.t < S.edge);

				if (live) {
					let at = null;
					for (const q of run) {
						if (q.t > S.edge) break;
						at = q;
					}
					if (at) dots.push({ y: at.y, s });
				}
			}
		}
		if (hasStrip) drawStrip(S, h);
		ctx.restore();

		for (const d of dots) {
			drawPulse(S.x(S.edge), S.y(d.y),
				strokeColorAt(S.scale.valueAt(d.y), d.s, S, single), tick);
		}

		ctx.globalAlpha = 1;
	}

	function timeStep() {
		if (windowMs <= 60_000) return 15_000;
		if (windowMs <= 120_000) return 30_000;
		return 60_000;
	}

	function timeLabel(t) {
		const seconds = new Date(t).getSeconds();
		return seconds === 0 ? shortTime(t) : `:${String(seconds).padStart(2, '0')}`;
	}

	function drawAxes(S, w, h) {
		ctx.save();
		ctx.fillStyle = axisTextColor();
		ctx.font = `${10 * k}px ${fontFamily}`;

		ctx.textAlign = 'left';
		ctx.textBaseline = 'middle';
		ctx.fillText(axisTick(S.scale.max, metric.unit), S.axisX, S.pad.t);
		ctx.fillText(axisTick(S.scale.min, metric.unit), S.axisX, S.pad.t + S.plotH);

		if (hasStrip) {
			const reading = points.length ? points[points.length - 1].rd : '';
			if (reading) ctx.fillText(reading, S.axisX, h - 18 * k - STRIP_H * k / 2);
		}

		// The knee rule: where the scale stops being proportional.
		if (S.scale.hasKnee) {
			const y = Math.round(S.pad.t + S.plotH - S.scale.kneeFraction * S.plotH) + 0.5;
			ctx.save();
			ctx.setLineDash([3 * k, 3 * k]);
			ctx.lineWidth = Math.max(1, k / 2);
			ctx.strokeStyle = axisTextColor();
			ctx.globalAlpha = (dim ? 0.4 : 1) * 0.5;
			ctx.beginPath();
			ctx.moveTo(S.pad.l, y);
			ctx.lineTo(S.pad.l + S.plotW, y);
			ctx.stroke();
			ctx.restore();

			ctx.fillText(axisTick(S.scale.knee, metric.unit), S.axisX, y);
		}

		ctx.textAlign = 'center';
		ctx.textBaseline = 'top';
		const step = timeStep();
		for (let t = Math.ceil(S.t0 / step) * step; t <= S.edge; t += step) {
			const x = Math.round(S.x(t)) + 0.5;
			ctx.fillText(timeLabel(t), x, h - 14 * k);
		}
		ctx.restore();
	}

	// How warm a value is drawn, 0..1. A bounded metric warms over the upper half of its
	// range, a kneed one above the knee.
	function warmth(value, S) {
		if (S.scale.hasKnee) {
			const span = S.scale.max - S.scale.knee;
			return span > 0 ? Math.min(Math.max((value - S.scale.knee) / span, 0), 1) : 0;
		}
		const possible = metric.axis.possible;
		if (!possible) return 0;
		const reach = (value - possible[0]) / (possible[1] - possible[0]);
		return Math.min(Math.max((reach - 0.5) / 0.5, 0), 1);
	}

	function ramp(S, colorAt) {
		const grad = ctx.createLinearGradient(0, S.pad.t, 0, S.pad.t + S.plotH);
		for (let i = 0; i <= RAMP_STOPS; i++) {
			const stop = i / RAMP_STOPS;
			grad.addColorStop(stop, colorAt(S.scale.valueAt(1 - stop), stop));
		}
		return grad;
	}

	// One series gets the ramp; several get flat colours.
	function strokePaint(s, S, single) {
		const g = graphColors();
		if (s.flat) return g[s.flat] ?? g.base;
		if (!single) return seriesColor(s.slot);
		return ramp(S, (value) => mixHex(g.base, g.hot, warmth(value, S)));
	}

	function strokeColorAt(value, s, S, single) {
		const g = graphColors();
		if (s.flat) return g[s.flat] ?? g.base;
		if (!single) return seriesColor(s.slot);
		return mixHex(g.base, g.hot, warmth(value, S));
	}

	// A band mirrored about its middle; half-height grows with the square of the level.
	function stripColor(lv, g) {
		const q = 1 - lv;
		if (q >= 0.5) return hexA(g.base, 0.4);
		if (q >= 0.25) return mixHexA(g.hot, g.base, (q - 0.25) / 0.25, 0.4);
		return hexA(g.hot, 0.7 - 0.3 * (q / 0.25));
	}

	function drawStrip(S, h) {
		const raw = [];
		for (const p of points) {
			if (p.t > S.edge) break;
			if (typeof p.lv === 'number') raw.push({ t: p.t, lv: p.lv });
		}
		if (!raw.length) return;
		const newest = raw[raw.length - 1];
		if (S.edge - newest.t <= GAP_MS) raw.push({ t: S.edge, lv: newest.lv });

		// Catmull-Rom at the midpoint.
		const n = raw.length;
		const pts = raw.map((p1, i) => {
			const p0 = raw[Math.max(i - 1, 0)];
			const p2 = raw[Math.min(i + 1, n - 1)];
			const p3 = i < n - 2 ? raw[i + 2] : p2;
			const lv = 0.5 * (2 * p1.lv + (p2.lv - p0.lv) * 0.5
				+ (2 * p0.lv - 5 * p1.lv + 4 * p2.lv - p3.lv) * 0.25
				+ (3 * p1.lv - p0.lv - 3 * p2.lv + p3.lv) * 0.125);
			return { x: S.x(p1.t), lv: Math.min(1, Math.max(0, lv)) };
		});

		const half = STRIP_H * k / 2;
		const mid = h - 18 * k - half;
		const rise = (lv) => (half - k) * lv * lv + k;

		const x0 = pts[0].x, x1 = pts[pts.length - 1].x;
		if (x1 <= x0) return;
		const g = graphColors();
		// One stop per sample: a subset would shift every second and cycle the colours.
		const grad = ctx.createLinearGradient(x0, 0, x1, 0);
		for (const p of pts) {
			grad.addColorStop(Math.min(1, Math.max(0, (p.x - x0) / (x1 - x0))), stripColor(p.lv, g));
		}

		ctx.fillStyle = grad;
		ctx.beginPath();
		ctx.moveTo(pts[0].x, mid - rise(pts[0].lv));
		for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, mid - rise(pts[i].lv));
		for (let i = pts.length - 1; i >= 0; i--) ctx.lineTo(pts[i].x, mid + rise(pts[i].lv));
		ctx.closePath();
		ctx.fill();
	}

	// Live dot: two circles a beat apart, growing and fading.
	const PULSE_MS = 1300, PULSE_MIN_R = 3, PULSE_MAX_R = 21;

	function easeInOutQuad(t) {
		return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
	}

	function interval(t, begin, end) {
		if (t <= begin) return 0;
		if (t >= end) return 1;
		return (t - begin) / (end - begin);
	}

	function drawPulse(x, y, color, nowMs) {
		const t = (nowMs % PULSE_MS) / PULSE_MS;
		ctx.save();
		for (const [from, to] of reducedMotion.matches ? [] : [[0.0, 0.77], [0.23, 1.0]]) {
			const e = easeInOutQuad(interval(t, from, to));
			const r = k * (PULSE_MIN_R + (PULSE_MAX_R - PULSE_MIN_R) * e) / 2;
			const alpha = 0.5 * (1 - e);
			if (alpha <= 0) continue;
			ctx.globalAlpha = (dim ? 0.4 : 1) * alpha;
			ctx.fillStyle = color;
			ctx.beginPath();
			ctx.arc(x, y, r, 0, Math.PI * 2);
			ctx.fill();
		}
		ctx.globalAlpha = dim ? 0.4 : 1;
		ctx.fillStyle = color;
		ctx.beginPath();
		ctx.arc(x, y, k * PULSE_MIN_R / 2, 0, Math.PI * 2);
		ctx.fill();
		ctx.restore();
	}

	function fillPaint(s, S, single) {
		const g = graphColors();
		if (single && !s.flat) {
			return ramp(S, (value, stop) =>
				mixHexA(g.base, g.hot, warmth(value, S), FILL_TOP * (1 - stop)));
		}
		const grad = ctx.createLinearGradient(0, S.pad.t, 0, S.pad.t + S.plotH);
		const c = s.flat ? (g[s.flat] ?? g.base) : seriesColor(s.slot);
		grad.addColorStop(0, hexA(c, 0.16));
		grad.addColorStop(1, hexA(c, 0.02));
		return grad;
	}

	function strokeRun(run, s, S, single, holdToEdge) {
		const pts = [];
		for (let i = 0; i < run.length; i++) {
			const x = S.x(run[i].t), y = S.y(run[i].y);
			if (i > 0) pts.push([x, S.y(run[i - 1].y)]);
			pts.push([x, y]);
		}
		if (holdToEdge) {
			pts.push([S.x(S.edge), S.y(run[run.length - 1].y)]);
		}

		const baseline = S.pad.t + S.plotH;

		ctx.fillStyle = fillPaint(s, S, single);
		ctx.beginPath();
		ctx.moveTo(pts[0][0], baseline);
		tracePath(pts, false);
		ctx.lineTo(pts[pts.length - 1][0], baseline);
		ctx.closePath();
		ctx.fill();

		ctx.strokeStyle = strokePaint(s, S, single);
		ctx.lineWidth = Math.max(1, k);
		ctx.lineJoin = 'round';
		ctx.lineCap = 'round';
		ctx.beginPath();
		tracePath(pts, true);
		ctx.stroke();
	}

	// arcTo clamps the radius to the shorter adjoining segment.
	const CORNER_R = 5;
	// startWithMove: the fill path has already moved to the baseline, and a second
	// moveTo would start a new subpath.
	function tracePath(pts, startWithMove) {
		if (!pts.length) return;
		if (startWithMove) ctx.moveTo(pts[0][0], pts[0][1]);
		else ctx.lineTo(pts[0][0], pts[0][1]);
		for (let i = 1; i < pts.length - 1; i++) {
			const [px, py] = pts[i - 1], [cx, cy] = pts[i], [nx, ny] = pts[i + 1];
			const inLen = Math.hypot(cx - px, cy - py);
			const outLen = Math.hypot(nx - cx, ny - cy);
			const r = Math.min(CORNER_R * k, inLen / 2, outLen / 2);
			if (r > 0.5) ctx.arcTo(cx, cy, nx, ny, r);
			else ctx.lineTo(cx, cy);
		}
		const last = pts[pts.length - 1];
		ctx.lineTo(last[0], last[1]);
	}

	const ro = new ResizeObserver(() => resize());
	// The axis column is measured in the page font, which can load late.
	let destroyed = false;
	document.fonts?.ready.then(() => { if (!destroyed) resize(); });
	ro.observe(canvas);
	resize();

	// Drawn every frame so the trace glides; capped at 30 fps and paused while hidden.
	const hostFps = typeof iCUE !== 'undefined' && iCUE && Number(iCUE.fpsLimit) > 0 ? Number(iCUE.fpsLimit) : 30;
	const FRAME_MS = 1000 / Math.min(30, hostFps);
	let loopId = 0;
	let lastFrame = 0;

	function frame(ts) {
		loopId = requestAnimationFrame(frame);
		if (ts - lastFrame < (reducedMotion.matches ? CALM_FRAME_MS : FRAME_MS)) return;
		lastFrame = ts;
		trim();
		draw();
	}

	function startLoop() {
		if (!loopId) loopId = requestAnimationFrame(frame);
	}

	function stopLoop() {
		if (loopId) { cancelAnimationFrame(loopId); loopId = 0; }
	}

	const onVisibility = () => document.hidden ? stopLoop() : startLoop();
	document.addEventListener('visibilitychange', onVisibility);
	startLoop();

	return {
		push, patch, seed, latest, setDim, resize,
		series: () => series,
		destroy() {
			destroyed = true;
			stopLoop();
			ro.disconnect();
			document.removeEventListener('visibilitychange', onVisibility);
		},
	};
}
