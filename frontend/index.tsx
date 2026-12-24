import { definePlugin, Millennium } from 'millennium';
import { Icon } from './entry';
import { watchRow } from './row';

interface SteamPopup {
	m_strName?: string;
	m_popup?: Window;
}

const watched = new Map<Document, () => void>();

function onWindow(popup: SteamPopup): void {
	const view = popup.m_popup;
	const doc = view?.document;
	// The desktop client's main window. Big Picture and menus have other names.
	if (!popup.m_strName?.startsWith('SP Desktop_') || !doc?.body || watched.has(doc)) return;
	const stop = watchRow(doc);
	watched.set(doc, stop);
	// Steam closes this window when Big Picture opens and makes a new one afterwards.
	view?.addEventListener('unload', () => {
		stop();
		watched.delete(doc);
	}, { once: true });
}

export default definePlugin(() => {
	Millennium.AddWindowCreateHook?.(onWindow);

	return {
		title: 'proton-hint',
		icon: <Icon />,
		content: (
			<div>
				<div>Shows the recommended Proton on a game&rsquo;s library page, and warns when you picked an older or clearly worse one.</div>
				<div>Report data from ProtonDB, under the ODbL 1.0 licence. Once a week it is renewed from proton-hint&rsquo;s page on GitHub.</div>
			</div>
		),
		// Millennium 3.8.0 never calls this. It reloads Steam's interface when a plugin is switched off.
		onDismount() {
			for (const stop of watched.values()) stop();
			watched.clear();
		},
	};
});
