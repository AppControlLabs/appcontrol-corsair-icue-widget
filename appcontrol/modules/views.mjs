// mount() wires the chosen view to the service and returns a handle that tears it down.

import {
	STATE, configure, openStream, backfillSystem, fetchHistory, fetchHardware, stateForError,
} from './api.mjs';
import {
	APP_SORTS, SYSTEM_TOTALS, resolveMetric, resolveSort, gpuShown, gpuLoadOf,
} from './metrics.mjs';
import { clockTime, eventTime, degrees, fromCelsius, percent } from './format.mjs';
import { displayName, publisherFor, loadBinaryMeta, onNamesResolved } from './binaries.mjs';
import { seriesColor, graphColors } from './theme.mjs';
import { createChart } from './chart.mjs';
import { createRowList, measure } from './rows.mjs';
import { iconFor, iconCopy, forgetMissingIcons } from './icons.mjs';
import { eventIcon, activityIcon, eventSubject, eventDescription } from './events.mjs';
import { EVENT_LIMIT, MAX_APPS } from './settings.mjs';

const $ = (id) => document.getElementById(id);

const STATUS_TEXT = {
	[STATE.NO_TOKEN]:     'Not set up',
	[STATE.BAD_ADDRESS]:  'Not set up',
	[STATE.CONNECTING]:   'Connecting',
	[STATE.LIVE]:         '',
	[STATE.RECONNECTING]: 'Reconnecting',
	[STATE.UNAUTHORIZED]: 'Code rejected',
	[STATE.UNLICENSED]:   'Not licensed',
	[STATE.STARTING]:     'Service starting',
	[STATE.OFFLINE]:      'Not reachable',
};

const WHERE_IN_APP = 'Copy it from AppControl: Settings, AI Assistant Integration.';

// States that cover the widget; starting and offline only until data has arrived.
const OVERLAY = {
	[STATE.NO_TOKEN]: ['Paste the AppControl access code',
		`${WHERE_IN_APP} Paste it into this widget's settings, under Connection.`],
	[STATE.BAD_ADDRESS]: ['Check the AppControl address',
		`It looks like http://localhost:19780. ${WHERE_IN_APP}`],
	[STATE.UNAUTHORIZED]: ['Access code rejected',
		`${WHERE_IN_APP} Paste the current one into this widget's settings.`],
	[STATE.UNLICENSED]: ['Live streaming is not included in this AppControl licence', ''],
	[STATE.STARTING]: ['AppControl is starting', ''],
	[STATE.OFFLINE]: ['AppControl is not reachable',
		'Check that the service is running and that iCUE lets this widget reach localhost.'],
};
const ALWAYS_COVERS = new Set([STATE.NO_TOKEN, STATE.BAD_ADDRESS, STATE.UNAUTHORIZED, STATE.UNLICENSED]);

// Event types each set asks the service for.
const EVENT_SETS = {
	alerts: {
		label: 'Alerts',
		types: ['NewBinarySeen', 'BinaryHashChanged', 'BlockProcess', 'DriverServiceAdded',
			'DriverServiceRemoved', 'WebcamAccessed', 'MicAccessed', 'LocationAccessed',
			'ThreatDetected', 'McpAccessed', 'CriticalTemperature', 'TemperatureRecovered',
			'FirstNetworkAccess', 'StartupItem', 'HostsFile', 'BrowserExtension'],
	},
	launches: { label: 'App launches', types: ['CreateProcess', 'BlockProcess'] },
	all: { label: 'All activity', types: [] },
};

// What the Activity view lists.
const ACTIVITY = ['CreateProcess', 'TerminateProcess', 'BlockProcess'];

// List geometry in layout units (--u).
const LIST = { rowU: 8, colU: 76, gapU: 4 };
const EVENT_LIST = { rowU: 8, colU: 100, gapU: 5 };
// One column, as a log reads.
const LOG_LIST = { rowU: 6.2, colU: 100000, gapU: 0 };
// Matches .row-icon.
const ICON_U = 5;
const MIN_APPS = 12;

function unitPx() {
	return $('w-ruler').getBoundingClientRect().width / 100 || 6;
}

