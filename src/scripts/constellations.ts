/**
 * Constellations in 3D, for the About page. From Earth each one has its familiar shape. Turning the
 * view swings the viewpoint out into space, and the stars separate by their real distances.
 *
 * The perspective is worked out here by hand and drawn in screen pixels, so the framing can follow
 * the stars from a view a few degrees wide to one thousands of light years across.
 */
import { BufferAttribute, BufferGeometry, LineBasicMaterial, LineSegments, Mesh, Points, MeshBasicMaterial, PointsMaterial, SphereGeometry } from 'three';
import type { Constellation, Position } from './constellation-data';
import { clamp, createStage, mix, smooth, span } from './stage';

type Vector = [number, number, number];
const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const scale = (a: Vector, k: number): Vector => [a[0] * k, a[1] * k, a[2] * k];
const unit = (a: Vector) => scale(a, 1 / Math.hypot(...a));
const direction = ([ra, dec]: Position): Vector => {
	const a = (ra * Math.PI) / 12, d = (dec * Math.PI) / 180;
	return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
};
export const QUARTER = Math.PI / 2;

interface Options {
	canvas: HTMLCanvasElement;
	labels: HTMLElement; // filled with one label per star
	reducedMotion: boolean;
	onTurn: (turn: number) => void; // the person dragged the view
	onContextLost: () => void;
}

