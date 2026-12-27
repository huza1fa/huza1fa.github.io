/**
 * Small looping scenes for the project cards. Each one plays a single five second cycle when it
 * scrolls into view, then rests on its most telling moment. Hovering or focusing the card replays it.
 */
import { BoxGeometry, CylinderGeometry, Group, LineBasicMaterial, Mesh, QuadraticBezierCurve3, SphereGeometry, TubeGeometry, Vector3 } from 'three';
import { clamp, createStage, mix, span } from './stage';

type Stage = Awaited<ReturnType<typeof createStage>>;
interface SceneDefinition {
	view: [width: number, height: number];
	yaw: number;
	rest: number; // where in the cycle the scene comes to rest
	build: (stage: Stage, root: Group) => (phase: number) => string; // returns the caption
}
const CYCLE = 5; // seconds
const FLOOR = 0.09; // top of the base slab

/** A ticket is investigated, stops at the approval gate, and only then acts. */
const wardstone: SceneDefinition = {
	view: [8, 3.6], yaw: 0.42, rest: 0.6,
	build({ outlinedBox, materials, box }, root) {
		root.add(outlinedBox(6.8, 0.18, 2.6, materials.surface));
		const track = new Mesh(box, materials.route);
		track.scale.set(6.2, 0.02, 0.05);
		track.position.set(0, FLOOR + 0.01, 0.35);
		root.add(track);

		const runtime = outlinedBox(1, 1, 1, materials.tint, materials.accentLine);
		runtime.position.set(-0.9, FLOOR + 0.5, 0.35);
		root.add(runtime);
		const signalShape = new SphereGeometry(0.08, 16, 12);
		const sources = [-2.3, -0.9, 0.5].map((x) => {
			const source = outlinedBox(0.42, 0.55, 0.42);
			source.position.set(x, FLOOR + 0.275, -0.85);
			const signal = new Mesh(signalShape, materials.accent);
			root.add(source, signal);
			return { x, signal };
		});

		for (const z of [-0.1, 0.8]) {
			const post = outlinedBox(0.14, 1.05, 0.14);
			post.position.set(1.35, FLOOR + 0.525, z);
			root.add(post);
		}
		const hinge = new Group();
		hinge.position.set(1.35, FLOOR + 0.5, -0.02);
		const bar = new Mesh(box, materials.accent);
		bar.scale.set(0.08, 0.1, 0.76);
		bar.position.z = 0.38;
		hinge.add(bar);
		root.add(hinge);

		const pad = outlinedBox(0.95, 0.08, 0.95);
		pad.position.set(2.65, FLOOR + 0.04, 0.35);
		root.add(pad);
		const work = new Mesh(new BoxGeometry(0.34, 0.34, 0.34), materials.accent);
		work.castShadow = true;
		root.add(work);

		return (phase) => {
			const enter = span(phase, 0, 0.16), leave = span(phase, 0.42, 0.52), act = span(phase, 0.7, 0.86), done = phase > 0.86;
			work.position.set(phase < 0.42 ? mix(-3.1, -0.9, enter) : mix(mix(-0.9, 0.95, leave), 2.65, act), FLOOR + 0.17 + act * 0.08, 0.35);
			work.scale.setScalar(1 - span(phase, 0.96, 1));
			work.material = done ? materials.green : materials.accent;
			sources.forEach(({ x, signal }, index) => {
				const t = span(phase, 0.17 + index * 0.06, 0.29 + index * 0.06);
				signal.visible = t > 0 && t < 1;
				signal.position.set(mix(x, -0.9, t), FLOOR + 0.4 + Math.sin(t * Math.PI) * 0.5, mix(-0.85, 0.35, t));
			});
			hinge.rotation.x = -(span(phase, 0.64, 0.7) - span(phase, 0.88, 0.95)) * 1.4;
			if (phase < 0.16) return 'Work comes in';
			if (phase < 0.42) return 'Gathering evidence';
			if (phase < 0.68) return 'Waiting for approval';
			return done ? 'Done and verified' : 'Approved, now acting';
		};
	},
};

