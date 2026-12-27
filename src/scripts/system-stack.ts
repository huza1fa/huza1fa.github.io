/**
 * The homepage "systems practice" figure as a live Three.js model.
 *
 * Three slabs, bottom to top: infrastructure (a field of machines), platforms
 * (routes and packets) and applied AI (a cube that opens around a core).
 *
 * Picking a slab opens it up in place. On it stand landmarks, one per project or article,
 * each with an HTML link that follows it around. The slabs themselves react to being poked.
 */
import {
	Color, CylinderGeometry, Group, InstancedMesh, LineBasicMaterial, Mesh, MeshLambertMaterial,
	Object3D, Raycaster, SphereGeometry, Vector2, Vector3, BoxGeometry, QuadraticBezierCurve3, TubeGeometry,
} from 'three';
import { VIEW_ANGLE, clamp, createStage, mix } from './stage';

export const LAYERS = ['infrastructure', 'platforms', 'ai'] as const;
export type Layer = (typeof LAYERS)[number];

interface Options {
	canvas: HTMLCanvasElement;
	paused: boolean;
	reducedMotion: boolean;
	/** Links to place on the model, by landmark id. */
	links: Map<string, HTMLAnchorElement>;
	/** A slab was clicked. */
	onPick: (layer: Layer) => void;
	onContextLost: () => void;
}

// Tuning knobs: the quickest way to change how the model feels.
const SLAB = 4; // slab width
const THICKNESS = 0.32;
const GAP = 1.5; // resting distance between slabs
const BLEED = 20; // the canvas is this much wider than the figure on each side, in pixels
const VIEW_WIDTH = 6.1;
const VIEW_HEIGHT = 7.2;
const PITCH = 0.56; // resting camera tilt, radians
const POST = SLAB / 2 - 0.2; // corner post offset
// Once a slab is open
const OPEN_GAP = 4.1; // distance between slabs
const OPEN_ZOOM = 1.06;
const OPEN_TURN = [0.3, 0.15, 0.2]; // how far the model turns to present each slab

const NAMES: Record<Layer, string> = { infrastructure: 'Infrastructure', platforms: 'Platforms', ai: 'Applied AI' };

/** Routes across the platform slab as [x, z] corners, each ending at the hub. */
const ROUTES: [number, number][][] = [
	[[-POST, -POST], [-POST, -0.7], [-0.2, -0.7], [-0.2, 0]],
	[[POST, -POST], [0.8, -POST], [0.8, -0.2], [0, -0.2]],
	[[POST, POST], [POST, 0.75], [0.2, 0.75], [0.2, 0]],
	[[-POST, POST], [-0.8, POST], [-0.8, 0.2], [0, 0.2]],
];
const MODULES: [number, number, number, number, number][] = [
	// x, z, width, depth, height
	[0, 0, 0.85, 0.85, 0.34], [-1.25, -0.7, 0.42, 0.42, 0.22], [0.8, -1.2, 0.42, 0.42, 0.3],
];