export async function createConstellations({ canvas, labels, reducedMotion, onTurn, onContextLost }: Options) {
	const starFace = new PointsMaterial({ size: 2, sizeAttenuation: false, transparent: true });
	const inkFace = new MeshBasicMaterial();
	const sightLine = new LineBasicMaterial({ transparent: true });
	const leaderLine = new LineBasicMaterial({ transparent: true });
	const size = { width: 1, height: 1 };
	const stage = await createStage({
		canvas,
		update,
		layout(width, height) {
			size.width = width;
			size.height = height;
			stage.look(0, 0);
			stage.fit(width, height, { x: 0, y: 0, width, height }, width, height); // one unit is one pixel
		},
		paint(palette) {
			inkFace.color.copy(palette.ink);
			starFace.color.copy(palette.muted);
			starFace.opacity = palette.dark ? 0.75 : 0.5;
			sightLine.color.copy(palette.faint);
			leaderLine.color.copy(palette.accent);
		},
		onContextLost,
	});
	const { scene, materials } = stage;

	const segments = (material: LineBasicMaterial) => {
		const lines = new LineSegments(new BufferGeometry(), material);
		lines.frustumCulled = false;
		scene.add(lines);
		return lines;
	};
	const shape = segments(materials.ink);
	const sights = segments(sightLine);
	const leaders = segments(leaderLine);
	const field = new Points(new BufferGeometry(), starFace);
	field.frustumCulled = false;
	const sphere = new SphereGeometry(1, 24, 16);
	const earth = new Mesh(sphere, materials.green);
	scene.add(field, earth);
	const reserve = (target: { geometry: BufferGeometry }, count: number) => {
		target.geometry.dispose();
		target.geometry = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(count * 3), 3));
	};
	const earthLabel = document.createElement('span');
	earthLabel.textContent = 'Earth';
	earthLabel.className = 'star-label is-earth';

	let current: Constellation;
	let stars: { at: Vector; mesh: Mesh; label: HTMLElement; radius: number; width: number; nameWidth: number; rank: number }[] = [];
	let background: Vector[] = [];
	let middle = 1; // distance to the point the view turns around
	const now = { turn: 0 };
	const target = { turn: 0 };
	let hint = -1; // seconds into the opening nudge, or -1

	function show(constellation: Constellation) {
		current = constellation;
		for (const { mesh } of stars) scene.remove(mesh);
		// Local axes: x to the west (right, as seen from Earth), y north, z away from Earth.
		const forward = unit(constellation.stars.map(({ at }) => direction(at)).reduce((sum, d) => [sum[0] + d[0], sum[1] + d[1], sum[2] + d[2]], [0, 0, 0] as Vector));
		const north = unit([-forward[2] * forward[0], -forward[2] * forward[1], 1 - forward[2] * forward[2]]);
		const west: Vector = [forward[1] * north[2] - forward[2] * north[1], forward[2] * north[0] - forward[0] * north[2], forward[0] * north[1] - forward[1] * north[0]];
		const place = (at: Position): Vector => {
			const d = scale(direction(at), at[2]);
			return [dot(d, west), dot(d, north), dot(d, forward)];
		};
		labels.replaceChildren(earthLabel);
		stars = constellation.stars.map(({ name, at, magnitude, orange }) => {
			const mesh = new Mesh(sphere, orange ? materials.accent : inkFace);
			scene.add(mesh);
			const label = document.createElement('span');
			label.className = 'star-label';
			const distance = document.createElement('small');
			distance.textContent = `${at[2].toLocaleString('en-CA')} light years`;
			const title = document.createElement('b');
			title.textContent = name;
			label.append(title, distance);
			labels.append(label);
			return { at: place(at), mesh, label, radius: 9 - magnitude * 1.7, width: label.offsetWidth, nameWidth: title.offsetWidth, rank: 0 };
		});
		[...stars].sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at)).forEach((star, rank) => { star.rank = rank; });
		background = constellation.field.map(place);
		middle = constellation.stars.reduce((sum, { at }) => sum + at[2], 0) / stars.length;
		reserve(shape, constellation.lines.length * 2);
		reserve(sights, stars.length * 2);
		reserve(leaders, stars.length * 2);
		reserve(field, background.length);
		stage.wake();
	}

	function update(delta: number) {
		if (hint >= 0) {
			hint += delta;
			target.turn = (span(hint, 0.5, 1.9) - span(hint, 2.3, 3.6)) * 0.5;
			if (hint > 3.7) { hint = -1; target.turn = 0; }
		}
		now.turn = reducedMotion ? target.turn : now.turn + (target.turn - now.turn) * (1 - Math.exp(-7 * delta));
		if (Math.abs(now.turn - target.turn) < 0.0004) now.turn = target.turn;

		const turn = now.turn;
		const away = smooth(turn / QUARTER);
		const reach = middle * mix(1, 1.6, away);
		const sin = Math.sin(turn), cos = Math.cos(turn);
		const eye: Vector = [reach * sin, 0, middle - reach * cos];
		const project = ([x, y, z]: Vector) => {
			const dx = x - eye[0], dz = z - eye[2];
			const depth = Math.max(dx * -sin + dz * cos, middle * 0.02);
			return [(dx * cos + dz * sin) / depth, (y - eye[1]) / depth];
		};

		// Frame the stars, and bring Earth into the picture as the view swings round.
		const flat = stars.map(({ at }) => project(at));
		const home = project([0, 0, 0]);
		const include = span(turn, 0.35, 1.25);
		let left = Math.min(...flat.map(([x]) => x)), right = Math.max(...flat.map(([x]) => x));
		const bottom = Math.min(...flat.map(([, y]) => y)), up = Math.max(...flat.map(([, y]) => y));
		if (include) { left = mix(left, Math.min(left, home[0]), include); right = mix(right, Math.max(right, home[0]), include); }
		const small = size.width < 600;
		// Once turned, the labels leave their stars and line up in rows, nearest star first.
		const lineUp = span(turn, 0.2, 0.75);
		const zoom = Math.min((size.width - mix(small ? 130 : 240, small ? 50 : 200, lineUp)) / (right - left), (size.height - mix(90, 270, lineUp)) / Math.max(up - bottom, 1e-6));
		const toScreen = ([x, y]: number[]) => [(x - (left + right) / 2) * zoom, (y - (bottom + up) / 2) * zoom];

		const points = flat.map(toScreen);
		const origin = toScreen(home);
		const write = (object: { geometry: BufferGeometry }, list: number[][], z: number) => {
			const position = object.geometry.getAttribute('position') as BufferAttribute;
			list.forEach(([x, y], i) => position.setXYZ(i, x, y, z));
			position.needsUpdate = true;
		};
		write(shape, current.lines.flatMap(([a, b]) => [points[a], points[b]]), -12);
		write(sights, points.flatMap((point) => [origin, point]), -14);
		write(field, background.map((at) => toScreen(project(at))), -16);
		sightLine.opacity = span(turn, 0.12, 0.7) * 0.75;
		sights.visible = sightLine.opacity > 0;

		const halfWidth = size.width / 2, halfHeight = size.height / 2;
		const rowCount = small ? 4 : 2; // half above the stars, half below
		const highest = Math.max(...points.map(([, y]) => y)), lowest = Math.min(...points.map(([, y]) => y));
		const rows = Array.from({ length: rowCount }, (_, row) => {
			const members = stars.map((star, i) => ({ star, i })).filter(({ star }) => star.rank % rowCount === row).sort((a, b) => a.star.rank - b.star.rank);
			const xs = members.map(({ star, i }) => points[i][0] + halfWidth - star.width / 2);
			// Space the row out left to right, then pull it back inside the right edge.
			members.forEach(({ star }, n) => { xs[n] = Math.max(xs[n], n ? xs[n - 1] + members[n - 1].star.width + 16 : 0); if (n === 0) xs[n] = clamp(xs[n], 0, size.width - star.width); });
			for (let n = members.length - 1; n >= 0; n--) xs[n] = Math.min(xs[n], n === members.length - 1 ? size.width - members[n].star.width : xs[n + 1] - members[n].star.width - 16);
			const level = Math.floor(row / 2);
			const y = row % 2 ? halfHeight - lowest + 46 + level * 48 : halfHeight - highest - 84 - level * 48;
			return members.map(({ i }, n) => ({ i, x: xs[n], y, above: row % 2 === 0 }));
		}).flat();
		const leaderEnds: number[][] = [];
		for (const { i, x, y, above } of rows) {
			const { mesh, label, radius: full, width, nameWidth } = stars[i];
			const [sx, sy] = points[i];
			const radius = small ? full * 0.75 : full;
			mesh.position.set(sx, sy, 0);
			mesh.scale.setScalar(radius);
			// Beside its star, on the outer side, while the view is from Earth.
			const px = sx + halfWidth, py = halfHeight - sy;
			const beside = clamp(sx < 0 ? px - radius - 7 - nameWidth : px + radius + 7, 0, size.width - nameWidth);
			label.style.transform = `translate(${mix(beside, x, lineUp).toFixed(1)}px, ${mix(py - 9, y, lineUp).toFixed(1)}px)`;
			leaderEnds.push([sx, sy], [x + width / 2 - halfWidth, halfHeight - (above ? y + 38 : y - 4)]);
		}
		write(leaders, leaderEnds, -13);
		leaderLine.opacity = span(turn, 0.6, 0.85) * 0.55;
		leaders.visible = leaderLine.opacity > 0;

		earth.visible = turn > 0.2;
		earth.position.set(origin[0], origin[1], 0);
		earth.scale.setScalar(6);
		earthLabel.style.opacity = String(include);
		earthLabel.style.transform = `translate(${(origin[0] + halfWidth).toFixed(1)}px, ${(halfHeight - origin[1] + 10).toFixed(1)}px) translateX(-50%)`;
		// Distances only mean something once the view has left Earth.
		labels.style.setProperty('--away', lineUp.toFixed(2));
		return hint >= 0 || now.turn !== target.turn;
	}

	let drag: { id: number; x: number } | null = null;
	canvas.addEventListener('pointerdown', (event) => {
		if (!event.isPrimary || event.button !== 0) return;
		drag = { id: event.pointerId, x: event.clientX };
		canvas.setPointerCapture(event.pointerId);
	});
	canvas.addEventListener('pointermove', (event) => {
		if (drag?.id !== event.pointerId) return;
		hint = -1;
		target.turn = clamp(target.turn + ((event.clientX - drag.x) / size.width) * 2.4, 0, QUARTER);
		drag.x = event.clientX;
		onTurn(target.turn);
		stage.wake();
	});
	const drop = () => { drag = null; };
	canvas.addEventListener('pointerup', drop);
	canvas.addEventListener('pointercancel', drop);

	return {
		show,
		start: stage.start,
		/** 0 is the view from Earth, a quarter turn is the view from the side. */
		setTurn(turn: number) { hint = -1; target.turn = turn; stage.wake(); },
		/** Rock the view once, to show that it turns. */
		nudge() { if (!reducedMotion && !target.turn) { hint = 0; stage.wake(); } },
	};
}
