// How an event is shown: its icon, what it is about, and the description beside it.

import { SHAPE, GLYPHS } from './event_icons.mjs';
import { displayName, knownName, publisherFor } from './binaries.mjs';
import { degrees, fromCelsius, eventLabel } from './format.mjs';

// [glyph, tone]; a tone is a .tone-* class in widget.css.
const ICONS = {
	NewBinarySeen: ['plusOne', 'green'],
	BinaryHashChanged: ['update', 'blue'],
	CreateProcess: ['launch', 'launch'],
	TerminateProcess: ['terminate', 'quiet'],
	BlockProcess: ['block', 'red'],
	DriverServiceAdded: ['wrench', 'orange'],
	DriverServiceRemoved: ['wrench', 'gray'],
	WebcamAccessed: ['webcam', 'blue'],
	MicAccessed: ['mic', 'blue'],
	LocationAccessed: ['geotag', 'blue'],
	ThreatDetected: ['suspicious', 'red'],
	McpAccessed: ['ai', 'blue'],
	TimelinePin: ['pin', 'blue'],
	CriticalTemperature: ['thermometerUp', 'orange'],
	TemperatureRecovered: ['thermometerDown', 'blue'],
	FirstNetworkAccess: ['globe', 'green'],
	StartupItem: ['autoStartup', 'orange'],
	HostsFile: ['hostfile', 'orange'],
	BrowserExtension: ['puzzle', 'green'],
};

// The Activity view's own marks: a green play, a grey stop, a red block.
const ACTIVITY_ICONS = {
	CreateProcess: ['play', 'green'],
	TerminateProcess: ['stop', 'gray'],
	BlockProcess: ['block', 'red'],
};

const OWN_GLYPHS = {
	play: { box: '0 0 24 24', size: 24, body: '<path d="M9.2 7.6v8.8a1 1 0 0 0 1.5.87l7.6-4.4a1 1 0 0 0 0-1.74l-7.6-4.4a1 1 0 0 0-1.5.87z" fill="currentColor"/>' },
	stop: { box: '0 0 24 24', size: 24, body: '<rect x="7.75" y="7.75" width="8.5" height="8.5" rx="1.6" fill="currentColor"/>' },
};

const DESCRIPTIONS = {
	TerminateProcess: 'Process Terminated',
	NewBinarySeen: 'New App Launched',
	BinaryHashChanged: 'App Updated',
	BlockProcess: 'Launch Attempt Blocked',
	WebcamAccessed: 'Camera Accessed',
	MicAccessed: 'Mic Accessed',
	LocationAccessed: 'Location Accessed',
	McpAccessed: 'MCP Connection',
	TimelinePin: 'Graph Pin Added',
	CriticalTemperature: 'Critical Temperature',
	TemperatureRecovered: 'Temperature Normalized',
	FirstNetworkAccess: 'First Network Connection',
	HostsFile: 'Hosts File Changed',
};

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAX_EXTENSION_NAMES = 2;

function svg(box, body, className) {
	const node = document.createElementNS(SVG_NS, 'svg');
	node.setAttribute('viewBox', box);
	node.setAttribute('class', className);
	node.innerHTML = body;
	return node;
}

export function activityIcon(type) {
	return eventIcon(type, ACTIVITY_ICONS);
}

export function eventIcon(type, table = ICONS) {
	const [glyph, tone] = table[type] ?? [null, 'gray'];
	const icon = document.createElement('span');
	icon.className = `event-icon tone-${tone}`;
	icon.append(svg('0 0 24 24', `<path d="${SHAPE}" fill="currentColor"/>`, 'event-icon-tile'));
	const g = OWN_GLYPHS[glyph] ?? GLYPHS[glyph];
	if (g) {
		const mark = svg(g.box, g.body, 'event-icon-glyph');
		mark.style.width = mark.style.height = `${g.size / 24 * 100}%`;
		icon.append(mark);
	}
	return icon;
}

function temperatureMessage(e) {
	const d = e.detail ?? {};
	const sensor = d.sensor === 'Gpu' ? `GPU ${d.gpu_index ?? ''}`.trim() : 'CPU';
	const reading = degrees(fromCelsius(d.temperature_c));
	if (e.event_type === 'TemperatureRecovered') {
		const minutes = Math.round((d.duration_s ?? 0) / 60);
		return `${sensor} temperature is back to normal. Peak ${reading}, lasted ${minutes} min.`;
	}
	return `${sensor} temperature has reached ${reading}.`;
}

function extensionNames(d) {
	const items = d.items ?? [];
	const names = items.slice(0, MAX_EXTENSION_NAMES).map(i => i.name || i.id).join(', ');
	const more = (d.added_total ?? 0) + (d.grew_total ?? 0) - Math.min(items.length, MAX_EXTENSION_NAMES);
	return more > 0 && names ? `${names} +${more} more` : names || d.browser || '';
}

// { name, publisher, binaryId }; binaryId only where the event is about an app.
export function eventSubject(e) {
	const d = e.detail ?? {};
	const about = (name, publisher = '') => ({ name, publisher, binaryId: null });
	switch (e.event_type) {
		case 'DriverServiceAdded':
		case 'DriverServiceRemoved':
			return about(d.name ?? '', d.publisher ?? '');
		case 'CriticalTemperature':
		case 'TemperatureRecovered':
			return about(temperatureMessage(e));
		case 'HostsFile':
			return about(d.path || 'Hosts File');
		case 'BrowserExtension':
			return about(extensionNames(d));
		case 'StartupItem':
			// The service names no app when the entry starts a script or a document.
			if (!(e.binary_id > 0)) return about(d.name || d.raw_command || '');
			break;
	}
	const file = e.binary?.name || e.binary?.filename?.split('\\').pop();
	if (e.binary_id > 0) {
		return {
			name: displayName(e.binary_id, file),
			publisher: publisherFor(e.binary_id) || e.binary?.publisher_name || '',
			binaryId: e.binary_id,
		};
	}
	return about(file ?? '');
}

export function eventDescription(e) {
	const d = e.detail ?? {};
	switch (e.event_type) {
		case 'CreateProcess': {
			if (!(e.parent_binary_id > 0)) return 'Launched by User';
			const parent = knownName(e.parent_binary_id);
			return parent ? `Launched by ${parent}` : '';
		}
		case 'ThreatDetected':
			return d.is_pup ? 'PUP Detected' : 'Threat Detected';
		case 'DriverServiceAdded':
			return d.is_driver ? 'Driver Installed' : 'Service Installed';
		case 'DriverServiceRemoved':
			return d.is_driver ? 'Driver Removed' : 'Service Removed';
		case 'StartupItem':
			return d.change === 'CommandChanged' ? 'Startup Command Changed' : 'New Startup Item';
		case 'BrowserExtension': {
			const total = (d.added_total ?? 0) + (d.grew_total ?? 0);
			if (total > 1) return `${total} Browser Extensions Changed`;
			return !d.added_total && d.grew_total ? 'Extension Asks for More Permissions' : 'New Browser Extension';
		}
		case 'Gap':
			return '';
	}
	return DESCRIPTIONS[e.event_type] ?? eventLabel(e.event_type);
}
