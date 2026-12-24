import { afterEach, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { menu, Menu, MenuItem, pluginConfig, settings, showContextMenu } from './millennium';

const classes = {
	InPage: 'inpage', GameStatIconForced: 'gsif', StatusAndStats: 'sas', GameStatsSection: 'gss', GameStat: 'gs', GameStatIcon: 'gsi', GameStatRight: 'gsr',
	PlayBarLabel: 'pbl', PlayBarDetailLabel: 'pbd', LastPlayed: 'lp', LastPlayedInfo: 'lpi', PlaytimeIcon: 'pti',
	MiniAchievements: 'mini', AchievementProgressRow: 'apr',
};

const page = new Window();
Object.assign(globalThis, { window: page, document: page.document, MutationObserver: page.MutationObserver, IS_REACT_ACT_ENVIRONMENT: false });
let classesFound = false;
let onWindow: (popup: unknown) => void = () => {};
mock.module('millennium', () => ({
	findClassModule: () => (classesFound ? classes : undefined),
	findModuleExport: () => undefined,
	definePlugin: (plugin: () => unknown) => plugin,
	Millennium: { AddWindowCreateHook: (hook: typeof onWindow) => { onWindow = hook; } },
	Menu, MenuItem, showContextMenu, pluginConfig,
}));

const { createRoot } = await import('react-dom/client');
const { watchRow } = await import('../frontend/row');
const { hideIfCutOff } = await import('../frontend/placement');
const plugin = (await import('../frontend/index')).default as unknown as () => { onDismount(): void };

const doc = page.document as unknown as Document;
const steam = page as unknown as Record<string, unknown>;
const settle = () => new Promise(resolve => setTimeout(resolve, 260));
const open = (path: string) => { steam.MainWindowBrowserManager = { m_lastLocation: { pathname: path } }; };
/** Millennium 3.8.0 parses replies that are JSON and passes other text on (ipc_main::lua_evaluate). */
const throughMillennium = (reply: string): unknown => { try { return JSON.parse(reply); } catch { return reply; } };
const get_game = mock(async (appId: number) => throughMillennium(JSON.stringify(appId === 10
	? { valve: { tool: 'proton_experimental', category: 2, tested: 1796083200 }, stable: 'proton_11', gpu: 'amd', timing: '1.0 ms' }
	: { community: ['d', '', 365, [20, 19, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], stable: 'proton_11', gpu: 'none' })));
const unregister = mock(() => {});
let tool = { strCompatToolName: 'proton_10', strCompatToolDisplayName: 'Proton 10.0-4', nCompatToolPriority: 75 };
const PROTON_10 = tool;
const PICKED = { ...PROTON_10, nCompatToolPriority: 250 };
let changeTool: (details: unknown) => void = () => {};
const register = mock((_: number, callback: (details: unknown) => void) => {
	changeTool = callback;
	callback(tool);
	return { unregister };
});

const ACHIEVEMENTS = '<div class="gs mini ach"><div class="gsi"></div><div class="gsr"><div class="apr">13/42</div></div></div>';
const bar = (name: string, inside: string) =>
	`<div class="${name}"><div class="sas"><div class="gss"><div class="gs">PLAY TIME</div>${inside}</div><div>Game</div></div></div>`;
/** A game page as Steam's own code draws it: a bar at the top that stays invisible until the page is scrolled, then the real one. */
const row = (inside = '') => bar('top', '') + bar('inpage', inside);
const order = (selector: string) => Array.from(doc.querySelectorAll(`.inpage ${selector}`)).map(e =>
	e.classList.contains('proton-hint') ? 'ours' : e.classList.contains('ach') ? 'achievements' : 'other');

let stop: () => void = () => {};

beforeEach(() => {
	doc.body.innerHTML = '';
	get_game.mockClear();
	unregister.mockClear();
	register.mockClear();
	showContextMenu.mockClear();
	settings.file = {};
	Object.assign(globalThis, { backend: { get_game } });
	steam.SP_REACTDOM = { createRoot };
	steam.appStore = undefined;
	classesFound = true;
	steam.SteamClient = { Apps: { RegisterForAppDetails: register } };
	tool = PROTON_10;
	open('/library/app/10');
});
afterEach(() => stop());

// First, because the class names are kept once they are found.
test('says why nothing is shown when Steam’s class names are not found', async () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	classesFound = false;
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	for (let i = 0; i < 3; i++) {
		doc.body.append(doc.createElement('p'));
		await settle();
	}
	expect(doc.querySelector('.proton-hint')).toBeNull();
	expect(warn).toHaveBeenCalledTimes(1);
	expect(String(warn.mock.calls[0][0])).toContain('class names not found');
	warn.mockRestore();
});

test('sits right of the achievements, inside or beside the stats', async () => {
	for (const html of [row(ACHIEVEMENTS), row().replace(/(<\/div>)(<div>Game<\/div><\/div><\/div>)$/, `$1${ACHIEVEMENTS}$2`)]) {
		doc.body.innerHTML = html;
		stop = watchRow(doc);
		await settle();
		expect(order('.gs')).toEqual(['other', 'achievements', 'ours']);
		stop();
	}
});

test('fills the visible bar only, with one lookup and one registration', async () => {
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelectorAll('.proton-hint').length).toBe(1);
	expect(doc.querySelector('.top .proton-hint')).toBeNull();
	expect(get_game).toHaveBeenCalledTimes(1);
	expect(register).toHaveBeenCalledTimes(1);
});

