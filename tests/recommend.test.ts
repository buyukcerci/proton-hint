import { describe, expect, test } from 'bun:test';
import summary from '../data/summary.json';
import { compareAge, label, parseTool } from '../shared/proton';
import { recommend, slowdowns, type GameSummary } from '../shared/recommend';

const games = summary.games as unknown as Record<string, GameSummary>;
const row = (verdict: string, worse: string, counts: number[], slow = [0, 0, 0, 0, 0, 0]): GameSummary =>
	[verdict, worse, Array.from({ length: 11 }, (_, i) => counts[i] ?? 0), slow];

// Copied from the November 2026 export, so new data can't fail these tests.
const FORZA = row('m', '', [216, 133, 198, 94, 159, 92, 0, 0, 7, 5, 525], [212, 374, 172, 525, 391, 923]);
const CYBERPUNK = row('d', '', [169, 159, 38, 37, 122, 113, 0, 0, 17, 16, 93], [12, 183, 39, 215, 52, 408]);
const ASSETTO = row('g', '', [10, 2, 6, 3, 76, 62, 0, 0, 4, 3, 11], [0, 41, 3, 38, 3, 84]);
const CS2 = row('d', '', [138, 128, 15, 14, 7, 7, 281, 244, 0, 0, 20], [20, 157, 53, 281, 78, 447]);
const mine = (tool: string) => ({ tool, byUser: true });

describe('tool names', () => {
	test.each([
		['proton_experimental', 'Experimental'], ['proton-stable', 'Stable'], ['proton_9', '9.0'], ['proton_10', '10.0'],
		['proton_63', '6.3'], ['proton_513', '5.13'], ['GE-Proton10-34', 'GE-Proton10-34'], ['proton_hotfix', 'Hotfix'],
		['proton-cachyos', 'Custom'], ['proton-cachyos-slr', 'Custom'], ['native', 'Native'],
		// Names Valve has used in its per-game picks
		['proton-11.0-2RC', '11.0'], ['proton-9.0-1RC', '9.0'], ['proton-11.0-beta', '11.0'], ['proton-8.0-4c', '8.0'], ['proton-10.0-3', '10.0'],
		['proton-10.0-27-EM', 'Custom'], ['Proton-GE Latest', 'GE-Proton'], ['DW-Proton Latest', 'Custom'],
	])('%s', (tool, text) => expect(label(parseTool(tool))).toBe(text));
	test('are in order of age', () => {
		const names = ['proton_37', 'proton_316', 'proton_42', 'proton_411', 'proton_5', 'proton_513', 'proton_63', 'proton_7', 'proton_8', 'proton_9', 'proton-10.0-2', 'proton-10.0-3RC', 'proton_11'];
		for (let i = 1; i < names.length; i++) expect(compareAge(parseTool(names[i - 1]), parseTool(names[i]))).toBeLessThan(0);
	});
});

