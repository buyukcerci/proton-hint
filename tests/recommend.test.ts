import { describe, expect, test } from 'bun:test';
import summary from '../data/summary.json';
import { compareAge, label, parseTool } from '../shared/proton';
import { recommend, slowdowns, type GameSummary } from '../shared/recommend';

const games = summary.games as unknown as Record<string, GameSummary>;
const row = (verdict: string, worse: string, counts: number[], slow = [0, 0, 0, 0, 0, 0], days = 365): GameSummary =>
	[verdict, worse, days, Array.from({ length: 11 }, (_, i) => counts[i] ?? 0), slow];

// Copied from the November 2026 export, so new data can't fail these tests.
const FORZA = row('m', '', [216, 133, 198, 94, 159, 92, 0, 0, 7, 5, 525], [212, 374, 172, 525, 391, 923]);
const CYBERPUNK = row('d', '', [169, 159, 38, 37, 122, 113, 0, 0, 17, 16, 93], [12, 183, 39, 215, 52, 408]);
const ASSETTO = row('g', '', [10, 2, 6, 3, 76, 62, 0, 0, 4, 3, 11], [0, 41, 3, 38, 3, 84]);
const CS2 = row('d', '', [138, 128, 15, 14, 7, 7, 281, 244, 0, 0, 20], [20, 157, 53, 281, 78, 447]);
const mine = (tool: string) => ({ tool, byUser: true });