test('takes the width that is left instead of wrapping', async () => {
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	const entry = doc.querySelector<HTMLElement>('.proton-hint')!;
	expect(entry.style.flexBasis).toBe('58px');
	expect(entry.style.maxWidth).toBe('max-content');
	expect(entry.querySelector('.gsif')).not.toBeNull();
	for (const line of Array.from(entry.querySelectorAll<HTMLElement>('.pbl, .pbd'))) expect(line.style.textOverflow).toBe('ellipsis');
});

test('hides when even the icon drops to the cut-off second line, and comes back', async () => {
	doc.body.innerHTML = row(ACHIEVEMENTS);
	let narrow = true;
	let resized: () => void = () => {};
	const disconnect = mock(() => {});
	const box = (top: number) => ({ top, bottom: top + 46, height: 46 }) as DOMRect;
	const rect = spyOn(page.HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: unknown) {
		return box((this as HTMLElement).classList.contains('proton-hint') && narrow ? 48 : 0) as never;
	});
	const real = page.ResizeObserver;
	Object.assign(page, { ResizeObserver: class { constructor(callback: () => void) { resized = callback; } observe() {} disconnect = disconnect; } });
	stop = watchRow(doc);
	await settle();
	doc.body.append(doc.createElement('p'));
	await settle();
	const host = doc.querySelector('.proton-hint')!.parentElement!;
	expect(host.style.visibility).toBe('hidden');
	narrow = false;
	resized();
	expect(host.style.visibility).toBe('');
	narrow = true;
	resized();
	expect(host.style.visibility).toBe('hidden');
	stop();
	expect(disconnect).toHaveBeenCalledTimes(1);
	rect.mockRestore();
	Object.assign(page, { ResizeObserver: real });
});