describe('what the section says', () => {
	test('Valve’s pick comes first', () => {
		const hint = recommend({ valve: { tool: 'proton_experimental', tested: 1796083200 }, community: CYBERPUNK });
		expect(hint).toEqual({ text: 'Experimental', tooltip: ['Valve’s pick for this game', 'Tested Dec 2026'], level: 'none', slow: false });
	});
	test('without a Valve pick the reports decide', () => {
		expect(recommend({ community: CYBERPUNK }).text).toBe('Default is fine');
		expect(recommend({ community: ASSETTO }).text).toBe('GE-Proton (community)');
		expect(recommend({ community: ASSETTO }).tooltip[0]).toBe('GE-Proton: works in 62 of 76 reports');
		expect(recommend({ community: row('x', '', [21, 1], [9, 10, 0, 0, 9, 10]) })).toMatchObject({ text: 'Not working', slow: false });
		expect(recommend({ community: null }).text).toBe('Not enough data');
	});
	test('a failed look is not the same as no data', () => {
		expect(recommend({ failed: { valve: true } }).text).toBe('Couldn’t check');
		expect(recommend({ failed: {} }).text).toBe('Not enough data');
		const half = recommend({ community: CYBERPUNK, failed: { valve: true } });
		expect(half.text).toBe('Default is fine');
		expect(half.tooltip).toContain('Valve’s pick couldn’t be read');
		expect(recommend({ valve: { tool: 'proton-stable' }, failed: { reports: true } }))
			.toMatchObject({ text: 'Stable', tooltip: ['Valve’s pick for this game', 'Reports couldn’t be read'] });
	});
	test('a pick we can’t read is shown as Valve wrote it', () => {
		const hint = recommend({ valve: { tool: 'proton-next' }, community: CYBERPUNK, selected: mine('proton_8'), latestStable: 11 });
		expect(hint).toMatchObject({ text: 'proton-next', level: 'none' });
		expect(hint.tooltip[0]).toBe('Valve’s pick for this game');
	});
	test('a game Steam runs without Proton', () => {
		// Counter-Strike 2: most reports are about the Linux version
		const native = recommend({ community: CS2, native: true, through: '2026-11-02' });
		expect(native.text).toBe('Native, no Proton needed');
		expect(native.tooltip).toEqual(['Steam runs the Linux version', 'Native: works in 244 of 281 reports', 'ProtonDB reports, 12 months to Nov 2026']);
		expect(recommend({ community: CS2, native: true, valve: { tool: 'proton-stable' } }).text).toBe('Stable');
		expect(recommend({ native: true })).toMatchObject({ text: 'Native, no Proton needed', tooltip: ['Steam runs the Linux version'] });
	});
	test('mixed reports list every option', () => {
		// The Roottrees are Dead
		const hint = recommend({ community: row('m', '', [1, 1, 0, 0, 0, 0, 9, 6, 2, 1]) });
		expect(hint.tooltip).toEqual(['Stable: works in 1 of 1 reports', 'Native: works in 6 of 9 reports', 'Older Proton: works in 1 of 2 reports', 'ProtonDB reports']);
	});
	test('says how many reports there are when they can’t be compared', () => {
		// F1 25
		expect(recommend({ community: row('?', '', [5, 0, 0, 0, 4, 1, 0, 0, 0, 0, 25]) }).tooltip[0]).toBe('Only 9 of 34 reports name a Proton we can compare');
		expect(recommend({ community: row('?', '', [5, 0]) }).tooltip[0]).toBe('5 reports');
		expect(recommend({ community: null }).tooltip[0]).toBe('Fewer than 3 reports');
		// AKIBA'S TRIP: enough reports, none on the default
		expect(recommend({ community: row('?', '', [0, 0, 0, 0, 13, 13]) }).tooltip).toContain('GE-Proton: works in 13 of 13 reports');
	});
	test('names the source and its date only where reports are counted', () => {
		expect(recommend({ community: CYBERPUNK, through: '2026-11-02' }).tooltip.at(-1)).toBe('ProtonDB reports, 12 months to Nov 2026');
		expect(recommend({ community: CYBERPUNK, through: 'soon' }).tooltip.at(-1)).toBe('ProtonDB reports');
		expect(recommend({ valve: { tool: 'proton-stable' }, community: CYBERPUNK, through: '2026-11-02' }).tooltip).toEqual(['Valve’s pick for this game']);
		expect(recommend({ valve: { tool: 'proton-stable' }, community: FORZA, gpu: 'amd', through: '2026-11-02' }).tooltip.at(-1)).toContain('ProtonDB');
	});
	test('every game in the real data gets a text', () => {
		for (const game of Object.values(games)) {
			for (const gpu of ['amd', 'nvidia', null] as const) {
				const hint = recommend({ community: game, gpu, selected: mine('proton_8'), latestStable: 11 });
				expect(hint.text).not.toMatch(/undefined|NaN/);
				expect(hint.tooltip.join()).not.toMatch(/undefined|NaN/);
			}
		}
	});
});

describe('slowdown note', () => {
	test('uses the person’s own GPU brand', () => {
		const hint = recommend({ valve: { tool: 'proton-stable' }, community: FORZA, gpu: 'amd' });
		expect(hint.text).toBe('Stable · slowdowns reported');
		expect(hint.tooltip).toContain('AMD players: 57% saw slowdowns (212 of 374 reports)');
		expect(slowdowns(FORZA, 'nvidia')?.line).toContain('33%');
	});
	test('falls back to every desktop when the brand has few answers', () => {
		const game = row('d', '', [20, 19], [3, 4, 2, 16, 5, 20]);
		expect(slowdowns(game, 'amd')?.line).toBe('Players: 25% saw slowdowns (5 of 20 reports)');
	});
	test('never changes the pick', () => {
		for (const gpu of ['amd', 'nvidia', null] as const) {
			expect(recommend({ community: FORZA, gpu }).text.startsWith('Mixed reports')).toBe(true);
		}
	});
});

