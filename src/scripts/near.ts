/** Run `load` once the element is close to the viewport. If it fails, the static artwork stays. */
export function whenNear(element: Element, load: () => Promise<unknown>) {
	const observer = new IntersectionObserver(([entry]) => {
		if (!entry.isIntersecting) return;
		observer.disconnect();
		load().catch((error) => console.warn('3D scene unavailable, keeping the static version.', error));
	}, { rootMargin: '300px' });
	observer.observe(element);
}
