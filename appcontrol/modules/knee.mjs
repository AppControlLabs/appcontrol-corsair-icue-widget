// Kneed Y scale: linear up to the knee over a fixed share of the plot, logarithmic
// above it, so a burst does not flatten the baseline.

// Share of the plot height given to the linear region.
export const DEFAULT_KNEE_FRACTION = 0.6;

// Below this rate nothing meaningful is happening.
export const IDLE_FLOOR_BYTES_PER_SECOND = 1024;

export class YScale {
	static linear(min, max) {
		const s = new YScale();
		s.min = min; s.max = max; s.knee = null;
		s.kneeFraction = DEFAULT_KNEE_FRACTION;
		return s;
	}

	static kneed(max, knee, kneeFraction = DEFAULT_KNEE_FRACTION) {
		const s = new YScale();
		s.min = 0; s.max = max; s.knee = knee; s.kneeFraction = kneeFraction;
		return s;
	}

	get hasKnee() { return this.knee != null; }

	// Height of value, 0..1.
	relativeOf(value) {
		const knee = this.knee;
		if (knee == null) {
			const span = this.max - this.min;
			if (span <= 0) return 0;
			return clamp01((value - this.min) / span);
		}
		if (value <= 0) return 0;
		if (value <= knee) return clamp01(this.kneeFraction * (value / knee));
		if (this.max <= knee) return 1;
		const progress = Math.log(value / knee) / Math.log(this.max / knee);
		return clamp01(this.kneeFraction + (1 - this.kneeFraction) * progress);
	}

	// Inverse of relativeOf.
	valueAt(relative) {
		const r = clamp01(relative);
		const knee = this.knee;
		if (knee == null) return this.min + r * (this.max - this.min);
		if (r <= this.kneeFraction) return knee * (r / this.kneeFraction);
		if (this.max <= knee) return this.max;
		const progress = (r - this.kneeFraction) / (1 - this.kneeFraction);
		return knee * Math.pow(this.max / knee, progress);
	}
}

function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

// Ceils to a multiple of its own magnitude: 56 -> 60, 1234 -> 2000.
export function magnitudeCeil(value) {
	if (!Number.isFinite(value) || value <= 0) return null;
	const power = Math.floor(Math.log(value) / Math.LN10);
	const step = Math.pow(10, power);
	return Math.ceil(value / step) * step;
}

function quantile(sorted, q) {
	const rank = Math.ceil(q * sorted.length) - 1;
	return sorted[Math.min(Math.max(rank, 0), sorted.length - 1)];
}

// Stateful: the thresholds are hysteresis.
export class KneeSolver {
	constructor(opts = {}) {
		this.idleFloor = opts.idleFloor ?? IDLE_FLOOR_BYTES_PER_SECOND;
		this.percentile = opts.percentile ?? 0.90;
		this.medianBound = opts.medianBound ?? 10.0;
		this.engageRatio = opts.engageRatio ?? 8.0;
		this.disengageRatio = opts.disengageRatio ?? 4.0;   // < engageRatio: anti-flicker
		this.moveRatio = opts.moveRatio ?? 1.5;
		this.kneeFraction = opts.kneeFraction ?? DEFAULT_KNEE_FRACTION;
		this._knee = null;
	}

	get engagedKnee() { return this._knee; }

	// Linear when the window does not warrant a knee.
	solve(samples, min, max) {
		const linear = YScale.linear(min, max);

		if (min !== 0) { this._knee = null; return linear; }

		const proposed = this._proposeKnee(samples);
		if (proposed == null || !Number.isFinite(max) || max <= 0) {
			this._knee = null;
			return linear;
		}

		let knee = this._knee;
		if (knee == null) {
			if (max / proposed < this.engageRatio) return linear;
			knee = proposed;
		} else if (proposed >= knee * this.moveRatio || proposed <= knee / this.moveRatio) {
			knee = proposed;
		}

		if (max / knee < this.disengageRatio) { this._knee = null; return linear; }

		this._knee = knee;
		return YScale.kneed(max, knee, this.kneeFraction);
	}

	_proposeKnee(samples) {
		const active = [];
		for (const v of samples) if (typeof v === 'number' && v >= this.idleFloor) active.push(v);
		if (!active.length) return null;
		active.sort((a, b) => a - b);

		const normal = quantile(active, this.percentile);
		const median = quantile(active, 0.5);
		// The median bound keeps the knee near the normal level, not near the burst.
		return magnitudeCeil(Math.min(normal, this.medianBound * median));
	}
}