// Sizes a browser gives Steam's row: where our entry starts, how tall it gets, and how much of the row is seen.
test.each([
	['a game that isn’t installed', 0, 48, 46, false],
	['a game with cloud saves, whose hidden cloud states stretch the line', 0, 96, 46, false],
	['a game with cloud saves and no room', 96, 48, 46, true],
	['no cloud saves and no room', 46, 48, 46, true],
	['a narrow window with cloud saves', 0, 37, 32, false],
	['a narrow window with cloud saves and no room', 37, 33, 32, true],
	['a narrow window without cloud saves and no room', 29, 33, 32, true],
	['a window that isn’t drawn', 0, 0, 0, false],
])('hides on the second line only: %s', (_, start, height, seen, hidden) => {
	doc.body.innerHTML = '<div class="sas"><div class="gss"><div><p></p></div></div></div>';
	const at = (selector: string, top: number, size: number) => {
		const element = doc.querySelector<HTMLElement>(selector)!;
		element.getBoundingClientRect = () => ({ top, bottom: top + size, height: size }) as DOMRect;
		return element;
	};
	const rowTop = 195;
	at('.sas', rowTop, seen);
	at('p', rowTop + start, height);
	const host = doc.querySelector<HTMLElement>('.gss > div')!;
	hideIfCutOff(host, doc.querySelector('.gss')!, classes);
	expect(host.style.visibility).toBe(hidden ? 'hidden' : '');
});

test('leaves the pages of Proton and other tools alone', async () => {
	steam.appStore = { GetAppOverviewByAppID: (appId: number) => ({ BIsApplicationOrTool: () => appId === 10 }) };
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')).toBeNull();
	expect(get_game).not.toHaveBeenCalled();
	open('/library/app/20');
	doc.body.append(doc.createElement('p'));
	await settle();
	expect(doc.querySelector('.proton-hint')).not.toBeNull();
});

test('moves when Steam draws the achievements later', async () => {
	doc.body.innerHTML = row();
	stop = watchRow(doc);
	await settle();
	expect(order('.gs')).toEqual(['other', 'ours']);
	doc.querySelector('.inpage .gss')!.insertAdjacentHTML('beforeend', ACHIEVEMENTS);
	await settle();
	expect(order('.gs')).toEqual(['other', 'achievements', 'ours']);
	expect(get_game).toHaveBeenCalledTimes(1);
});

test('shows the pick, what Steam uses and its own icon', async () => {
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	const entry = doc.querySelector('.proton-hint')!;
	expect(entry.textContent).toBe('Recommended ProtonProton Experimental');
	expect(entry.querySelector('svg')).not.toBeNull();
	expect(entry.getAttribute('title')).toContain('Valve’s pick for this game\nTested Dec 2026\nSteam uses Proton 10.0-4 instead\nClick to open ProtonDB');
});

