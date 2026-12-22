import { afterEach, beforeEach, expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';

const classes = {
	StatusAndStats: 'sas', GameStatsSection: 'gss', GameStat: 'gs', GameStatIcon: 'gsi', GameStatRight: 'gsr',
	PlayBarLabel: 'pbl', PlayBarDetailLabel: 'pbd', LastPlayed: 'lp', LastPlayedInfo: 'lpi', PlaytimeIcon: 'pti',
	MiniAchievements: 'mini', AchievementProgressRow: 'apr',
};

const page = new Window();
Object.assign(globalThis, { window: page, document: page.document, MutationObserver: page.MutationObserver, IS_REACT_ACT_ENVIRONMENT: false });
mock.module('millennium', () => ({ findClassModule: () => classes, findModuleExport: () => undefined }));

const { createRoot } = await import('react-dom/client');
const { watchRow } = await import('../frontend/row');

const doc = page.document as unknown as Document;
const steam = page as unknown as Record<string, unknown>;
const settle = () => new Promise(resolve => setTimeout(resolve, 260));
const open = (path: string) => { steam.MainWindowBrowserManager = { m_lastLocation: { pathname: path } }; };
/** Millennium 3.8.0 parses replies that are JSON and passes other text on (ipc_main::lua_evaluate). */
const throughMillennium = (reply: string): unknown => { try { return JSON.parse(reply); } catch { return reply; } };
const get_game = mock(async (appId: number) => throughMillennium(JSON.stringify(appId === 10
	? { valve: { tool: 'proton_experimental', category: 2, tested: 1796083200 }, gpu: 'amd', timing: '1.0 ms' }
	: { community: ['d', '', [20, 19, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]], gpu: 'none' })));
const unregister = mock(() => {});

const ACHIEVEMENTS = '<div class="gs ach"><div class="gsr"><div class="mini">13/42</div></div></div>';
const row = (inside = '', beside = '') => `<div class="sas"><div class="gss"><div class="gs">PLAY TIME</div>${inside}</div>${beside}</div>`;
const order = (selector: string) => Array.from(doc.querySelectorAll(selector)).map(e =>
	e.classList.contains('proton-hint') ? 'ours' : e.classList.contains('ach') ? 'achievements' : 'other');

let stop: () => void = () => {};

beforeEach(() => {
	doc.body.innerHTML = '';
	get_game.mockClear();
	unregister.mockClear();
	Object.assign(globalThis, { backend: { get_game } });
	steam.SP_REACTDOM = { createRoot };
	steam.SteamClient = { Apps: { RegisterForAppDetails: (_: number, callback: (d: unknown) => void) => {
		callback({ strCompatToolName: 'proton_10', strCompatToolDisplayName: 'Proton 10.0-4', nCompatToolPriority: 250 });
		return { unregister };
	} } };
	open('/library/app/10');
});
afterEach(() => stop());

test('sits right of the achievements, inside or beside the stats', async () => {
	for (const html of [row(ACHIEVEMENTS), row('', ACHIEVEMENTS)]) {
		doc.body.innerHTML = html;
		stop = watchRow(doc);
		await settle();
		expect(order('.gs')).toEqual(['other', 'achievements', 'ours']);
		stop();
	}
});

test('moves when Steam draws the achievements later', async () => {
	doc.body.innerHTML = row();
	stop = watchRow(doc);
	await settle();
	expect(order('.gs')).toEqual(['other', 'ours']);
	doc.querySelector('.gss')!.insertAdjacentHTML('beforeend', ACHIEVEMENTS);
	await settle();
	expect(order('.gs')).toEqual(['other', 'achievements', 'ours']);
	expect(get_game).toHaveBeenCalledTimes(1);
});

test('shows the pick, what Steam uses and its own icon', async () => {
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	const entry = doc.querySelector('.proton-hint')!;
	expect(entry.textContent).toBe('Recommended ProtonExperimental');
	expect(entry.querySelector('svg')).not.toBeNull();
	expect(entry.getAttribute('title')).toContain('Valve’s pick for this game\nTested Dec 2026\nSteam uses: Proton 10.0-4');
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
	expect(doc.querySelector('.proton-hint')!.textContent).toBe('Recommended Proton9.0');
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

test('a game nobody reported on says so', async () => {
	Object.assign(globalThis, { backend: { get_game: async () => ({ gpu: 'amd', timing: '0.1 ms' }) } });
	doc.body.innerHTML = row(ACHIEVEMENTS);
	stop = watchRow(doc);
	await settle();
	expect(doc.querySelector('.proton-hint')!.textContent).toContain('Not enough data');
});