describe('tool names', () => {
	test.each([
		['proton_experimental', 'Proton Experimental'], ['proton-stable', 'Proton Stable'], ['proton_9', 'Proton 9.0'], ['proton_10', 'Proton 10.0'],
		['proton_63', 'Proton 6.3'], ['proton_513', 'Proton 5.13'], ['GE-Proton10-34', 'GE-Proton10-34'], ['proton_hotfix', 'Proton Hotfix'],
		['proton-cachyos', 'Custom'], ['proton-cachyos-slr', 'Custom'], ['native', 'Native'],
		// Names Valve has used in its per-game picks
		['proton-11.0-2RC', 'Proton 11.0'], ['proton-9.0-1RC', 'Proton 9.0'], ['proton-11.0-beta', 'Proton 11.0'], ['proton-8.0-4c', 'Proton 8.0'], ['proton-10.0-3', 'Proton 10.0'],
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
		expect(hint).toMatchObject({ text: 'Proton Experimental', tooltip: ['Valve’s pick for this game', 'Tested Dec 2026', 'Works in 325 of 346 reports', 'ProtonDB reports'], level: 'none', slow: false });
	});
	test('without a Valve pick the reports decide', () => {
		expect(recommend({ community: CYBERPUNK }).text).toBe('Default is fine');
		expect(recommend({ community: ASSETTO }).text).toBe('GE-Proton (community)');
		expect(recommend({ community: ASSETTO }).tooltip[0]).toBe('GE-Proton: works in 62 of 76 reports');
		expect(recommend({ community: row('x', '', [21, 1], [9, 10, 0, 0, 9, 10]) })).toMatchObject({ text: 'Mostly not working', slow: false });
		expect(recommend({ community: null }).text).toBe('Not enough data');
	});
	test('a failed look is not the same as no data', () => {
		expect(recommend({ failed: { valve: true } }).text).toBe('Couldn’t check');
		expect(recommend({ failed: {} }).text).toBe('Not enough data');
		const half = recommend({ community: CYBERPUNK, failed: { valve: true } });
		expect(half.text).toBe('Default is fine');
		expect(half.tooltip).toContain('Valve’s pick couldn’t be read');
		expect(recommend({ valve: { tool: 'proton-stable' }, failed: { reports: true } }))
			.toMatchObject({ text: 'Proton Stable', tooltip: ['Valve’s pick for this game', 'Reports couldn’t be read'] });
		expect(recommend({ valve: { tool: 'proton-stable' }, failed: { valve: true } }).tooltip).toEqual(['Valve’s pick for this game', 'Part of Valve’s data couldn’t be read']);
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
		expect(recommend({ community: CS2, native: true, valve: { tool: 'proton-stable' } }).text).toBe('Proton Stable');
		expect(recommend({ native: true })).toMatchObject({ text: 'Native, no Proton needed', tooltip: ['Steam runs the Linux version'] });
	});
	test('mixed reports list every option', () => {
		// The Roottrees are Dead
		const hint = recommend({ community: row('m', '', [1, 1, 0, 0, 0, 0, 9, 6, 2, 1]) });
		expect(hint.tooltip).toEqual(['Proton Stable: works in 1 of 1 reports', 'Native: works in 6 of 9 reports', 'Older Proton: works in 1 of 2 reports', 'ProtonDB reports']);
	});
	test('says how many reports there are when they can’t be compared', () => {
		// F1 25
		expect(recommend({ community: row('?', '', [5, 0, 0, 0, 4, 1, 0, 0, 0, 0, 25]) }).tooltip[0]).toBe('Only 9 of 34 reports name a Proton we can compare');
		expect(recommend({ community: row('?', '', [5, 0]) }).tooltip[0]).toBe('Only 5 reports');
		expect(recommend({ community: row('?', '', [8, 8, 0, 0, 0, 0, 0, 0, 0, 0, 1]) }).tooltip[0]).toBe('Only 9 reports');
		expect(recommend({ community: null }).tooltip[0]).toBe('Fewer than 3 reports');
		// AKIBA'S TRIP: enough reports, none on the default
		expect(recommend({ community: row('?', '', [0, 0, 0, 0, 13, 13, 0, 0, 0, 0, 2]) }).tooltip)
			.toEqual(['No reports on Proton Stable to compare with', 'GE-Proton: works in 13 of 13 reports', 'ProtonDB reports']);
	});
	test('puts the reports beside Valve’s pick without changing it', () => {
		const broken = row('x', '', [135, 4, 146, 12, 34, 4, 0, 0, 1, 0]);
		const hint = recommend({ valve: { tool: 'proton-stable' }, community: broken, through: '2026-11-02' });
		expect(hint).toMatchObject({ text: 'Proton Stable', level: 'none' });
		expect(hint.tooltip).toEqual(['Valve’s pick for this game', 'Works in 20 of 316 reports', 'ProtonDB reports, 12 months to Nov 2026']);
		expect(recommend({ valve: { tool: 'native' }, community: broken }).tooltip).toContain('Works in 20 of 316 reports');
		expect(recommend({ valve: { tool: 'proton-stable' }, community: row('?', '', [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4]) }).tooltip).toEqual(['Valve’s pick for this game']);
	});
	test('says when only the last two months count', () => {
		// FOR HONOR
		const hint = recommend({ community: row('x', '', [16, 1, 2, 1, 2, 0], undefined, 60), through: '2026-11-02' });
		expect(hint).toMatchObject({ text: 'Mostly not working', tooltip: ['Works in 2 of 20 reports', 'ProtonDB reports, 60 days to Nov 2026'] });
	});
	test('names the source and its date only where reports are counted', () => {
		expect(recommend({ community: CYBERPUNK, through: '2026-11-02' }).tooltip.at(-1)).toBe('ProtonDB reports, 12 months to Nov 2026');
		expect(recommend({ community: CYBERPUNK, through: 'soon' }).tooltip.at(-1)).toBe('ProtonDB reports');
		expect(recommend({ valve: { tool: 'proton-stable' }, through: '2026-11-02' }).tooltip).toEqual(['Valve’s pick for this game']);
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

describe('the card', () => {
	const through = '2026-11-02';
	const valve = { tool: 'proton_experimental' };
	const EXPERIMENTAL = { tool: 'proton_experimental', name: 'Proton Experimental' };
	const card = (input: Parameters<typeof recommend>[0]) => recommend({ through, inUse: EXPERIMENTAL, ...input }).card;
	const source = 'ProtonDB, 12 months to Nov 2026';

	test('puts the pick, the score and what Steam uses in their places', () => {
		const amongUs = row('d', '', [39, 36, 5, 3, 10, 10, 0, 0, 5, 3, 14], [0, 23, 1, 33, 2, 66]);
		expect(card({ valve: { tool: 'proton-stable', tested: 1644900000 }, community: amongUs, gpu: 'amd' })).toEqual({
			tone: 'good', title: 'Proton Stable', why: 'Valve’s pick, tested Feb 2022', score: { yes: 52, of: 59, says: 'say the game works' },
			beside: null, notes: [], uses: 'Steam uses Proton Experimental instead', source,
		});
	});
	test('notes slowdowns, and that Steam already runs the Linux version', () => {
		const sevenDays = row('d', '', [20, 18, 10, 10, 10, 8, 7, 6, 0, 0, 9], [8, 18, 4, 33, 12, 52]);
		expect(card({ valve: { tool: 'native', tested: 1692100000 }, native: true, community: sevenDays, gpu: 'amd', inUse: { tool: 'steamlinuxruntime', name: 'Steam Linux Runtime 1.0' } })).toEqual({
			tone: 'good', title: 'Native, no Proton needed', why: 'Valve’s pick, tested Aug 2023', score: { yes: 42, of: 47, says: 'say the game works' },
			beside: null, notes: [{ text: '44% of AMD players saw slowdowns (8 of 18 reports)', warn: true }], uses: 'Steam already uses the Linux version', source,
		});
	});
	test('scores the version players favour, beside the default', () => {
		expect(card({ community: ASSETTO })).toMatchObject({
			tone: 'good', title: 'GE-Proton', why: 'Works best in players’ reports', score: { yes: 62, of: 76, says: 'say it works with GE-Proton' },
			beside: 'Proton Stable works in 2 of 10', uses: 'Steam uses Proton Experimental instead',
		});
		// Better than the default, but far from always working
		expect(card({ community: row('g', '', [87, 25, 55, 18, 46, 25]) }).tone).toBe('mixed');
	});
	test('sets the versions side by side when none stands out', () => {
		expect(card({ community: row('m', '', [60, 42, 21, 15, 54, 44, 0, 0, 7, 3]) })).toMatchObject({
			tone: 'mixed', title: 'Mixed reports', score: { yes: 104, of: 142 }, beside: 'Proton Stable 70%, Proton Experimental 71%, GE-Proton 81%',
			uses: 'Steam uses Proton Experimental',
		});
		expect(card({ community: row('?', '', [0, 0, 3, 2, 8, 8]) })).toMatchObject({
			tone: 'unknown', why: 'No reports on Proton Stable to compare with', score: null, beside: 'Proton Experimental 2 of 3, GE-Proton 8 of 8',
		});
	});
	test('a bad verdict looks bad, missing data and a failed look don’t', () => {
		expect(card({ community: row('x', '', [15, 1, 15, 2, 11, 0]) })).toMatchObject({ tone: 'bad', title: 'Mostly not working', score: { yes: 3, of: 41 }, notes: [] });
		expect(card({ community: row('?', '', [0, 0, 0, 0, 2, 2, 0, 0, 0, 0, 1]) })).toMatchObject({ tone: 'unknown', title: 'Not enough data', why: 'Only 3 reports', score: null, beside: null, source });
		expect(card({ failed: { valve: true } })).toMatchObject({ tone: 'unknown', title: 'Couldn’t check', score: null, source: null });
	});
	test('gives no percentage for a handful of reports', () => {
		expect(card({ valve, community: row('?', '', [9, 1]) })).toMatchObject({ tone: 'good', score: null, beside: 'Works in 1 of 9 reports' });
		expect(card({ valve, community: null })).toMatchObject({ score: null, beside: null, source: null });
		expect(card({ native: true, community: CYBERPUNK })).toMatchObject({ why: 'Steam runs the Linux version', score: null, beside: null });
	});
	test('never speaks against a version it names', () => {
		expect(card({ valve, community: row('x', '', [30, 1]) })).toMatchObject({ tone: 'mixed', score: { yes: 1, of: 30 } });
	});
	test('says how the Proton in use compares only when it can tell', () => {
		const uses = (tool: string, name: string, pick?: string) => card({ valve: pick ? { tool: pick } : null, community: CYBERPUNK, inUse: { tool, name } }).uses;
		expect(uses('proton_10', 'Proton 10.0-4', 'proton-10.0-3')).toBe('Steam already uses Proton 10.0-4');
		expect(uses('proton_10', 'Proton 10.0-4', 'proton_9')).toBe('Steam uses Proton 10.0-4 instead');
		expect(uses('proton_10', 'Proton 10.0-4', 'proton-stable')).toBe('Steam uses Proton 10.0-4');
		expect(uses('proton-cachyos', '', 'proton-stable')).toBe('Steam uses proton-cachyos instead');
		expect(uses('steamlinuxruntime', 'Steam Linux Runtime 1.0', 'proton-stable')).toBe('Steam uses the Linux version instead');
		// Once it is known which number is Stable today, that can be compared too
		const today = (tool: string, name: string) => card({ valve: { tool: 'proton-stable' }, latestStable: 11, inUse: { tool, name } }).uses;
		expect(today('proton_10', 'Proton 10.0-4')).toBe('Steam uses Proton 10.0-4 instead');
		expect(today('proton_11', 'Proton 11.0-2')).toBe('Steam already uses Proton 11.0-2');
		// "Default is fine" is no version
		expect(uses('proton_experimental', 'Proton Experimental')).toBe('Steam uses Proton Experimental');
		expect(uses('', '', 'proton-stable')).toBe('Steam uses no Proton');
		expect(card({ valve, inUse: null }).uses).toBeNull();
	});
	test('leads its notes with the warning, then what couldn’t be read', () => {
		const notes = card({ valve, community: FORZA, gpu: 'amd', selected: mine('proton_8'), latestStable: 11, failed: { valve: true } }).notes;
		expect(notes.map(n => n.text)).toEqual(['You picked Proton 8.0, older than the recommended one', 'Part of Valve’s data couldn’t be read', '57% of AMD players saw slowdowns (212 of 374 reports)']);
		expect(card({ valve: { tool: 'proton_9' }, selected: mine('proton_10') }).notes).toEqual([{ text: 'You picked Proton 10.0, newer than the recommended one', warn: false }]);
	});
	test('names the person’s own Proton once', () => {
		const uses = (selected: Parameters<typeof recommend>[0]['selected'], quiet = false) =>
			card({ valve, selected, quiet, latestStable: 11, inUse: { tool: 'proton_8', name: 'Proton 8.0-5' } }).uses;
		expect(uses(mine('proton_8'))).toBeNull();
		// Without a note about it, the plain fact is still there
		expect(uses(mine('proton_8'), true)).toBe('Steam uses Proton 8.0-5 instead');
		expect(uses({ tool: 'proton_8', byUser: false })).toBe('Steam uses Proton 8.0-5 instead');
	});
});

describe('slowdown note', () => {
	test('uses the person’s own GPU brand', () => {
		const hint = recommend({ valve: { tool: 'proton-stable' }, community: FORZA, gpu: 'amd' });
		expect(hint.text).toBe('Proton Stable · slowdowns reported');
		expect(hint.tooltip).toContain('57% of AMD players saw slowdowns (212 of 374 reports)');
		expect(slowdowns(FORZA, 'nvidia')?.line).toContain('33%');
	});
	test('falls back to every desktop when the brand has few answers', () => {
		const game = row('d', '', [20, 19], [3, 4, 2, 16, 5, 20]);
		expect(slowdowns(game, 'amd')?.line).toBe('25% of players saw slowdowns (5 of 20 reports)');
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
		const hint = recommend({ valve, community: ASSETTO, selected: mine('proton_8') });
		expect(hint).toMatchObject({ text: 'Proton Experimental · you use Proton 8.0', level: 'warn', silenced: false });
		expect(hint.tooltip[0]).toBe('You picked Proton 8.0, older than the recommended one');
	});
	test('older than today’s stable when the default is fine', () => {
		const game = row('d', '', [20, 19, 0, 0, 0, 0, 0, 0, 4, 4]);
		const hint = recommend({ community: game, selected: mine('proton_8'), latestStable: 11 });
		expect(hint).toMatchObject({ level: 'warn', text: 'Default is fine · you use Proton 8.0' });
		expect(hint.tooltip[0]).toBe('You picked Proton 8.0, older than today’s Proton Stable (11)');
		expect(recommend({ community: game, selected: mine('proton_11'), latestStable: 11 }).level).toBe('none');
	});
	test('newer is only information', () => {
		expect(recommend({ valve: { tool: 'proton_9' }, selected: mine('proton_10') }).level).toBe('info');
	});
	test('an option reports call clearly worse', () => {
		const game = row('d', 'e', [195, 159, 99, 57]);
		const hint = recommend({ community: game, selected: mine('proton_experimental'), latestStable: 11 });
		expect(hint).toMatchObject({ text: 'Default is fine · you use Proton Experimental', level: 'warn' });
		expect(hint.tooltip[0]).toBe('You picked Proton Experimental. It works clearly less often in reports');
		// Reports don't say which GE-Proton, so the sentence is not about this very build.
		const ge = (tool: string) => recommend({ community: row('d', 'g', [195, 159, 0, 0, 99, 57]), selected: mine(tool), latestStable: 11 });
		expect(ge('GE-Proton11-17-x86_64')).toMatchObject({ text: 'Default is fine · you use GE-Proton11-17', level: 'warn' });
		expect(ge('GE-Proton11-17-x86_64').tooltip[0]).toBe('You picked GE-Proton11-17. GE-Proton works clearly less often in reports');
		expect(ge('Proton-GE Latest').tooltip[0]).toBe('You picked GE-Proton. It works clearly less often in reports');
		// Not when it is what we recommend, as with a Valve pick that reports disagree with.
		expect(recommend({ valve, community: game, selected: mine('proton_experimental'), latestStable: 11 }).level).toBe('none');
	});
	test('says so when it can’t tell which Stable is newest', () => {
		const hint = recommend({ community: CYBERPUNK, selected: mine('proton_8') });
		expect(hint).toMatchObject({ text: 'Default is fine · you use Proton 8.0', level: 'info' });
		expect(hint.tooltip[0]).toBe('You picked Proton 8.0. Couldn’t tell which Proton is newest');
	});
	test('an older Proton that players report as working is only information', () => {
		const older = (n: number, yes: number, verdict = 'd') => row(verdict, '', [20, 19, 0, 0, 0, 0, 0, 0, n, yes]);
		const hint = recommend({ community: CYBERPUNK, selected: mine('proton_8'), latestStable: 11, through: '2026-11-02' });
		expect(hint).toMatchObject({ text: 'Default is fine · you use Proton 8.0', level: 'info' });
		expect(hint.tooltip[0]).toBe('You picked Proton 8.0. Older versions work in 16 of 17 reports');
		const level = (community: GameSummary, pick?: { tool: string }, tool = 'proton_8') =>
			recommend({ community, valve: pick, selected: mine(tool), latestStable: 11 }).level;
		expect(level(older(5, 4))).toBe('info');
		expect(level(older(4, 4))).toBe('warn');
		expect(level(older(10, 7))).toBe('warn');
		expect(level(older(5, 5), valve)).toBe('info');
		expect(level(older(5, 5), { tool: 'proton-10.0-3' })).toBe('info');
		// Those reports are not about today's Stable, nor about GE-Proton
		expect(level(older(5, 5), valve, 'proton_11')).toBe('warn');
		expect(level(older(5, 5), { tool: 'proton-10.0-3' }, 'GE-Proton9-27')).toBe('warn');
		// Aniimo: GE is better than today's Stable, older Proton works too
		const aniimo = row('g', '', [13, 7, 0, 0, 43, 39, 0, 0, 21, 20]);
		expect(level(aniimo, undefined, 'proton_10')).toBe('info');
		expect(level(aniimo, undefined, 'proton_11')).toBe('warn');
		expect(level(ASSETTO, undefined, 'proton_10')).toBe('warn');
	});
	test('the date of the reports follows a remark that counts them', () => {
		const hint = recommend({ valve: { tool: 'proton-10.0-3' }, community: CYBERPUNK, selected: mine('proton_8'), latestStable: 11, through: '2026-11-02' });
		expect(hint.tooltip.at(-1)).toBe('ProtonDB reports, 12 months to Nov 2026');
	});
	test('Hotfix counts as newer than Stable', () => {
		const hotfix = { tool: 'proton-hotfix' };
		expect(recommend({ valve: hotfix, selected: mine('proton_11'), latestStable: 11 }).level).toBe('warn');
		expect(recommend({ valve: hotfix, selected: mine('proton_hotfix'), latestStable: 11 }).level).toBe('none');
	});
	test('GE’s build number is not compared with Valve’s minor version', () => {
		const pick = { tool: 'proton-10.0-3' };
		expect(recommend({ valve: pick, selected: mine('GE-Proton10-34') }).tooltip[0]).toBe('You picked GE-Proton10-34, a community build');
		expect(recommend({ valve: pick, selected: mine('GE-Proton9-27') }).level).toBe('warn');
		expect(recommend({ valve: pick, selected: mine('proton_10') }).level).toBe('none');
	});
	test('keeps slowdowns in the tooltip', () => {
		const hint = recommend({ valve: { tool: 'proton-stable' }, community: FORZA, gpu: 'amd', selected: mine('proton_8'), latestStable: 11 });
		expect(hint).toMatchObject({ text: 'Proton Stable · you use Proton 8.0', level: 'warn', slow: true });
		expect(hint.tooltip.join()).toContain('57% of AMD players saw slowdowns');
	});
	test('stays quiet', () => {
		const quiet = [
			{ valve, selected: mine('proton-cachyos') },
			{ valve, selected: { tool: 'proton_8', byUser: false } },
			{ valve, selected: mine('proton_experimental') },
			// Native games run with a tool too: the Linux runtime.
			{ valve, selected: { tool: 'steamlinuxruntime', byUser: false } },
			{ valve, selected: mine('steamlinuxruntime') },
			{ community: CYBERPUNK, selected: mine('steamlinuxruntime_sniper'), latestStable: 11 },
			{ valve: { tool: 'native' }, selected: mine('proton_8'), latestStable: 11 },
			{ community: null, selected: mine('proton_8'), latestStable: 11 },
		];
		for (const input of quiet) expect(recommend(input)).toMatchObject({ level: 'none', silenced: false });
	});
	test('can be switched off for a game, and says that it is', () => {
		const off = { valve, community: ASSETTO, quiet: true, latestStable: 11 };
		const hint = recommend({ ...off, selected: mine('proton_8') });
		expect(hint).toMatchObject({ text: 'Proton Experimental', level: 'none', silenced: true });
		expect(hint.card.notes).toEqual([{ text: 'Warnings are off for this game', warn: false }]);
		expect(hint.tooltip).toContain('Warnings are off for this game');
		expect(hint.tooltip.join()).not.toContain('You picked');
		// Only warnings: a remark stays, and without a warning there is nothing to switch on again.
		expect(recommend({ ...off, selected: mine('GE-Proton11-17') })).toMatchObject({ level: 'info', silenced: false });
		expect(recommend({ ...off, selected: mine('proton_experimental') })).toMatchObject({ level: 'none', silenced: false });
	});
	test('every choice in the real data gets a whole sentence', () => {
		const picks = [undefined, 'proton-stable', 'proton_experimental', 'proton_hotfix', 'proton-10.0-3', 'native'].map(tool => (tool ? { tool } : null));
		const tools = ['proton_8', 'proton_10', 'proton_11', 'proton-stable', 'proton_experimental', 'proton_hotfix', 'GE-Proton9-27', 'GE-Proton11-17', 'Proton-GE Latest'];
		// One game of every kind: its verdict, what is worse, and whether older versions do well.
		const kinds = new Map(Object.values(games).map(game => [`${game[0]}${game[1]}${game[3][8] >= 5 && game[3][9] / game[3][8] >= 0.8}`, game]));
		for (const community of [null, ...kinds.values()]) for (const pick of picks) for (const tool of tools) for (const latestStable of [11, null]) {
			const { tooltip, level, card, text } = recommend({ valve: pick, community, selected: mine(tool), latestStable });
			if (level === 'none') continue;
			expect(tooltip[0]).toMatch(/^You picked (Proton|GE-Proton)[^,.]*(\.\d+)?( instead|, [a-z][^.]+|\. [A-Z][^.]+(\.\d+)?)$/);
			expect(card.notes[0]).toEqual({ text: tooltip[0], warn: level === 'warn' });
			expect(text).toContain(' · you use ');
		}
	});
});