/** One request is traced through a group to its destination. Another finds no grant and stops. */
const taildoc: SceneDefinition = {
	view: [7, 3.6], yaw: 0.35, rest: 0.42,
	build({ outlinedBox, materials }, root) {
		root.add(outlinedBox(6.2, 0.18, 3.2, materials.surface));
		const at = (x: number, z: number, y: number) => new Vector3(x, FLOOR + y, z);
		const devices = [-1.05, 0, 1.05].map((z) => at(-2.4, z, 0.28));
		const groups = [-0.55, 0.65].map((z) => at(0, z, 0.2));
		const servers = [-1.05, 0, 1.05].map((z) => at(2.4, z, 0.7));
		for (const { x, z } of devices) { const mesh = outlinedBox(0.52, 0.28, 0.4); mesh.position.set(x, FLOOR + 0.14, z); root.add(mesh); }
		for (const { x, z } of servers) { const mesh = outlinedBox(0.44, 0.7, 0.44); mesh.position.set(x, FLOOR + 0.35, z); root.add(mesh); }
		const disc = new CylinderGeometry(0.32, 0.32, 0.2, 32);
		for (const { x, z } of groups) { const mesh = new Mesh(disc, materials.route); mesh.position.set(x, FLOOR + 0.1, z); mesh.castShadow = true; root.add(mesh); }

		const arc = (from: Vector3, to: Vector3, radius: number) => {
			const middle = from.clone().lerp(to, 0.5);
			middle.y += 0.75;
			return new TubeGeometry(new QuadraticBezierCurve3(from, middle, to), 40, radius, 6);
		};
		for (const [from, to] of [[devices[0], groups[0]], [devices[1], groups[0]], [devices[2], groups[1]], [groups[0], servers[0]], [groups[0], servers[1]]]) root.add(new Mesh(arc(from, to, 0.012), materials.route));
		const trace = (from: Vector3, to: Vector3) => {
			const mesh = new Mesh(arc(from, to, 0.04), materials.accent);
			root.add(mesh);
			const rings = 40;
			return (t: number) => { mesh.visible = t > 0; mesh.geometry.setDrawRange(0, Math.round(clamp(t) * rings) * 36); };
		};
		const toGroup = trace(devices[0], groups[0]);
		const toServer = trace(groups[0], servers[1]);
		const blocked = trace(devices[2], groups[1]);
		const arrived = new Mesh(new BoxGeometry(0.46, 0.12, 0.46), materials.green);
		arrived.position.set(servers[1].x, FLOOR + 0.77, servers[1].z);
		root.add(arrived);

		return (phase) => {
			const first = phase < 0.56;
			toGroup(first ? span(phase, 0.03, 0.17) : 0);
			toServer(first ? span(phase, 0.17, 0.31) : 0);
			blocked(first ? 0 : span(phase, 0.6, 0.76));
			arrived.visible = first && phase > 0.31;
			if (first) return phase > 0.31 ? 'alice reaches postgres-prod through group:dba' : 'Can alice reach postgres-prod?';
			return phase > 0.76 ? 'No matching grant, so access stops here' : 'Can this laptop reach it too?';
		};
	},
};

