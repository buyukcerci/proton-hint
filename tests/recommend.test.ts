import { describe, expect, test } from 'bun:test';
import summary from '../data/summary.json';
import { label, parseTool } from '../shared/proton';
import { recommend, slowdowns, type GameSummary } from '../shared/recommend';

const games = summary.games as unknown as Record<string, GameSummary>;
const FORZA = games['2483190'];
const CYBERPUNK = games['1091500'];
const ASSETTO = games['244210'];
const mine = (tool: string) => ({ tool, byUser: true });

describe('tool names', () => {
	test.each([
		['proton_experimental', 'Experimental'], ['proton-stable', 'Stable'], ['proton_9', '9.0'], ['proton_10', '10.0'],
		['proton_63', '6.3'], ['proton_513', '5.13'], ['GE-Proton10-34', 'GE-Proton10-34'], ['proton_hotfix', 'Hotfix'],
		['proton-cachyos', 'Custom'], ['proton-cachyos-slr', 'Custom'], ['native', 'Native'],
	])('%s', (tool, text) => expect(label(parseTool(tool))).toBe(text));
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
		expect(recommend({ community: ['x', '', [21, 1, 0, 0, 0, 0, 0, 0, 0, 0], [9, 10, 0, 0, 9, 10]] })).toMatchObject({ text: 'Not working', slow: false });
		expect(recommend({ community: null }).text).toBe('Not enough data');
	});
	test('a failed look is not the same as no data', () => {
		expect(recommend({ failed: { valve: true } }).text).toBe('Couldn’t check');
		expect(recommend({ failed: {} }).text).toBe('Not enough data');
		const half = recommend({ community: CYBERPUNK, failed: { valve: true } });
		expect(half.text).toBe('Default is fine');
		expect(half.tooltip).toContain('Valve’s pick couldn’t be read');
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
		const game: GameSummary = ['d', '', [20, 19, 0, 0, 0, 0, 0, 0, 0, 0], [3, 4, 2, 16, 5, 20]];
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
		expect(hint).toMatchObject({ text: 'Experimental · you use 8.0', level: 'warn' });
	});
	test('older than today’s stable when the default is fine', () => {
		expect(recommend({ community: CYBERPUNK, selected: mine('proton_8'), latestStable: 11 }).level).toBe('warn');
		expect(recommend({ community: CYBERPUNK, selected: mine('proton_11'), latestStable: 11 }).level).toBe('none');
	});
	test('newer is only information', () => {
		expect(recommend({ valve: { tool: 'proton_9' }, selected: mine('proton_10') }).level).toBe('info');
	});
	test('an option reports call clearly worse', () => {
		const game: GameSummary = ['d', 'e', [195, 159, 99, 57, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0]];
		expect(recommend({ community: game, selected: mine('proton_experimental'), latestStable: 11 }).level).toBe('warn');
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