test('Valve’s list comes before its compatibility test', async () => {
	Object.assign(globalThis, { backend: { get_game: async () => ({ listed: 'proton-stable', valve: { tool: 'proton_experimental', category: 3 } }) } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toBe('Recommended ProtonProton Stable');
});

test('a game Steam runs without Proton says so', async () => {
	tool = { strCompatToolName: 'steamlinuxruntime', strCompatToolDisplayName: 'Steam Linux Runtime 1.0', nCompatToolPriority: 75 };
	open('/library/app/20');
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('Native, no Proton needed');
});

test('opens ProtonDB by mouse and keyboard, and tells a screen reader', async () => {
	const opened = spyOn(page, 'open').mockImplementation(() => null as never);
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	const entry = doc.querySelector<HTMLElement>('.proton-hint')!;
	expect([entry.getAttribute('role'), entry.getAttribute('tabindex')]).toEqual(['link', '0']);
	expect(entry.getAttribute('aria-label')).toStartWith('Recommended Proton: Proton Experimental. Valve’s pick for this game');
	entry.click();
	const press = (key: string) => entry.dispatchEvent(new page.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as Event);
	press('a');
	press('Enter');
	expect(opened.mock.calls.map(call => String(call[0]))).toEqual(Array(2).fill('steam://openurl_external/https://www.protondb.com/app/10'));
	opened.mockRestore();
});

test('looks up only the open game and cleans up after it', async () => {
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	open('/library/app/20');
	doc.body.innerHTML = row(ACHIEVEMENTS);
	await settle();
	expect(get_game.mock.calls).toEqual([[10], [20]]);
	expect(unregister).toHaveBeenCalledTimes(1);
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('Default is fine');

	open('/library/home');
	doc.body.append(doc.createElement('p'));
	await settle();
	expect(doc.querySelector('.proton-hint')).toBeNull();
	expect(unregister).toHaveBeenCalledTimes(2);
});

test('does nothing away from game pages', async () => {
	open('/library/home');
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	doc.body.append(doc.createElement('p'));
	await settle();
	expect(doc.querySelector('.proton-hint')).toBeNull();
	expect(get_game).not.toHaveBeenCalled();
});

test('takes the reply as text too', async () => {
	Object.assign(globalThis, { backend: { get_game: async () => '{"valve":{"tool":"proton_9","category":3}}' } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toBe('Recommended ProtonProton 9.0');
});

test('a failed look doesn’t pass for missing data', async () => {
	const replies: Array<() => Promise<unknown>> = [
		async () => { throw new Error('gone'); },
		async () => null,
		async () => 'not JSON',
		async () => ({ valveError: 'app records not found', gpu: 'amd' }),
		async () => ({ reportsError: 'report data not readable', gpu: 'amd' }),
	];
	for (const reply of replies) {
		Object.assign(globalThis, { backend: { get_game: reply } });
		doc.body.innerHTML = row(ACHIEVEMENTS);
		stop = watchRow(doc);
		await settle();
		const entry = doc.querySelector('.proton-hint')!;
		expect(entry.textContent).toBe('Recommended ProtonCouldn’t check');
		expect(entry.getAttribute('title')).not.toContain('reports\n');
		stop();
	}
});

test('looks once more after a failed look, and only once', async () => {
	let looks = 0;
	Object.assign(globalThis, { backend: { get_game: async () => (++looks === 1
		? { valveError: 'file ends early' } : { valve: { tool: 'proton_9', category: 3 }, reportsError: 'still broken' }) } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('Couldn’t check');
	await new Promise(resolve => setTimeout(resolve, 3200));
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('9.0');
	await new Promise(resolve => setTimeout(resolve, 3200));
	expect(looks).toBe(2);
}, 10_000);

/** GitHub's answer comes when the test says so. */
function slowGitHub() {
	let answer: (response: Response) => void = () => {};
	const fetched = spyOn(globalThis, 'fetch').mockImplementation((() => new Promise(resolve => { answer = resolve; })) as never);
	return { fetched, answer: (text: string) => answer(new Response(text)) };
}

test('newer report data never holds up the page, and shows once it is there', async () => {
	const { fetched, answer } = slowGitHub();
	const save_reports = mock(async () => 'saved');
	let looks = 0;
	Object.assign(globalThis, { backend: { save_reports, get_game: async () => ({ listed: ++looks === 1 ? 'proton_9' : 'proton_10', askGitHub: looks === 1 }) } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('9.0');
	expect(fetched).toHaveBeenCalledTimes(1);
	expect(save_reports).not.toHaveBeenCalled();
	answer('new data');
	await settle();
	expect(save_reports.mock.calls as unknown[]).toEqual([['new data', '']]);
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('10.0');
	expect([looks, fetched.mock.calls.length]).toEqual([2, 1]);
	fetched.mockRestore();
});

test('newer report data is kept when the page is left before it arrives', async () => {
	const { fetched, answer } = slowGitHub();
	const save_reports = mock(async () => 'saved');
	const look = mock(async () => ({ askGitHub: true }));
	Object.assign(globalThis, { backend: { save_reports, get_game: look } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	open('/library/home');
	doc.body.append(doc.createElement('p'));
	await settle();
	answer('new data');
	await settle();
	expect(save_reports).toHaveBeenCalledTimes(1);
	expect(look).toHaveBeenCalledTimes(1);
	fetched.mockRestore();
});

test('GitHub is left alone unless the backend says it is time', async () => {
	const { fetched } = slowGitHub();
	for (const id of [10, 20]) {
		open(`/library/app/${id}`);
		doc.body.innerHTML = row(ACHIEVEMENTS);
		stop = watchRow(doc);
		await settle();
		stop();
	}
	expect(get_game).toHaveBeenCalledTimes(2);
	expect(fetched).not.toHaveBeenCalled();
	fetched.mockRestore();
});

test('an answer the rule can’t read is a failed look, not a missing entry', async () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	Object.assign(globalThis, { backend: { get_game: async () => ({ community: ['d', ''] }) } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toBe('Recommended ProtonCouldn’t check');
	expect(warn).toHaveBeenCalled();
	warn.mockRestore();
});

test('lets go of a window that closes', async () => {
	const { onDismount } = plugin();
	const window = new Window();
	const inside = window.document as unknown as Document;
	inside.body.innerHTML = row(ACHIEVEMENTS);
	onWindow({ m_strName: 'SP Desktop_uid0', m_popup: window });
	await settle();
	expect(inside.querySelectorAll('.proton-hint').length).toBe(1);
	window.dispatchEvent(new window.Event('unload'));
	expect(inside.querySelector('.proton-hint')).toBeNull();
	expect(unregister).toHaveBeenCalledTimes(1);
	inside.body.append(inside.createElement('p'));
	await settle();
	expect(inside.querySelector('.proton-hint')).toBeNull();
	// The window is forgotten too: were it still on the list, it would not be filled again.
	onWindow({ m_strName: 'SP Desktop_uid0', m_popup: window });
	await settle();
	expect(inside.querySelectorAll('.proton-hint').length).toBe(1);
	onDismount();
	expect(inside.querySelector('.proton-hint')).toBeNull();
	expect(unregister).toHaveBeenCalledTimes(2);
});

describe('a Proton picked by hand', () => {
	const entry = () => doc.querySelector<HTMLElement>('.proton-hint')!;
	const line = () => entry().querySelector('.pbd')!;
	const show = async (picked = PICKED) => {
		stop();
		tool = picked;
		doc.body.innerHTML = row(ACHIEVEMENTS);
		stop = watchRow(doc);
		await settle();
	};
	const saves = () => new Promise(resolve => setTimeout(resolve, 150));

	test('warns when it is older than the pick, with a sign of our own', async () => {
		await show();
		expect(line().textContent).toBe('Proton Experimental · you use Proton 10.0');
		expect(line().querySelector('svg')).not.toBeNull();
		expect(entry().getAttribute('title')).toStartWith('You picked Proton 10.0, older than the recommended one\nValve’s pick for this game');
		expect(entry().getAttribute('title')).not.toContain('Steam uses');
		expect(entry().getAttribute('aria-label')).toStartWith('Warning. Recommended Proton: Proton Experimental');
	});

	test('is told apart from Steam’s default by its priority alone', async () => {
		for (const nCompatToolPriority of [0, 75, 85, 100]) {
			await show({ ...PICKED, nCompatToolPriority });
			expect(line().textContent).toBe('Proton Experimental');
			expect(line().querySelector('svg')).toBeNull();
		}
	});

	test('is compared with the Proton that is Stable today', async () => {
		open('/library/app/20');
		await show();
		expect(line().textContent).toBe('Default is fine · you use Proton 10.0');
		expect(entry().getAttribute('title')).toStartWith('You picked Proton 10.0, older than today’s Proton Stable (11)');
		await show({ ...PICKED, strCompatToolName: 'proton_11', strCompatToolDisplayName: 'Proton 11.0-2' });
		expect(line().textContent).toBe('Default is fine');
	});

	test('is followed while the page stays open', async () => {
		await show();
		changeTool({ strCompatToolName: 'proton_experimental', strCompatToolDisplayName: 'Proton Experimental', nCompatToolPriority: 250 });
		await saves();
		expect(line().textContent).toBe('Proton Experimental');
		expect(line().querySelector('svg')).toBeNull();
		changeTool(PICKED);
		await saves();
		expect(line().querySelector('svg')).not.toBeNull();
	});

	test('gets a remark without a sign when nothing is wrong with it', async () => {
		await show({ ...PICKED, strCompatToolName: 'GE-Proton11-17-x86_64', strCompatToolDisplayName: 'GE-Proton11-17-x86_64' });
		expect(line().textContent).toBe('Proton Experimental · you use GE-Proton11-17');
		expect(line().querySelector('svg')).toBeNull();
		entry().click();
		expect(showContextMenu).not.toHaveBeenCalled();
	});

	test('a warning can be switched off for the game, stays off, and comes back', async () => {
		const opened = spyOn(page, 'open').mockImplementation(() => null as never);
		settings.file.no_warning_for = [440];
		await show();
		expect([entry().getAttribute('role'), entry().getAttribute('aria-haspopup')]).toEqual(['button', 'menu']);
		expect(entry().getAttribute('title')).toContain('Click for options');
		entry().click();
		expect(showContextMenu.mock.lastCall![1]).toBe(entry());
		expect(menu.texts()).toEqual(['Open ProtonDB', 'Don’t warn for this game']);
		expect(opened).not.toHaveBeenCalled();
		menu.choose('Open ProtonDB');
		expect(String(opened.mock.calls[0][0])).toBe('steam://openurl_external/https://www.protondb.com/app/10');

		menu.choose('Don’t warn for this game');
		await saves();
		expect(settings.file.no_warning_for).toEqual([440, 10]);
		for (const again of [false, true]) {
			if (again) await show();
			expect(line().textContent).toBe('Proton Experimental');
			expect(line().querySelector('svg')).toBeNull();
			expect(entry().getAttribute('title')).toContain('Warnings are off for this game\n');
			expect(entry().getAttribute('title')).toContain('Steam uses Proton 10.0-4 instead');
		}
		entry().dispatchEvent(new page.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }) as unknown as Event);
		expect(menu.texts()).toEqual(['Open ProtonDB', 'Warn about this game again']);
		menu.choose('Warn about this game again');
		await saves();
		expect(settings.file.no_warning_for).toEqual([440]);
		expect(line().textContent).toBe('Proton Experimental · you use Proton 10.0');
		opened.mockRestore();
	});

	/** The weekly download ends while the page is open, and Valve's list has changed by then too. */
	const download = (before: string, after: string) => {
		const { fetched, answer } = slowGitHub();
		let looks = 0;
		Object.assign(globalThis, { backend: {
			save_reports: async () => 'saved',
			get_game: async () => ({ listed: ++looks === 1 ? before : after, stable: 'proton_11', askGitHub: looks === 1 }),
		} });
		return async () => {
			answer('new data');
			await saves();
			fetched.mockRestore();
			expect(looks).toBe(2);
		};
	};

	test('a warning switched off during the weekly download stays off', async () => {
		const arrive = download('proton_experimental', 'proton_11');
		await show();
		pluginConfig.get.mockClear();
		entry().click();
		menu.choose('Don’t warn for this game');
		await arrive();
		expect(line().textContent).toBe('Proton 11.0');
		expect(line().querySelector('svg')).toBeNull();
		expect(entry().getAttribute('title')).toContain('Warnings are off for this game\n');
		// Once, by the saving. The second look at the game doesn't read the settings again.
		expect(pluginConfig.get).toHaveBeenCalledTimes(1);
		entry().click();
		menu.choose('Warn about this game again');
		await saves();
		expect(line().textContent).toBe('Proton 11.0 · you use Proton 10.0');
		expect(line().querySelector('svg')).not.toBeNull();
	});

	test('is compared again when the weekly download brings another answer', async () => {
		const arrive = download('proton_experimental', 'proton_10');
		await show();
		expect(line().querySelector('svg')).not.toBeNull();
		await arrive();
		expect(line().querySelector('svg')).toBeNull();
		expect(entry().getAttribute('role')).toBe('link');
	});
});

test('a game nobody reported on says so', async () => {
	Object.assign(globalThis, { backend: { get_game: async () => ({ gpu: 'amd', timing: '0.1 ms' }) } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('Not enough data');
});