/** Evidence files into three frameworks. The outlined slots are the gaps. */
const auditlift: SceneDefinition = {
	view: [7.2, 4], yaw: 0.28, rest: 0.7,
	build(stage, root) {
		const { outlinedBox, materials, box } = stage;
		const sheets: { mesh: Mesh; ghost: Mesh | null; y: number; order: number }[] = [];
		const missing = [[4], [2, 5], [5]];
		['SOC 2', 'ISO 27001', 'PCI-DSS'].forEach((name, column) => {
			const x = (column - 1) * 2.25;
			const base = outlinedBox(1.8, 0.36, 1.5, materials.surface);
			base.position.x = x;
			root.add(base);
			const text = stage.label(name, 1.8, 0.36, 0.23, 0.12);
			const label = new Mesh(text.geometry, text.material);
			label.position.set(x, 0, 0.756);
			root.add(label);
			for (let row = 0; row < 6; row++) {
				const y = 0.18 + 0.12 + row * 0.23;
				const gap = missing[column].includes(row);
				const mesh = outlinedBox(1.35, 0.1, 1.05, materials.card, gap ? materials.accentLine : materials.ink);
				mesh.position.x = x;
				root.add(mesh);
				let ghost: Mesh | null = null;
				if (gap) {
					ghost = new Mesh(box);
					ghost.material = hidden;
					ghost.scale.set(1.35, 0.1, 1.05);
					ghost.position.set(x, y, 0);
					ghost.add(mesh.children[0].clone());
					root.add(ghost);
				}
				sheets.push({ mesh, ghost, y, order: gap ? -1 : (row * 3 + column) / 18 });
			}
		});
		return (phase) => {
			const clear = span(phase, 0, 0.1);
			for (const { mesh, ghost, y, order } of sheets) {
				const start = order < 0 ? 0.8 : 0.12 + order * 0.42;
				const arrive = span(phase, start, start + 0.1);
				// The previous cycle's sheets lift away before the new ones land.
				const settled = phase < 0.1 ? 1 - clear : arrive;
				mesh.visible = settled > 0.01;
				mesh.position.y = y + (1 - settled) * 1.3;
				mesh.scale.set(1.35 * settled, 0.1, 1.05 * settled);
				if (ghost) ghost.visible = settled < 0.99 && phase > 0.1;
			}
			if (phase < 0.6) return 'Filing the evidence';
			return phase < 0.8 ? 'Four gaps still open' : 'Gaps closed';
		};
	},
};
const hidden = new LineBasicMaterial({ visible: false });

const SCENES: Record<string, SceneDefinition> = { wardstone, taildoc, auditlift };

export async function createProjectScene(id: string, canvas: HTMLCanvasElement, card: HTMLElement, caption: HTMLElement) {
	const definition = SCENES[id];
	const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
	const root = new Group();
	let elapsed = 0; // seconds since the resting pose
	let playing = false;
	let engaged = false;
	let seen = false;
	const lean = { x: 0, target: 0 };
	let pose: ((phase: number) => string) | undefined;

	const stage = await createStage({
		canvas,
		layout(width, height) {
			stage.look(definition.yaw, 0.6);
			// Leaves room for the card's own label and caption.
			stage.fit(...definition.view, { x: 0, y: 36, width, height: height - 74 }, width, height);
		},
		update(delta) {
			if (playing) elapsed += delta;
			if (elapsed >= CYCLE) {
				elapsed = engaged ? elapsed - CYCLE : 0;
				playing = engaged;
			}
			lean.x += (lean.target - lean.x) * (1 - Math.exp(-6 * delta));
			root.rotation.y = lean.x;
			const text = pose!((definition.rest + elapsed / CYCLE) % 1);
			if (caption.textContent !== text) caption.textContent = text;
			return playing || Math.abs(lean.target - lean.x) > 0.001;
		},
		onVisible(visible) {
			if (visible && !seen && !reducedMotion) { seen = playing = true; }
		},
		onContextLost: () => card.classList.remove('has-scene'),
	});
	stage.scene.add(root);
	pose = definition.build(stage, root);

	const engage = (on: boolean) => {
		engaged = on;
		if (on && !reducedMotion) playing = true;
		if (!on) lean.target = 0;
		stage.wake();
	};
	card.addEventListener('pointerenter', (event) => { if (event.pointerType === 'mouse') engage(true); });
	card.addEventListener('pointerleave', () => engage(false));
	card.addEventListener('focusin', () => engage(true));
	card.addEventListener('focusout', () => engage(false));
	card.addEventListener('pointermove', (event) => {
		if (event.pointerType !== 'mouse' || reducedMotion) return;
		const { left, width } = card.getBoundingClientRect();
		lean.target = ((event.clientX - left) / width - 0.5) * 0.35;
		stage.wake();
	});
	stage.start();
	card.classList.add('has-scene');
}