export async function createSystemStack({ canvas, paused, reducedMotion, links, onPick, onContextLost }: Options) {
	const colors = { block: new Color(), accent: new Color(), muted: new Color() };
	const stage = await createStage({
		canvas,
		update: (delta) => tick(delta),
		layout: (width, height) => { size.width = width; size.height = height; },
		paint(palette) {
			colors.accent.copy(palette.accent);
			colors.muted.copy(palette.muted);
			colors.block.copy(palette.card).lerp(palette.muted, palette.dark ? 0.16 : 0);
		},
		onContextLost,
	});
	const { scene, camera, materials, box, outlinedBox, wake } = stage;
	const size = { width: 1, height: 1 };
	const model = new Group();
	scene.add(model);
	const slabFaces = [materials.surface, materials.card, materials.tint];
	const slabLines = LAYERS.map(() => new LineBasicMaterial());
	const blockFace = new MeshLambertMaterial({ color: 0xffffff });

	/* Slabs, with their names printed on all four sides */
	const groups = LAYERS.map((_, index) => {
		const group = new Group();
		group.add(outlinedBox(SLAB, THICKNESS, SLAB, slabFaces[index], slabLines[index]));
		const text = stage.label(NAMES[LAYERS[index]], SLAB, THICKNESS, 0.195);
		for (let side = 0; side < 4; side++) {
			const angle = (side * Math.PI) / 2;
			const label = new Mesh(text.geometry, text.material);
			label.position.set(Math.sin(angle) * (SLAB / 2 + 0.006), 0, Math.cos(angle) * (SLAB / 2 + 0.006));
			label.rotation.y = angle;
			group.add(label);
		}
		model.add(group);
		return group;
	});
	const top = THICKNESS / 2;

	/* Infrastructure: a field of machines */
	const cells: { x: number; z: number; height: number; phase: number }[] = [];
	const COUNT = 9;
	for (let ix = 0; ix < COUNT; ix++) {
		for (let iz = 0; iz < COUNT; iz++) {
			const corner = (ix === 0 || ix === COUNT - 1) && (iz === 0 || iz === COUNT - 1);
			const noise = Math.abs(Math.sin(ix * 12.9898 + iz * 78.233) * 43758.5453) % 1;
			if (corner || noise < 0.12) continue;
			const step = (SLAB - 0.6) / (COUNT - 1);
			const x = -SLAB / 2 + 0.3 + ix * step, z = -SLAB / 2 + 0.3 + iz * step;
			if (Math.hypot(x - 0.45, z - 0.45) < 0.7) continue; // room for the Taildoc landmark
			cells.push({ x, z, height: 0.14 + noise * 0.4, phase: noise * 6.28 });
		}
	}
	const blocks = new InstancedMesh(box, blockFace, cells.length);
	blocks.castShadow = blocks.receiveShadow = true;
	blocks.frustumCulled = false;
	groups[0].add(blocks);

	/* Platforms: modules joined by routes */
	for (const route of ROUTES) {
		for (let i = 1; i < route.length; i++) {
			const [ax, az] = route[i - 1];
			const [bx, bz] = route[i];
			const track = new Mesh(box, materials.route);
			track.scale.set(Math.abs(bx - ax) + 0.045, 0.02, Math.abs(bz - az) + 0.045);
			track.position.set((ax + bx) / 2, top + 0.01, (az + bz) / 2);
			groups[1].add(track);
		}
	}
	for (const [x, z, width, depth, height] of MODULES) {
		const module = outlinedBox(width, height, depth);
		module.position.set(x, top + height / 2, z);
		groups[1].add(module);
	}
	const packetShape = new BoxGeometry(0.11, 0.11, 0.11);
	const packets = ROUTES.flatMap((route, r) => [0, 0.5].map((offset) => {
		const mesh = new Mesh(packetShape, materials.accent);
		groups[1].add(mesh);
		return { mesh, route, offset: offset + r * 0.17 };
	}));

	/* Applied AI: eight blocks around a core */
	const cube = new Group();
	const shards: { mesh: Mesh; x: number; y: number; z: number }[] = [];
	for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) {
		const mesh = outlinedBox(0.48, 0.48, 0.48, materials.card, materials.accentLine);
		cube.add(mesh);
		shards.push({ mesh, x, y, z });
	}
	const core = new Mesh(new SphereGeometry(0.24, 32, 20), materials.accent);
	cube.add(core);

	/* Corner posts, and the signals that travel along them */
	const postShape = new CylinderGeometry(0.012, 0.012, 1, 6);
	const signalShape = new SphereGeometry(0.06, 16, 12);
	const posts = [0, 1].flatMap((level) => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz], corner) => {
		const post = new Mesh(postShape, materials.route);
		const signal = new Mesh(signalShape, materials.accent);
		post.position.set(sx * POST, 0, sz * POST);
		signal.position.copy(post.position);
		model.add(post, signal);
		return { level, corner, post, signal };
	}));

	/* Landmarks: the things on each slab that lead somewhere */
	interface Landmark { id: string; layer: number; group: Group; base: number; line: LineBasicMaterial; anchor: Vector3; hover: number }
	const landmarks: Landmark[] = [];
	const landmark = (id: string, layer: number, x: number, y: number, z: number, height: number) => {
		const group = new Group();
		group.position.set(x, y, z);
		groups[layer].add(group);
		const line = new LineBasicMaterial();
		landmarks.push({ id, layer, group, base: y, line, anchor: new Vector3(0, height, 0), hover: 0 });
		return { group, add: (w: number, h: number, d: number, px: number, py: number, pz: number, face = materials.card) => {
			const mesh = outlinedBox(w, h, d, face, line);
			mesh.position.set(px, py, pz);
			group.add(mesh);
			return mesh;
		} };
	};
	// Taildoc: one machine, and the paths it can explain.
	const taildoc = landmark('taildoc', 0, 0.45, top, 0.45, 1.15);
	taildoc.add(0.5, 0.95, 0.5, 0, 0.475, 0, materials.tint);
	for (const [x, z] of [[-1.7, 0.8], [0.9, -1.75], [-1.3, -1.3]]) {
		const from = new Vector3(0, 0.95, 0), to = new Vector3(x, 0.4, z);
		const middle = from.clone().lerp(to, 0.5).setY(1.5);
		taildoc.group.add(new Mesh(new TubeGeometry(new QuadraticBezierCurve3(from, middle, to), 32, 0.018, 6), materials.accent));
	}
	// Slack to Jira: two towers with a deck between them.
	const bridge = landmark('jira-slack-integration', 1, 1.15, top, 0.75, 0.8);
	bridge.add(0.26, 0.6, 0.4, -0.45, 0.3, 0);
	bridge.add(0.26, 0.6, 0.4, 0.45, 0.3, 0);
	bridge.add(0.64, 0.08, 0.3, 0, 0.4, 0, materials.tint);
	// AuditLift: a stack of evidence.
	const auditlift = landmark('auditlift', 1, -0.8, top, 1.15, 0.85);
	for (let sheet = 0; sheet < 5; sheet++) auditlift.add(0.72, 0.08, 0.56, 0, 0.04 + sheet * 0.14, 0, sheet === 4 ? materials.tint : materials.card);
	// Wardstone: the cube. Its base sits at the cube's centre.
	const wardstone = landmark('wardstone', 2, 0, top + 1.02, 0, 1.05);
	wardstone.group.add(cube);
	// Incantations: spell cards, standing in a fan.
	const incantations = landmark('incantations', 2, -1.15, top, 1.2, 0.85);
	[-0.5, 0, 0.5].forEach((angle, i) => {
		const card = incantations.add(0.42, 0.62, 0.05, Math.sin(angle) * 0.42, 0.31, (1 - Math.cos(angle)) * -0.5 + i * 0.1, i === 1 ? materials.tint : materials.card);
		card.rotation.y = 0.5 + angle * 0.6;
	});

	/* State. Everything in `now` eases toward a target each frame. */
	let selected: number | null = null;
	let hovered: number | null = null;
	let hoveredLandmark: string | null = null;
	let play = 0; // runs even while paused, so poking the model always gets a reaction
	let packetTime = 2;
	let rush = 0; // packets speed up for a moment when the platform is poked
	let finger: { x: number; z: number } | null = null; // pointer position over the machines
	let ripples: { x: number; z: number; start: number }[] = [];
	let time = 2;
	const target = { yaw: 0, pitch: PITCH };
	const now = { yaw: reducedMotion ? 0 : 0.5, pitch: PITCH, spread: reducedMotion ? 1 : 0.35, focus: [0, 0, 0], y: [0, 0, 0] };
	const dummy = new Object3D();
	const tint = new Color();
	const point = new Vector3();

	/** Advances the model and reports whether it needs another frame. */
	function tick(delta: number) {
		play += delta;
		if (!paused) time += delta;
		rush = Math.max(0, rush - delta / 1.6);
		packetTime += delta * ((paused ? 0 : 1) + rush * 7);
		ripples = ripples.filter(({ start }) => play - start < 2.2);
		let moving = rush > 0 || ripples.length > 0;
		const settle = (from: number, to: number, speed: number) => {
			const next = reducedMotion ? to : from + (to - from) * (1 - Math.exp(-speed * delta));
			if (Math.abs(next - to) < 0.0005) return to;
			moving = true;
			return next;
		};

		now.yaw = settle(now.yaw, target.yaw, 5);
		now.pitch = settle(now.pitch, target.pitch, 5);
		now.spread = settle(now.spread, 1, 4);
		// Every slab's focus eases at the same rate, so moving between two is one smooth blend.
		LAYERS.forEach((_, i) => { now.focus[i] = settle(now.focus[i], Number(selected === i), 5.5); });
		const blend = (values: number[]) => values.reduce((sum, value, i) => sum + value * now.focus[i], 0);
		const away = blend([1, 1, 1]);
		const gap = mix(GAP, OPEN_GAP, away) * now.spread;
		now.y = [-gap, 0, gap];
		LAYERS.forEach((_, i) => {
			groups[i].position.y = now.y[i];
			slabLines[i].color.copy(colors.muted).lerp(colors.accent, i === 2 || (hovered === i && selected !== i) ? 1 : now.focus[i]);
		});
		model.position.y = -(0.3 * (1 - away) + blend([now.y[0] + 0.8, 0.3, now.y[2] + 0.75]));
		model.rotation.y = -now.yaw + blend(OPEN_TURN) + Math.sin(time * 0.22) * mix(0.1, 0.03, away);
		stage.look(VIEW_ANGLE, now.pitch);
		const zoom = mix(1, OPEN_ZOOM, away);
		stage.fit(VIEW_WIDTH / zoom, VIEW_HEIGHT / zoom, { x: BLEED, y: 0, width: size.width - BLEED * 2, height: size.height }, size.width, size.height);

		for (const item of landmarks) {
			item.hover = settle(item.hover, Number(hoveredLandmark === item.id && selected === item.layer), 10);
			item.group.position.y = item.base + item.hover * 0.14;
			// Orange edges mean it can be clicked, which is only true once its slab is open.
			item.line.color.copy(colors.muted).lerp(colors.accent, now.focus[item.layer]);
		}

		// Load ripples out from the middle of the machine field.
		const [infra, platform, ai] = now.focus;
		cells.forEach((cell, i) => {
			const distance = Math.hypot(cell.x, cell.z);
			let wave = Math.max(0, Math.sin(distance * 2.1 - time * 1.5)) ** 6 * (1 - infra * 0.6);
			// Poking the field sends out a ring, and machines rise under the pointer.
			for (const { x, z, start } of ripples) {
				const age = play - start;
				wave += Math.exp(-(((Math.hypot(cell.x - x, cell.z - z) - age * 2.4) / 0.32) ** 2)) * (1 - age / 2.2) * 1.3;
			}
			if (finger) wave += Math.exp(-((Math.hypot(cell.x - finger.x, cell.z - finger.z) / 0.5) ** 2)) * 0.8;
			wave = Math.min(wave, 1.4);
			const height = cell.height + Math.sin(time * 0.9 + cell.phase) * 0.03 + wave * (0.14 + infra * 0.35);
			dummy.position.set(cell.x, top + height / 2, cell.z);
			dummy.scale.set(0.27, height, 0.27);
			dummy.updateMatrix();
			blocks.setMatrixAt(i, dummy.matrix);
			blocks.setColorAt(i, tint.copy(colors.block).lerp(colors.accent, clamp(wave * (0.7 + infra * 0.25))));
		});
		blocks.instanceMatrix.needsUpdate = true;
		if (blocks.instanceColor) blocks.instanceColor.needsUpdate = true;

		for (const { mesh, route, offset } of packets) {
			const [x, z] = alongRoute(route, (packetTime * 0.16 + offset) % 1);
			mesh.position.set(x, top + 0.075, z);
			mesh.scale.setScalar(1 + platform * 0.6);
		}

		const open = 0.32 + (Math.sin(time * 0.8) + 1) * 0.02 + ai * 0.1 + landmarks[3].hover * 0.12;
		for (const { mesh, x, y, z } of shards) mesh.position.set(x * open, y * open, z * open);
		cube.rotation.y = time * 0.2;
		core.scale.setScalar(1 + ai * 0.35 + Math.sin(time * 2) * 0.05);

		for (const { level, corner, post, signal } of posts) {
			const from = now.y[level] + top;
			const to = now.y[level + 1] - top;
			post.scale.y = Math.max(0.001, to - from);
			post.position.y = (from + to) / 2;
			// Opposite corners carry traffic in opposite directions.
			const progress = (time * 0.3 + corner * 0.31 + level * 0.5) % 1;
			signal.position.y = from + (to - from) * (corner % 2 ? 1 - progress : progress);
		}
		placeLinks();
		return moving || !paused;
	}

	/** Keep each link above its landmark. */
	function placeLinks() {
		scene.updateMatrixWorld();
		camera.updateMatrixWorld();
		const placed: { layer: number; x: number; y: number; half: number }[] = [];
		// Front to back, so a link that would cover another one moves up behind it.
		const order = landmarks.map((item) => ({ ...item, depth: point.copy(item.anchor).applyMatrix4(item.group.matrixWorld).project(camera).y })).sort((a, b) => a.depth - b.depth);
		for (const { id, layer, group, anchor } of order) {
			const link = links.get(id);
			if (!link || now.focus[layer] < 0.02) continue;
			point.copy(anchor).applyMatrix4(group.matrixWorld).project(camera);
			const half = link.offsetWidth / 2;
			const x = clamp(((point.x + 1) / 2) * size.width, BLEED + half, size.width - BLEED - half);
			let y = ((1 - point.y) / 2) * size.height;
			for (const other of placed) {
				if (other.layer === layer && Math.abs(other.x - x) < other.half + half + 4) y = Math.min(y, other.y - link.offsetHeight - 6);
			}
			y = Math.max(y, link.offsetHeight);
			placed.push({ layer, x, y, half });
			link.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
		}
	}

	/* Pointer: drag turns the model, a click opens a slab, visits a landmark or pokes the open slab. */
	const raycaster = new Raycaster();
	const pointer = new Vector2();
	let drag: { id: number; x: number; y: number; distance: number } | null = null;
	const pick = (event: PointerEvent) => {
		const bounds = canvas.getBoundingClientRect();
		pointer.set(((event.clientX - bounds.left) / bounds.width) * 2 - 1, 1 - ((event.clientY - bounds.top) / bounds.height) * 2);
		raycaster.setFromCamera(pointer, camera);
		const hit = raycaster.intersectObjects(groups, true)[0];
		if (!hit) return null;
		let node: Object3D | null = hit.object;
		let mark: Landmark | undefined;
		while (node && !groups.includes(node as Group)) {
			mark ??= landmarks.find(({ group }) => group === node);
			node = node.parent;
		}
		const layer = groups.indexOf(node as Group);
		const { x, z } = groups[layer].worldToLocal(hit.point.clone());
		return { layer, mark: selected === layer ? mark : undefined, x, z };
	};
	const hover = (id: string | null) => {
		hoveredLandmark = id;
		for (const [key, link] of links) link.classList.toggle('is-hovered', key === id);
		wake();
	};
	for (const [id, link] of links) {
		link.addEventListener('pointerenter', () => hover(id));
		link.addEventListener('pointerleave', () => hover(null));
		link.addEventListener('focus', () => hover(id));
		link.addEventListener('blur', () => hover(null));
	}
	canvas.addEventListener('pointerdown', (event) => {
		if (!event.isPrimary || event.button !== 0) return;
		drag = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
		canvas.setPointerCapture(event.pointerId);
	});
	canvas.addEventListener('pointermove', (event) => {
		if (drag?.id === event.pointerId) {
			const dx = event.clientX - drag.x;
			const dy = event.clientY - drag.y;
			drag = { ...drag, x: event.clientX, y: event.clientY, distance: drag.distance + Math.hypot(dx, dy) };
			target.yaw -= dx * 0.009;
			target.pitch = Math.min(0.8, Math.max(0.25, target.pitch + dy * 0.004));
			canvas.style.cursor = 'grabbing';
		} else if (event.pointerType === 'mouse') {
			const hit = pick(event);
			hovered = hit?.layer ?? null;
			finger = hit?.layer === 0 && selected === 0 && !hit.mark ? hit : null;
			hover(hit?.mark?.id ?? null);
			canvas.style.cursor = hit ? 'pointer' : 'grab';
		}
		wake();
	});
	canvas.addEventListener('pointerup', (event) => {
		if (drag?.id !== event.pointerId) return;
		if (drag.distance < 6) {
			const hit = pick(event);
			if (hit?.mark) links.get(hit.mark.id)?.click();
			else if (hit && hit.layer !== selected) onPick(LAYERS[hit.layer]);
			else if (hit?.layer === 0) ripples.push({ x: hit.x, z: hit.z, start: play });
			else if (hit?.layer === 1) rush = 1;
			wake();
		}
		drag = null;
		canvas.style.cursor = 'grab';
	});
	canvas.addEventListener('pointercancel', () => { drag = null; });
	canvas.addEventListener('pointerleave', () => { hovered = null; finger = null; hover(null); });

	stage.start();

	return {
		/** Open a slab, or pass null to close the stack. */
		select(layer: Layer | null) {
			selected = layer === null ? null : LAYERS.indexOf(layer);
			finger = null;
			// Face the landmarks again, by the shortest way round.
			target.yaw = Math.round(target.yaw / (Math.PI * 2)) * Math.PI * 2;
			target.pitch = PITCH;
			wake();
		},
		setPaused(next: boolean) { paused = next; wake(); },
	};
}

/** Position at `progress` (0 to 1) along a route, at constant speed. */
function alongRoute(route: [number, number][], progress: number): [number, number] {
	const lengths = route.slice(1).map(([x, z], i) => Math.abs(x - route[i][0]) + Math.abs(z - route[i][1]));
	let distance = progress * lengths.reduce((sum, length) => sum + length, 0);
	for (let i = 0; i < lengths.length; i++) {
		if (distance <= lengths[i]) {
			const t = distance / lengths[i];
			return [route[i][0] + (route[i + 1][0] - route[i][0]) * t, route[i][1] + (route[i + 1][1] - route[i][1]) * t];
		}
		distance -= lengths[i];
	}
	return route[route.length - 1];
}
