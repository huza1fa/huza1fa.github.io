/**
 * Shared base for every Three.js scene on the site: renderer, isometric camera, lights,
 * materials that follow the theme, and a loop that only runs while there is something to draw.
 */
import {
	AmbientLight, BoxGeometry, CanvasTexture, Color, DirectionalLight, EdgesGeometry, LineBasicMaterial,
	LineSegments, Mesh, MeshBasicMaterial, MeshLambertMaterial, OrthographicCamera, PCFShadowMap,
	PlaneGeometry, Scene, SRGBColorSpace, WebGLRenderer, type Material,
} from 'three';

export const VIEW_ANGLE = Math.PI / 4;
export const clamp = (value: number, min = 0, max = 1) => Math.min(max, Math.max(min, value));
export const mix = (from: number, to: number, t: number) => from + (to - from) * t;
export const smooth = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };
/** Progress of `value` through the window from `start` to `end`, eased, 0 to 1. */
export const span = (value: number, start: number, end: number) => smooth((value - start) / (end - start));

export interface Palette { paper: Color; surface: Color; card: Color; ink: Color; muted: Color; faint: Color; rule: Color; accent: Color; green: Color; dark: boolean }

interface StageOptions {
	canvas: HTMLCanvasElement;
	/** Advance the scene. Return true to be called again next frame. */
	update: (delta: number) => boolean;
	/** Recolour anything that does not use the shared materials. */
	paint?: (palette: Palette) => void;
	/** Set the camera frustum. */
	layout: (width: number, height: number) => void;
	onVisible?: (visible: boolean) => void;
	onContextLost?: () => void;
}