describe('warning', () => {
	const valve = { tool: 'proton_experimental' };
	test('older than the pick', () => {
		const hint = recommend({ valve, community: CYBERPUNK, selected: mine('proton_8') });
		expect(hint).toMatchObject({ text: '⚠ Experimental · you use 8.0', level: 'warn' });
	});
	test('older than today’s stable when the default is fine', () => {
		expect(recommend({ community: CYBERPUNK, selected: mine('proton_8'), latestStable: 11 }).level).toBe('warn');
		expect(recommend({ community: CYBERPUNK, selected: mine('proton_11'), latestStable: 11 }).level).toBe('none');
	});
	test('newer is only information', () => {
		expect(recommend({ valve: { tool: 'proton_9' }, selected: mine('proton_10') }).level).toBe('info');
	});
	test('an option reports call clearly worse', () => {
		const game = row('d', 'e', [195, 159, 99, 57]);
		expect(recommend({ community: game, selected: mine('proton_experimental'), latestStable: 11 }).level).toBe('warn');
		// Not when it is what we recommend, as with a Valve pick that reports disagree with.
		expect(recommend({ valve, community: game, selected: mine('proton_experimental'), latestStable: 11 }).level).toBe('none');
	});
	test('says so when it can’t tell which Stable is newest', () => {
		const hint = recommend({ community: CYBERPUNK, selected: mine('proton_8') });
		expect(hint).toMatchObject({ text: 'Default is fine · you use 8.0', level: 'info' });
		expect(hint.tooltip[0]).toBe('Couldn’t tell which Proton is newest');
	});
	test('an older Proton that works as well as GE-Proton is only information', () => {
		// Aniimo: GE is better than today's Stable, older Proton is too
		const aniimo = row('g', '', [13, 7, 0, 0, 43, 39, 0, 0, 21, 20]);
		expect(recommend({ community: aniimo, selected: mine('proton_10'), latestStable: 11 }).level).toBe('info');
		expect(recommend({ community: aniimo, selected: mine('proton_11'), latestStable: 11 }).level).toBe('warn');
		expect(recommend({ community: ASSETTO, selected: mine('proton_10'), latestStable: 11 }).level).toBe('warn');
	});
	test('Hotfix counts as newer than Stable', () => {
		const hotfix = { tool: 'proton-hotfix' };
		expect(recommend({ valve: hotfix, selected: mine('proton_11'), latestStable: 11 }).level).toBe('warn');
		expect(recommend({ valve: hotfix, selected: mine('proton_hotfix'), latestStable: 11 }).level).toBe('none');
	});
	test('GE’s build number is not compared with Valve’s minor version', () => {
		const pick = { tool: 'proton-10.0-3' };
		expect(recommend({ valve: pick, selected: mine('GE-Proton10-34') }).tooltip[0]).toBe('You use a community build');
		expect(recommend({ valve: pick, selected: mine('GE-Proton9-27') }).level).toBe('warn');
		expect(recommend({ valve: pick, selected: mine('proton_10') }).level).toBe('none');
	});
	test('keeps slowdowns in the tooltip', () => {
		const hint = recommend({ valve: { tool: 'proton-stable' }, community: FORZA, gpu: 'amd', selected: mine('proton_8'), latestStable: 11 });
		expect(hint).toMatchObject({ text: '⚠ Stable · you use 8.0', slow: true });
		expect(hint.tooltip.join()).toContain('57% saw slowdowns');
	});
	test('stays quiet', () => {
		const quiet = [
			{ valve, selected: mine('proton-cachyos') },
			{ valve, selected: { tool: 'proton_8', byUser: false } },
			{ valve, selected: mine('proton_8'), muted: true },
			{ valve, selected: mine('proton_experimental') },
			// Native games run with a tool too: the Linux runtime.
			{ valve, selected: { tool: 'steamlinuxruntime', byUser: false } },
			{ valve, selected: mine('steamlinuxruntime') },
			{ community: CYBERPUNK, selected: mine('steamlinuxruntime_sniper'), latestStable: 11 },
			{ valve: { tool: 'native' }, selected: mine('proton_8'), latestStable: 11 },
			{ community: null, selected: mine('proton_8'), latestStable: 11 },
		];
		for (const input of quiet) expect(recommend(input).level).toBe('none');
	});
});
