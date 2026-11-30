// Rows keep their element between updates and are placed by transform, so reordering slides.

// Matches the .row transition in widget.css.
const LEAVE_MS = 450;

// Rows and columns that fit, in layout units, sized to fill the list exactly.
export function measure(el, unit, { rowU, colU, gapU }) {
	const r = el.getBoundingClientRect();
	const colGap = gapU * unit;
	const rows = Math.max(1, Math.floor(r.height / (rowU * unit)));
	const cols = Math.max(1, Math.floor((r.width + colGap) / (colU * unit + colGap)));
	return {
		rows, cols, colGap,
		count: rows * cols,
		rowH: r.height / rows,
		colW: (r.width - colGap * (cols - 1)) / cols,
		height: r.height,
		unit,
	};
}

// enterFrom: 1 slides a new row up from below, -1 down from above. leaveTo: 1 drops a
// row downwards, -1 upwards.
export function createRowList(el, { create, update, enterFrom = 1, leaveTo = 1 }) {
	const live = new Map();   // key -> { node, col, x, y }
	let populated = false;

	function place(e, x, y) {
		e.x = x;
		e.y = y;
		e.node.style.transform = `translate(${x}px, ${y}px)`;
	}

	// Placed without animating.
	function jump(e, x, y) {
		e.node.style.transition = 'none';
		e.node.style.opacity = '0';
		place(e, x, y);
		void e.node.offsetWidth;
		e.node.style.transition = '';
	}

	function render(items, keyOf, g) {
		const seen = new Set();
		items.forEach((item, i) => {
			const key = keyOf(item);
			seen.add(key);
			const col = Math.floor(i / g.rows);
			const x = col * (g.colW + g.colGap);
			const y = (i % g.rows) * g.rowH;

			let e = live.get(key);
			if (!e) {
				e = { node: create(item), col, x: 0, y: 0 };
				live.set(key, e);
				el.append(e.node);
				if (populated) jump(e, x, y + enterFrom * g.rowH);
			} else if (e.col !== col) {
				// A row changing column enters from the end it wrapped around.
				jump(e, x, col > e.col ? -g.rowH : g.height);
			}
			e.col = col;
			e.node.style.width = `${g.colW}px`;
			e.node.style.height = `${g.rowH}px`;
			place(e, x, y);
			e.node.style.opacity = '1';
			update(e.node, item, g);
		});

		for (const [key, e] of live) {
			if (seen.has(key)) continue;
			live.delete(key);
			e.node.classList.add('leaving');
			place(e, e.x, e.y + leaveTo * g.rowH);
			e.node.style.opacity = '0';
			setTimeout(() => e.node.remove(), LEAVE_MS);
		}
		if (items.length) populated = true;
	}

	function clear() {
		for (const e of live.values()) e.node.remove();
		live.clear();
		populated = false;
	}

	return { render, clear };
}