export async function createStage({ canvas, update, paint, layout, onVisible, onContextLost }: StageOptions) {
	const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
	renderer.shadowMap.enabled = true;
	renderer.shadowMap.type = PCFShadowMap;
	// Labels are drawn to textures, so the font has to be ready first.
	await document.fonts.load('400 64px "Space Grotesk"').catch(() => undefined);

	const scene = new Scene();
	const camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
	const sun = new DirectionalLight(0xffffff, 1.5);
	sun.position.set(-3, 9, 5);
	sun.castShadow = true;
	sun.shadow.mapSize.set(1024, 1024);
	sun.shadow.intensity = 0.3;
	sun.shadow.normalBias = 0.03;
	Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 1, far: 26 });
	scene.add(new AmbientLight(0xffffff, 1.95), sun);

	const solid = () => new MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
	const materials = {
		card: solid(), surface: solid(), tint: solid(),
		ink: new LineBasicMaterial(), accentLine: new LineBasicMaterial(),
		route: new MeshBasicMaterial(), accent: new MeshBasicMaterial(), green: new MeshBasicMaterial(),
	};
	const box = new BoxGeometry(1, 1, 1);
	const boxEdges = new EdgesGeometry(box);

	/** A solid box with drawn edges: the house style. */
	function outlinedBox(width: number, height: number, depth: number, face: Material = materials.card, line: LineBasicMaterial = materials.ink) {
		const mesh = new Mesh(box, face);
		mesh.scale.set(width, height, depth);
		mesh.castShadow = mesh.receiveShadow = true;
		mesh.add(new LineSegments(boxEdges, line));
		return mesh;
	}

	const labels: { text: string; surface: HTMLCanvasElement; texture: CanvasTexture; size: number; inset: number }[] = [];
	/** Left-aligned text for the side of a slab. `size` is the text height in world units. */
	function label(text: string, width: number, height: number, size: number, inset = 0.13) {
		const surface = document.createElement('canvas');
		surface.width = 1024;
		surface.height = Math.round((1024 * height) / width);
		const texture = new CanvasTexture(surface);
		texture.colorSpace = SRGBColorSpace;
		texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
		labels.push({ text, surface, texture, size: (size * 1024) / width, inset: (inset * 1024) / width });
		return { geometry: new PlaneGeometry(width, height), material: new MeshBasicMaterial({ map: texture, transparent: true }) };
	}

	let palette: Palette;
	function repaint() {
		const css = getComputedStyle(document.documentElement);
		const read = (name: string) => new Color(css.getPropertyValue(`--${name}`).trim());
		palette = {
			paper: read('paper'), surface: read('surface'), card: read('card'), ink: read('ink'), muted: read('muted'),
			faint: read('faint'), rule: read('rule'), accent: read('accent'), green: read('green'),
			dark: document.documentElement.dataset.theme === 'dark',
		};
		materials.card.color.copy(palette.card);
		materials.surface.color.copy(palette.surface);
		// Mixing happens in linear light, where dark surfaces pick up tint much faster.
		materials.tint.color.copy(palette.card).lerp(palette.accent, palette.dark ? 0.025 : 0.08);
		materials.ink.color.copy(palette.muted);
		materials.accentLine.color.copy(palette.accent);
		materials.accent.color.copy(palette.accent);
		materials.route.color.copy(palette.faint);
		materials.green.color.copy(palette.green);
		for (const { text, surface, texture, size, inset } of labels) {
			const context = surface.getContext('2d')!;
			context.clearRect(0, 0, surface.width, surface.height);
			context.font = `400 ${size}px "Space Grotesk", sans-serif`;
			context.textBaseline = 'middle';
			context.fillStyle = `#${palette.ink.getHexString()}`;
			context.fillText(text, inset, surface.height / 2 + size * 0.04);
			texture.needsUpdate = true;
		}
		paint?.(palette);
		wake();
	}

	let visible = true;
	let ready = false;
	let frame = 0;
	let last = 0;
	function tick(timestamp: number) {
		frame = 0;
		const delta = last ? Math.min((timestamp - last) / 1000, 0.05) : 0.016;
		last = timestamp;
		const more = update(delta);
		renderer.render(scene, camera);
		if (more) wake();
		else last = 0;
	}
	/** Ask for a frame. Does nothing while the canvas is off screen. */
	function wake() {
		if (ready && !frame && visible && !document.hidden) frame = requestAnimationFrame(tick);
	}
	function resize() {
		const { clientWidth: width, clientHeight: height } = canvas;
		if (!width || !height) return;
		// Cap the pixel count so a full-screen canvas stays cheap on very dense displays.
		renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2, Math.sqrt(5e6 / (width * height))));
		renderer.setSize(width, height, false);
		layout(width, height);
		camera.updateProjectionMatrix();
		wake();
	}

	/** Point the camera at the origin from a given turn and tilt. */
	function look(yaw: number, pitch: number) {
		camera.position.set(Math.sin(yaw) * Math.cos(pitch) * 30, Math.sin(pitch) * 30, Math.cos(yaw) * Math.cos(pitch) * 30);
		camera.lookAt(0, 0, 0);
	}
	/** Show at least `viewWidth` by `viewHeight` world units, centred in a rectangle of the canvas. */
	function fit(viewWidth: number, viewHeight: number, slot: { x: number; y: number; width: number; height: number }, width: number, height: number) {
		const scale = Math.max(viewWidth / slot.width, viewHeight / slot.height);
		const x = slot.x + slot.width / 2;
		const y = slot.y + slot.height / 2;
		camera.left = -x * scale;
		camera.right = (width - x) * scale;
		camera.top = y * scale;
		camera.bottom = -(height - y) * scale;
		camera.updateProjectionMatrix();
	}

	canvas.addEventListener('webglcontextlost', () => { visible = false; cancelAnimationFrame(frame); onContextLost?.(); });
	document.addEventListener('visibilitychange', () => { last = 0; wake(); });

	return {
		renderer, scene, camera, materials, box, outlinedBox, label, look, fit, wake,
		/** Call once the scene is built. */
		start() {
			ready = true;
			repaint();
			resize();
			new ResizeObserver(resize).observe(canvas);
			new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; last = 0; onVisible?.(visible); wake(); }).observe(canvas);
			new MutationObserver(repaint).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		},
	};
}
