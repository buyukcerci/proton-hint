import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { menu, Menu, MenuItem, pluginConfig, settings, showContextMenu } from './millennium';

// Starts with nothing kept in memory, like Steam after a restart: hence a file of its own.
const page = new Window();
Object.assign(globalThis, {
	window: page, document: page.document, IS_REACT_ACT_ENVIRONMENT: false,
	backend: { get_game: async () => ({ listed: 'proton_experimental', stable: 'proton_11' }) },
});
Object.assign(page, { SteamClient: { Apps: { RegisterForAppDetails: (_: number, callback: (details: unknown) => void) => {
	callback({ strCompatToolName: 'proton_8', strCompatToolDisplayName: 'Proton 8.0-5', nCompatToolPriority: 250 });
	return { unregister() {} };
} } } });
mock.module('millennium', () => ({
	findClassModule: () => undefined, findModuleExport: () => undefined, Menu, MenuItem, showContextMenu, pluginConfig,
}));
const { createRoot } = await import('react-dom/client');
const { Entry } = await import('../frontend/entry');

const wait = () => new Promise(resolve => setTimeout(resolve, 150));
let close = () => {};
async function openPage(appId: number) {
	close();
	const host = page.document.createElement('div') as unknown as HTMLElement;
	const root = createRoot(host);
	root.render(<Entry appId={appId} classes={{ PlayBarDetailLabel: 'pbd' }} />);
	close = () => root.unmount();
	await wait();
	return host.querySelector<HTMLElement>('.proton-hint')!;
}
const warns = (entry: Element) => entry.querySelector('.pbd svg') !== null;
const warn = spyOn(console, 'warn').mockImplementation(() => {});
afterEach(() => { close(); warn.mockClear(); });

test('shows the warning when the settings can’t be read, and asks again on the next page', async () => {
	settings.file = { no_warning_for: [10, 440] };
	settings.broken = true;
	const entry = await openPage(10);
	expect(warns(entry)).toBe(true);
	expect(warn).toHaveBeenCalledTimes(1);

	// Nothing is written over a list that couldn't be read, and the page doesn't claim otherwise.
	entry.click();
	menu.choose('Don’t warn for this game');
	await wait();
	expect(warns(entry)).toBe(true);
	expect(pluginConfig.set).not.toHaveBeenCalled();
	settings.broken = false;
	expect(warns(await openPage(10))).toBe(false);
	expect(settings.file.no_warning_for).toEqual([10, 440]);
});

test('reads the settings once for all pages', async () => {
	pluginConfig.get.mockClear();
	expect(warns(await openPage(20))).toBe(true);
	expect(warns(await openPage(440))).toBe(false);
	expect(pluginConfig.get).not.toHaveBeenCalled();
});

test('settings that aren’t a list of games switch nothing off', async () => {
	settings.file = { no_warning_for: { 20: true } };
	const entry = await openPage(20);
	entry.click();
	menu.choose('Don’t warn for this game');
	await wait();
	expect(settings.file.no_warning_for).toEqual([20]);
	expect(warns(entry)).toBe(false);
});
