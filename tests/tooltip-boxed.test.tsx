import { expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { MenuItem, pluginConfig, showContextMenu } from './millennium';
import { BoxedTooltip, somethingElse } from './steam-tooltip';

const page = new Window();
Object.assign(globalThis, { window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: false });
mock.module('millennium', () => ({
	findClassModule: () => undefined,
	// As after a Steam update that moved the menu out of Millennium's reach.
	Menu: undefined, MenuItem, showContextMenu, pluginConfig,
	findModuleExport: (wanted: (e: unknown) => boolean) => [null, {}, somethingElse, BoxedTooltip].find(wanted),
}));
const { createRoot } = await import('react-dom/client');
const { Entry } = await import('../frontend/entry');

test('without Steam’s boxless tooltip its grey box gets plain lines, not a card in a frame', () => {
	page.document.body.innerHTML = renderToStaticMarkup(<Entry appId={10} classes={{ GameStat: 'gs' }} />);
	const box = page.document.body.querySelector('template')!;
	expect(box.innerHTML).toContain('<div class="grey-box"><div>Looking up this game</div><div>Click to open ProtonDB</div></div>');
	expect(box.innerHTML).not.toContain('proton-hint-card');
});

test('a warning without Steam’s menu still opens ProtonDB', async () => {
	Object.assign(globalThis, { backend: { get_game: async () => ({ listed: 'proton_experimental', stable: 'proton_11' }) } });
	Object.assign(page, { SteamClient: { Apps: { RegisterForAppDetails: (_: number, callback: (details: unknown) => void) => {
		callback({ strCompatToolName: 'proton_8', strCompatToolDisplayName: 'Proton 8.0-5', nCompatToolPriority: 250 });
		return { unregister() {} };
	} } } });
	const opened = spyOn(page, 'open').mockImplementation(() => null as never);
	const host = page.document.createElement('div') as unknown as HTMLElement;
	const root = createRoot(host);
	root.render(<Entry appId={10} classes={{ GameStat: 'gs' }} />);
	await new Promise(resolve => setTimeout(resolve, 150));
	const entry = host.querySelector<HTMLElement>('.proton-hint')!;
	expect(entry.textContent).toContain('you use Proton 8.0');
	expect(entry.getAttribute('role')).toBe('link');
	expect(host.querySelector('template')!.innerHTML).toContain('<div>Click to open ProtonDB</div>');
	entry.click();
	expect(opened).toHaveBeenCalledTimes(1);
	expect(showContextMenu).not.toHaveBeenCalled();
	root.unmount();
});
