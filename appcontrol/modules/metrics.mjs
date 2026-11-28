// How each metric reads its series from a sample and scales them. A series keeps its
// colour slot whatever else is shown.
export const SERIES_SLOTS = 4;

import { percent, rate, degrees, bytes, fahrenheit, fromCelsius } from './format.mjs';

// Value axis: possible is the reachable range (null if unbounded); step rounds the
// visible range ('magnitude': to the value's own order); fixed always shows the
// possible range; zeroBased starts at zero.
const PERCENT = { possible: [0, 100], step: 5 };
const RATE = { possible: null, step: 'magnitude', zeroBased: true };
const CELSIUS = { possible: [20, 100], step: 10, fixed: true };
const FAHRENHEIT = { possible: [68, 212], step: 18, fixed: true };

function gpuIds(sample) {
	return (sample?.gpu_load ?? []).map(g => g.gpu_id).sort((a, b) => a - b);
}

function tempGpuIds(sample) {
	return (sample?.temperature?.gpu ?? []).map(g => g.gpu_id).sort((a, b) => a - b);
}

// The chosen adapter, or the lowest-numbered one present.
export function gpuShown(sample, opts) {
	if (opts?.gpu != null) return opts.gpu;
	const ids = gpuIds(sample);
	return ids.length ? ids[0] : null;
}

export function gpuLoadOf(holder, id) {
	return (holder?.gpu_load ?? []).find(g => g.gpu_id === id)?.load_percent;
}

// The service's 0..100 deviation as 0..1.
function level(percentage) {
	return typeof percentage === 'number' ? Math.min(1, Math.max(0, percentage / 100)) : undefined;
}

// thermal(sample) -> { celsius, level } for the device the chart is about.
export const METRICS = {
	cpu: {
		label: 'CPU',
		axis: PERCENT,
		unit: 'percent',
		format: percent,
		seriesFor: () => [{ key: 'cpu', label: 'CPU', slot: 0 }],
		read: (s) => ({ cpu: s.cpu_percent }),
		thermal: (s) => s?.temperature?.cpu == null ? null : {
			celsius: s.temperature.cpu,
			level: level(s.temperature.cpu_deviation_percent),
		},
	},

	memory: {
		label: 'Memory',
		axis: PERCENT,
		unit: 'percent',
		format: percent,
		seriesFor: () => [{ key: 'memory', label: 'Memory', slot: 0 }],
		read: (s) => ({ memory: s.memory_percent }),
		subtitle: (s) => (s && s.memory_bytes != null && s.memory_total_bytes)
			? `${bytes(s.memory_bytes)} / ${bytes(s.memory_total_bytes)}`
			: '',
	},

	disk: {
		label: 'Disk',
		axis: PERCENT,
		unit: 'percent',
		format: percent,
		seriesFor: () => [{ key: 'disk', label: 'Disk', slot: 0 }],
		read: (s) => ({ disk: s.disk_percent }),
	},

	gpu: {
		label: 'GPU',
		axis: PERCENT,
		unit: 'percent',
		format: percent,
		seriesFor: (sample, opts) => {
			const id = gpuShown(sample, opts);
			return gpuLoadOf(sample, id) === undefined ? [] : [{ key: `gpu${id}`, label: 'GPU', slot: 0 }];
		},
		read: (s, opts) => {
			const id = gpuShown(s, opts);
			const load = gpuLoadOf(s, id);
			return load === undefined ? {} : { [`gpu${id}`]: load };
		},
		thermal: (s, opts) => {
			const id = gpuShown(s, opts);
			const t = (s?.temperature?.gpu ?? []).find(g => g.gpu_id === id);
			return t ? { celsius: t.temperature, level: level(t.deviation_percent) } : null;
		},
	},

	network: {
		label: 'Network',
		axis: RATE,
		unit: 'rate',
		format: rate,
		knee: true,
		// Combined by default; opts.net 'split' draws download and upload separately.
		seriesFor: (_sample, opts) => opts?.net === 'split'
			? [
				{ key: 'rx', label: 'Down', slot: 0, flat: 'download' },
				{ key: 'tx', label: 'Up', slot: 1, flat: 'upload' },
			]
			: [{ key: 'total', label: 'Network', slot: 0 }],
		// Already bytes per second. NIC octets with framing, so not comparable with per-app figures.
		read: (s, opts) => opts?.net === 'split'
			? { rx: s.net_rx_bytes, tx: s.net_tx_bytes }
			: { total: (s.net_rx_bytes ?? 0) + (s.net_tx_bytes ?? 0) },
	},

	temperature: {
		label: 'Temperature',
		get axis() { return fahrenheit() ? FAHRENHEIT : CELSIUS; },
		unit: 'degrees',
		format: degrees,
		seriesFor: (sample) => {
			const out = [];
			if (sample?.temperature?.cpu != null) {
				out.push({ key: 'tcpu', label: 'CPU', slot: 0 });
			}
			tempGpuIds(sample).forEach((id, i) => {
				out.push({
					key: `tgpu${id}`,
					label: `GPU ${id}`,
					slot: (i + 1) % SERIES_SLOTS,
				});
			});
			return out;
		},
		read: (s) => {
			const out = {};
			if (s.temperature?.cpu != null) out.tcpu = fromCelsius(s.temperature.cpu);
			for (const g of s.temperature?.gpu ?? []) out[`tgpu${g.gpu_id}`] = fromCelsius(g.temperature);
			return out;
		},
	},
};

export function resolveMetric(name) {
	return METRICS[name] ?? METRICS.cpu;
}

// Must cover the service's sort_by values (cpu, memory, disk, network, gpu): a missing
// key falls back to cpu. level tints the figure's pill.
const MB = 1024 * 1024;
const shareLevel = v => v < 5 ? 'low' : v < 30 ? 'medium' : 'high';
const memoryLevel = v => v < 300 * MB ? 'low' : v < 1024 * MB ? 'medium' : 'high';
const rateLevel = () => 'low';

export const APP_SORTS = {
	cpu:     { label: 'CPU',     unit: 'percent', field: b => b.cpu_percent,  format: percent, level: shareLevel },
	memory:  { label: 'Memory',  unit: 'bytes',   field: b => b.memory_bytes, format: bytes,   level: memoryLevel },
	disk:    { label: 'Disk',    unit: 'bytes',   field: b => b.disk_bytes,   format: bytes,   level: rateLevel },
	network: { label: 'Network', unit: 'rate',    field: b => (b.net_rx_bytes ?? 0) + (b.net_tx_bytes ?? 0), format: rate, level: rateLevel },
	// Peak across adapters, as the service ranks.
	gpu:     { label: 'GPU',     unit: 'percent', field: b => peakGpu(b), format: percent, level: shareLevel },
};

function peakGpu(b) {
	let peak = 0;
	for (const g of b.gpu_load ?? []) {
		if (typeof g?.load_percent === 'number' && g.load_percent > peak) peak = g.load_percent;
	}
	return peak;
}

// System totals for the list's heading. Disk has none: a percentage against per-app bytes.
export const SYSTEM_TOTALS = {
	cpu:     s => percent(s.cpu_percent),
	memory:  s => bytes(s.memory_bytes),
	disk:    () => '',
	network: s => s.net_app_available === false
		? '—'
		: rate((s.net_rx_bytes ?? 0) + (s.net_tx_bytes ?? 0)),
	gpu:     s => percent(peakGpu({ gpu_load: s.gpu_load })),
};

export function resolveSort(name) {
	return APP_SORTS[name] ? name : 'cpu';
}
