import { definePlugin, Millennium } from 'millennium';
import { watchRow } from './row';

interface SteamPopup {
	m_strName?: string;
	m_popup?: Window;
}

const watched = new Map<Document, () => void>();

function onWindow(popup: SteamPopup): void {
	const doc = popup.m_popup?.document;
	// The desktop client's main window. Big Picture and menus have other names.
	if (!popup.m_strName?.startsWith('SP Desktop_') || !doc?.body || watched.has(doc)) return;
	watched.set(doc, watchRow(doc));
}

export default definePlugin(() => {
	Millennium.AddWindowCreateHook?.(onWindow);

	return {
		title: 'proton-hint',
		icon: <span />,
		content: <div>Shows the recommended Proton on a game&rsquo;s library page.</div>,
		onDismount() {
			for (const stop of watched.values()) stop();
			watched.clear();
		},
	};
});
