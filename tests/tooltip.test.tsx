import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { Menu, MenuItem, pluginConfig, showContextMenu } from './millennium';
import { BareTooltip, BoxedTooltip, somethingElse } from './steam-tooltip';

const page = new Window();
Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: false });
mock.module('millennium', () => ({
	findClassModule: () => undefined,
	Menu, MenuItem, showContextMenu, pluginConfig,
	findModuleExport: (wanted: (e: unknown) => boolean) => [null, {}, somethingElse, BoxedTooltip, BareTooltip].find(wanted),
}));
// Needs its own copy of frontend/steam.ts, which keeps the tooltip it found: hence --isolate in package.json.
const { createRoot } = await import('react-dom/client');
const { Entry } = await import('../frontend/entry');
const { PopupCard } = await import('../frontend/card');
const { recommend } = await import('../shared/recommend');

/** The popup of a game, once its answer is there. */
async function popupFor(game: unknown) {
	Object.assign(globalThis, { backend: { get_game: async () => game } });
	const host = page.document.createElement('div') as unknown as HTMLElement;
	const root = createRoot(host);
	root.render(<Entry appId={10} classes={{ GameStat: 'gs' }} />);
	await new Promise(resolve => setTimeout(resolve, 150));
	const html = host.querySelector('template')!.innerHTML;
	const label = host.querySelector('.proton-hint')!.getAttribute('aria-label')!;
	root.unmount();
	host.innerHTML = html;
	return { popup: host, label };
}

// In Steam the box around the tooltip is what sits in the row, so the box has to give way, not the entry in it.
test('Steam’s tooltip box takes the width that is left', () => {
	page.document.body.innerHTML = renderToStaticMarkup(<Entry appId={10} classes={{ GameStat: 'gs' }} />);
	const box = page.document.body.firstElementChild as unknown as HTMLElement;
	expect(box.className).toBe('tool-tip-source');
	expect([box.style.flexGrow, box.style.flexShrink, box.style.flexBasis]).toEqual(['1', '1', '58px']);
	expect(box.style.maxWidth).toBe('max-content');
	const entry = box.querySelector<HTMLElement>('.proton-hint')!;
	expect(entry.style.flexBasis).toBe('');
	expect(entry.getAttribute('title')).toBeNull();
	expect(box.querySelector('template')!.innerHTML).toContain('Looking up this game');
});

test('the card stands on its own, and a screen reader gets the same facts as text', async () => {
	const { popup, label } = await popupFor({
		listed: 'proton-stable', community: ['d', '', 365, [39, 36, 5, 3, 10, 10, 0, 0, 5, 3, 14], [0, 23, 1, 33, 2, 66]], through: '2026-11-02', gpu: 'amd', timing: '1.0 ms',
	});
	const card = popup.querySelector('.proton-hint-card')!;
	expect(popup.querySelector('.grey-box')).toBeNull();
	for (const part of ['Proton Stable', 'Valve’s pick', '88%', '52 of 59 reports', 'ProtonDB, 12 months to Nov 2026', 'Click to open']) expect(card.textContent).toContain(part);
	expect(label).toBe('Recommended Proton: Proton Stable. Valve’s pick for this game. Works in 52 of 59 reports. ProtonDB reports, 12 months to Nov 2026. Click to open ProtonDB');
});

test('the card leads with the warning, names the person’s Proton once and says what a click does', async () => {
	const community = ['d', '', 365, [39, 36, 5, 3, 10, 10, 0, 0, 5, 3, 14], [0, 23, 1, 33, 2, 66]];
	Object.assign(page, { SteamClient: { Apps: { RegisterForAppDetails: (_: number, callback: (details: unknown) => void) => {
		callback({ strCompatToolName: 'proton_8', strCompatToolDisplayName: 'Proton 8.0-5', nCompatToolPriority: 250 });
		return { unregister() {} };
	} } } });
	const { popup, label } = await popupFor({ listed: 'proton-stable', stable: 'proton_11', community, through: '2026-11-02', gpu: 'amd' });
	const text = popup.querySelector('.proton-hint-card')!.textContent!;
	expect(text).toContain('You picked Proton 8.0, older than today’s Proton Stable (11)');
	expect(text).not.toContain('Steam uses');
	expect(text).toContain('ProtonDB, 12 months to Nov 2026Click for options');
	expect(label).toStartWith('Warning. Recommended Proton: Proton Stable · you use Proton 8.0. You picked Proton 8.0, older');
	expect(label).toEndWith('Click for options');
	Object.assign(page, { SteamClient: undefined });
});

test('every verdict has a shape of its own, not only a colour', () => {
	const marks = (['good', 'mixed', 'bad', 'unknown'] as const).map(tone => {
		page.document.body.innerHTML = renderToStaticMarkup(<PopupCard card={{ ...recommend({}).card, tone }} action="Click to open" test={[]} />);
		return Array.from(page.document.body.querySelector('svg')!.querySelectorAll('path')).map(path => path.getAttribute('d')).join();
	});
	expect(new Set(marks).size).toBe(4);
});

test('test lines come last, and a release has none', () => {
	const { card } = recommend({});
	const text = (test: string[]) => {
		page.document.body.innerHTML = renderToStaticMarkup(<PopupCard card={card} action="Click to open" test={test} />);
		return page.document.body.textContent!;
	};
	expect(text(['Test: one', 'Test: two'])).toEndWith('Test: oneTest: two');
	expect(text([])).toEndWith('Click to open');
});
