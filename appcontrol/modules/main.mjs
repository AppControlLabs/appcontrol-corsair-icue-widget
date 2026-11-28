import { readSettings } from './settings.mjs';
import { applyColors } from './theme.mjs';
import { mount } from './views.mjs';

let current = null;
let mountedFor = '';

function apply() {
	const s = readSettings();
	applyColors(s);
	// A colour change repaints in place; anything else remounts.
	const key = JSON.stringify([s.view, s.metric, s.windowMs, s.gpu, s.split, s.sort, s.events, s.token, s.port]);
	if (key === mountedFor) return;
	mountedFor = key;
	current?.destroy();
	current = mount(s);
}

export function start() {
	addEventListener('icue-data', apply);
	addEventListener('icue-ready', apply);
	apply();

	// iCUE can inject the properties after this script runs.
	let tries = 0;
	const timer = setInterval(() => {
		apply();
		if (++tries >= 20) clearInterval(timer);
	}, 100);
}
