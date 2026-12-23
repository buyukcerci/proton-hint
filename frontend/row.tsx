import { Entry } from './entry';
import { hideIfCutOff, place, sectionsIn } from './placement';
import { createRoot, isTool, openGame, rowClasses, type Root } from './steam';

interface Mounted {
	host: HTMLElement;
	root: Root;
	appId: number;
	/** Tells when the row gets wider or narrower. */
	width?: ResizeObserver;
}

const SETTLE_MS = 150;

/**
 * Keeps one entry in the play bar of a window, for the open game only.
 *
 * Steam gives no event for "the play bar was drawn", so this listens for page
 * changes, looks at most once per SETTLE_MS, and off a game page does nothing at all.
 */
export function watchRow(doc: Document): () => void {
	const mounted = new Map<Element, Mounted>();
	let timer: ReturnType<typeof setTimeout> | null = null;

	const unmount = (section: Element) => {
		const entry = mounted.get(section);
		mounted.delete(section);
		entry?.width?.disconnect();
		entry?.root.unmount();
		entry?.host.remove();
	};

	const update = () => {
		timer = null;
		const open = openGame();
		const appId = open !== null && !isTool(open) ? open : null;
		const classes = appId === null && mounted.size === 0 ? null : rowClasses();
		if (!classes) return;

		const sections = appId === null ? [] : sectionsIn(doc, classes);
		for (const [section, entry] of Array.from(mounted)) {
			if (entry.appId !== appId || !sections.includes(section)) unmount(section);
		}
		for (const section of sections) {
			let entry = mounted.get(section);
			if (!entry) {
				const host = doc.createElement('div');
				host.style.display = 'contents';
				const root = createRoot(host);
				if (!root || appId === null) continue;
				root.render(<Entry appId={appId} classes={classes} />);
				const Observer = (doc.defaultView as (Window & typeof globalThis) | null)?.ResizeObserver;
				const width = Observer && new Observer(() => hideIfCutOff(host, section, classes));
				width?.observe(section);
				entry = { host, root, appId, width };
				mounted.set(section, entry);
			}
			place(entry.host, section, classes);
			hideIfCutOff(entry.host, section, classes);
		}
	};

	const observer = new MutationObserver(() => {
		if (timer === null && (openGame() !== null || mounted.size > 0)) {
			timer = setTimeout(update, SETTLE_MS);
		}
	});
	observer.observe(doc.body, { childList: true, subtree: true });
	update();

	return () => {
		observer.disconnect();
		if (timer !== null) clearTimeout(timer);
		for (const section of Array.from(mounted.keys())) unmount(section);
	};
}