function el(tag, className, text) {
	const e = document.createElement(tag);
	if (className) e.className = className;
	if (text !== undefined) e.textContent = text;
	return e;
}

function setText(node, text) {
	if (node.textContent !== text) node.textContent = text;
}

// A legend whenever more than one series is drawn.
function renderLegend(target, series, point, metric) {
	if (series.length < 2) { target.replaceChildren(); return; }
	target.replaceChildren(...series.map(s => {
		const item = el('span', 'legend-item');
		const swatch = el('span', 'swatch');
		swatch.style.background = s.flat
			? (graphColors()[s.flat] ?? seriesColor(s.slot))
			: seriesColor(s.slot);
		const v = point?.v?.[s.key];
		item.append(swatch, el('span', '', s.label),
			el('span', 'legend-val', typeof v === 'number' ? metric.format(v) : '—'));
		return item;
	}));
}

function createAppRow() {
	const row = el('div', 'row');
	const refs = {
		icon: el('span', 'row-icon'),
		name: el('span', 'row-name'),
		count: el('span', 'row-count'),
		pub: el('span', 'row-pub'),
		pill: el('span', 'pill'),
	};
	const main = el('span', 'row-main');
	main.append(refs.name, refs.count);
	const text = el('span', 'row-text');
	text.append(main, refs.pub);
	const value = el('span', 'row-val');
	value.append(refs.pill);
	row.append(refs.icon, text, value);
	row.refs = refs;
	return row;
}

// Time, event icon, app icon, name and publisher, then the description. The publisher
// gives way first.
function createEventRow(e) {
	const row = el('div', 'row event');
	const refs = {
		time: el('span', 'event-time'),
		app: el('span', 'row-icon'),
		name: el('span', 'row-name'),
		pub: el('span', 'row-pub'),
		desc: el('span', 'event-desc'),
	};
	const text = el('span', 'row-text');
	text.append(refs.name, refs.pub);
	row.append(refs.time, eventIcon(e.event_type), refs.app, text, refs.desc);
	row.refs = refs;
	return row;
}

function createActivityRow(e) {
	const row = el('div', 'row log');
	const refs = {
		time: el('span', 'log-time'),
		app: el('span', 'row-icon'),
		name: el('span', 'row-name'),
		pub: el('span', 'row-pub'),
	};
	const text = el('span', 'row-text');
	text.append(refs.name, refs.pub);
	row.append(refs.time, activityIcon(e.event_type), refs.app, text);
	row.refs = refs;
	return row;
}

// One app can be in several rows, so each gets a copy of its icon.
function showAppIcon(slot, binaryId, unit) {
	slot.hidden = binaryId == null;
	if (binaryId == null || slot.firstChild) return;
	const icon = iconCopy(binaryId, ICON_U * unit);
	if (icon) slot.append(icon);
}

// The unit gets its own element so it can be set smaller.
function setReadout(el, text) {
	if (el.dataset.text === text) return;
	el.dataset.text = text;
	const m = /^(-?[\d.,]+)\s*(\D.*)$/.exec(text);
	if (!m) {
		el.textContent = text;
		return;
	}
	const unit = document.createElement('span');
	unit.className = 'value-unit';
	unit.textContent = m[2];
	el.replaceChildren(m[1], unit);
}

export function mount(s) {
	configure(s);

	const root = $('w-root');
	const view = s.view;
	root.dataset.view = view;

	let dead = false;
	let hasData = false;
	let state = STATE.CONNECTING;
	let onStateChange = () => {};
	const cleanup = [];

	function present() {
		root.dataset.state = state;
		$('w-status-text').textContent = STATUS_TEXT[state] ?? '';
		const covers = OVERLAY[state] && (ALWAYS_COVERS.has(state) || !hasData);
		root.dataset.covered = covers ? '1' : '0';
		$('w-overlay-msg').textContent = covers ? OVERLAY[state][0] : '';
		$('w-overlay-hint').textContent = covers ? OVERLAY[state][1] : '';
	}

	function setState(next) {
		if (dead) return;
		state = next;
		present();
		onStateChange(next);
	}

	function gotData() {
		if (!hasData) { hasData = true; present(); }
	}

	function destroy() {
		dead = true;
		for (const fn of cleanup.splice(0)) fn();
		for (const id of ['w-apps', 'w-events', 'w-legend']) $(id).replaceChildren();
		for (const id of ['w-apps', 'w-events']) delete $(id).dataset.empty;
		for (const id of ['w-title', 'w-subtitle', 'w-value']) $(id).textContent = '';
		delete $('w-value').dataset.text;
	}

	if (s.port === null || !s.token) {
		setState(s.port === null ? STATE.BAD_ADDRESS : STATE.NO_TOKEN);
		return { destroy };
	}
	setState(STATE.CONNECTING);

	if (view === 'events') mountEvents();
	else if (view === 'activity') mountActivity();
	else mountMonitor();
	return { destroy };

	function mountMonitor() {
		const hasChart = view !== 'apps';
		const hasApps = view !== 'graph';
		const metric = resolveMetric(s.metric);
		// The list ranks by the chart's metric; temperature has none per app and falls back to CPU.
		const sortKey = resolveSort(s.sort === 'auto' ? s.metric : s.sort);
		const sort = APP_SORTS[sortKey];
		const appsEl = $('w-apps');

		$('w-title').textContent = hasChart ? metric.label : 'Apps';

		const opts = {
			net: s.split ? 'split' : 'combined',
			windowMs: s.windowMs,
			gpu: s.gpu,
		};
		if (metric.thermal) {
			opts.thermal = (sample) => {
				const t = metric.thermal(sample, opts);
				return t ? { level: t.level, text: degrees(fromCelsius(t.celsius)) } : null;
			};
		}

		const chart = hasChart ? createChart($('w-chart'), metric, opts) : null;
		if (chart) cleanup.push(() => chart.destroy());
		onStateChange = (st) => chart?.setDim(st !== STATE.LIVE);

		let last = null;
		let stream = null;
		let asked = 0;
		let hardware = null;

		forgetMissingIcons();

		const involvesGpu = (hasChart && s.metric === 'gpu') || (hasApps && sortKey === 'gpu');
		const adapter = () => gpuShown(last, opts);
		const appValue = sortKey === 'gpu'
			? (b) => gpuLoadOf(b, adapter()) ?? 0
			: sort.field;

		function gpuTitle() {
			const id = adapter();
			const known = hardware?.gpus ?? [];
			const several = known.length > 1 || s.gpu != null;
			return {
				title: several && id != null ? `GPU ${id}` : 'GPU',
				name: known.find(g => g.gpu_index === id)?.name ?? '',
				missing: last != null && (id == null || gpuLoadOf(last, id) === undefined),
			};
		}

		const list = createRowList(appsEl, {
			create: createAppRow,
			enterFrom: 1,
			update(row, b, g) {
				const r = row.refs;
				// An icon element belongs to one app: moved, never copied.
				const icon = iconFor(b.binary_id, ICON_U * g.unit);
				if (icon ? icon.parentNode !== r.icon : r.icon.firstChild) {
					r.icon.replaceChildren(...(icon ? [icon] : []));
				}
				setText(r.name, displayName(b.binary_id, b.name));
				setText(r.count, b.processes > 1 ? `×${b.processes}` : '');
				setText(r.pub, publisherFor(b.binary_id));

				// Without attribution, per-app network is unknown, not zero.
				const unknown = sortKey === 'network' && last?.net_app_available === false;
				const value = appValue(b);
				setText(r.pill, unknown ? '—' : sort.format(value));
				r.pill.dataset.level = unknown ? 'none' : sort.level(value);
			},
		});
		cleanup.push(() => list.clear());

		function geometry() {
			const g = measure(appsEl, unitPx(), LIST);
			appsEl.dataset.unit = sort.unit;
			return g;
		}

		function paint() {
			if (dead) return;
			const parts = [];
			const gpu = involvesGpu ? gpuTitle() : null;
			if (chart) {
				const point = chart.latest();
				const drawn = chart.series();
				const primary = drawn[0] ? point?.v?.[drawn[0].key] : undefined;
				setReadout($('w-value'), typeof primary === 'number' ? metric.format(primary) : '—');
				renderLegend($('w-legend'), drawn, point, metric);
				if (s.metric === 'gpu') {
					$('w-title').textContent = gpu.title;
					parts.push(gpu.name);
					if (gpu.missing) parts.push(gpu.name ? 'no data' : 'not found on this PC');
				}
				if (metric.subtitle && last) parts.push(metric.subtitle(last));
				if (hasApps && sort.label !== metric.label) parts.push(`apps by ${sort.label}`);
			} else {
				setReadout($('w-value'), !last ? ''
					: sortKey === 'gpu' ? percent(gpuLoadOf(last, adapter()) ?? 0)
					: (SYSTEM_TOTALS[sortKey]?.(last) ?? ''));
				parts.push(`by ${sortKey === 'gpu' ? gpu.title : sort.label}`);
			}
			$('w-subtitle').textContent = parts.filter(Boolean).join(' · ');

			if (hasApps) {
				const g = geometry();
				const room = Math.min(MAX_APPS, g.count);
				if (last) {
					// Re-ranked for the adapter shown. A negative id is what the service cannot tie to an app.
					const apps = (last.binaries ?? []).filter(b => b.binary_id >= 0);
					const ranked = sortKey === 'gpu'
						? apps.sort((a, b) => appValue(b) - appValue(a))
						: apps;
					const shown = ranked.slice(0, room);
					list.render(shown, b => b.binary_id, g);
					if (shown.length) delete appsEl.dataset.empty;
					else appsEl.dataset.empty = 'No activity';
				}
				// The list can hold more rows than were asked for.
				if (room > asked) open(room);
			}
		}

		async function backfill() {
			if (!chart) return;
			const history = await backfillSystem(s.windowMs + 10_000);
			if (dead) return;
			chart.seed(history);
			if (history.length) gotData();
		}

		function open(room) {
			stream?.close();
			asked = hasApps ? Math.min(MAX_APPS, Math.max(room, MIN_APPS)) : 0;
			// One extra: the entry that is not an app takes a place.
			const topN = asked ? Math.min(MAX_APPS, asked + 1) : 0;
			stream = openStream('/api/v1/monitoring/stream', { top_n: topN, sort_by: sortKey }, {
				onState: setState,
				onReopen: () => backfill().catch(() => {}),
				events: {
					sample: (sample) => {
						last = sample;
						chart?.push(sample);
						gotData();
						paint();
					},
					// Corrections revise per-app network for a timestamp already drawn.
					correction: (c) => {
						if (last && c.timestamp === last.timestamp && c.binaries) {
							last = { ...last, binaries: c.binaries };
						}
						chart?.patch(c);
						paint();
					},
				},
			});
		}
		cleanup.push(() => stream?.close());

		cleanup.push(onNamesResolved(paint));
		addEventListener('resize', paint);
		cleanup.push(() => removeEventListener('resize', paint));

		if (involvesGpu) {
			fetchHardware().then((h) => { hardware = h; paint(); }).catch(() => {});
		}

		(async () => {
			// Loaded first so rows do not flash raw exe names.
			if (hasApps) await loadBinaryMeta();
			if (dead) return;
			try { await backfill(); }
			catch (err) { setState(stateForError(err)); }
			if (dead) return;
			paint();
			if (!stream) open(hasApps ? geometry().count : 0);
		})();
	}

	// History and the stream as one list, oldest first; rows are merged, never replaced.
	function eventFeed(filters, onChange) {
		const rows = [];
		const known = new Set();
		let nextKey = 1;
		// Events carry no id of their own.
		const signature = (row) => `${row.timestamp}|${row.event_type}|${row.binary_id}|${row.parent_binary_id}`;

		function merge(batch) {
			let added = false;
			for (const row of batch) {
				const sig = signature(row);
				if (known.has(sig)) continue;
				row.key = nextKey++;
				known.add(sig);
				rows.push(row);
				added = true;
			}
			if (!added) return;
			rows.sort((a, b) => a.timestamp - b.timestamp || a.key - b.key);
			for (const old of rows.splice(0, Math.max(0, rows.length - EVENT_LIMIT))) known.delete(signature(old));
		}

		async function backfill() {
			const batch = await fetchHistory(EVENT_LIMIT, filters);
			if (dead) return;
			merge(batch);
			gotData();
			onChange();
		}

		// Opened before history is read, so no event falls between the two.
		const stream = openStream('/api/v1/events/stream', filters, {
			onState: setState,
			onReopen: () => backfill().catch(() => {}),
			events: {
				history: (row) => { gotData(); merge([row]); onChange(); },
				// Sent when a burst exceeded the service's per-tick cap.
				dropped: (d) => {
					merge([{
						timestamp: Date.now(),
						event_type: 'Gap',
						binary: { name: `${d.max_dropped} earlier event(s) not shown` },
					}]);
					onChange();
				},
			},
		});
		cleanup.push(() => stream.close());
		backfill().catch(() => {});
		return rows;
	}

	function mountEvents() {
		const set = EVENT_SETS[s.events] ?? EVENT_SETS.alerts;
		const filters = set.types.length ? { event_type: set.types.join(',') } : {};
		const listEl = $('w-events');

		$('w-title').textContent = 'Events';
		$('w-subtitle').textContent = set.label;

		const list = createRowList(listEl, {
			create: createEventRow,
			// Newest first.
			enterFrom: -1,
			update(row, e, g) {
				const r = row.refs;
				const subject = eventSubject(e);
				setText(r.time, eventTime(e.timestamp));
				showAppIcon(r.app, subject.binaryId, g.unit);
				setText(r.name, subject.name);
				setText(r.pub, subject.publisher);
				setText(r.desc, eventDescription(e));
			},
		});
		cleanup.push(() => list.clear());

		function paint() {
			if (dead) return;
			const g = measure(listEl, unitPx(), EVENT_LIST);
			list.render(events.slice(-g.count).reverse(), e => e.key, g);
			if (events.length) delete listEl.dataset.empty;
			else listEl.dataset.empty = 'Nothing yet';
		}

		const events = eventFeed(filters, paint);

		cleanup.push(onNamesResolved(paint));
		addEventListener('resize', paint);
		cleanup.push(() => removeEventListener('resize', paint));

		// An icon arrives after the row that wants it.
		const tick = setInterval(paint, 5000);
		cleanup.push(() => clearInterval(tick));

		paint();
		loadBinaryMeta().then(paint);
	}

	// A running log of process starts and exits, newest at the bottom.
	function mountActivity() {
		const filters = { event_type: ACTIVITY.join(',') };
		const listEl = $('w-events');
		let timer = 0;

		$('w-title').textContent = 'Activity';
		$('w-subtitle').textContent = 'Process starts and exits';

		const list = createRowList(listEl, {
			create: createActivityRow,
			enterFrom: 1,
			leaveTo: -1,
			update(row, e, g) {
				const r = row.refs;
				const subject = eventSubject(e);
				setText(r.time, clockTime(e.timestamp));
				showAppIcon(r.app, subject.binaryId, g.unit);
				setText(r.name, subject.name);
				setText(r.pub, subject.publisher);
			},
		});
		cleanup.push(() => list.clear());

		function paint() {
			timer = 0;
			if (dead) return;
			const g = measure(listEl, unitPx(), LOG_LIST);
			list.render(events.slice(-g.count), e => e.key, g);
			if (events.length) delete listEl.dataset.empty;
			else listEl.dataset.empty = 'Waiting for activity';
		}

		// A burst of launches repaints at most four times a second.
		const schedule = () => { if (!timer) timer = setTimeout(paint, 250); };
		cleanup.push(() => clearTimeout(timer));
		// An icon arrives after the row that wants it.
		const tick = setInterval(schedule, 5000);
		cleanup.push(() => clearInterval(tick));

		const events = eventFeed(filters, schedule);

		cleanup.push(onNamesResolved(schedule));
		addEventListener('resize', schedule);
		cleanup.push(() => removeEventListener('resize', schedule));

		paint();
		loadBinaryMeta().then(schedule);
	}
}
