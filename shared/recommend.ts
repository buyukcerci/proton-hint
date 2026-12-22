import { compareVersions, label, parseTool, type Proton } from './proton';

/**
 * One game in data/summary.json, as data/build_summary.py writes it:
 * verdict letter, letters of options clearly worse than the default,
 * [reports, positive] for official/experimental/ge/native/older,
 * [slowdowns, answers] for AMD/NVIDIA/every desktop.
 */
export type GameSummary = [string, string, number[], number[]];

export type Gpu = 'amd' | 'nvidia' | null;

export interface Input {
	/** Valve's own pick for the game, only when Valve rates the game as working. */
	valve?: { tool: string; tested?: number } | null;
	community?: GameSummary | null;
	/** What Steam runs the game with, and whether the person chose it for this game. */
	selected?: { tool: string; byUser: boolean } | null;
	/** Major version of the newest stable Proton Steam offers. */
	latestStable?: number | null;
	gpu?: Gpu;
	muted?: boolean;
	/** What could not be read. Missing data and a failed look are different things to say. */
	failed?: { valve?: boolean; reports?: boolean };
}

export interface Hint {
	/** The line under RECOMMENDED PROTON. */
	text: string;
	tooltip: string[];
	level: 'none' | 'info' | 'warn';
	slow: boolean;
}

const MIN_ANSWERS = 10;
const SLOW_FROM = 0.25;
const OPTIONS = ['official', 'experimental', 'ge', 'native', 'older'] as const;
const OPTION_LABELS = ['Stable', 'Experimental', 'GE-Proton', 'Native', 'Older Proton'];

const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;

function reports(game: GameSummary): { total: number; positive: number } {
	let total = 0;
	let positive = 0;
	for (let i = 0; i < game[2].length; i += 2) {
		total += game[2][i];
		positive += game[2][i + 1];
	}
	return { total, positive };
}

function optionLine(game: GameSummary, option: (typeof OPTIONS)[number]): string | null {
	const i = OPTIONS.indexOf(option);
	const [n, yes] = [game[2][2 * i], game[2][2 * i + 1]];
	return n ? `${OPTION_LABELS[i]}: works in ${yes} of ${n} reports` : null;
}

/** Slowdown reports from the person's own GPU brand, or from every desktop when those are few. */
export function slowdowns(game: GameSummary, gpu: Gpu | undefined): { share: number; line: string } | null {
	const own = gpu === 'amd' ? 0 : gpu === 'nvidia' ? 2 : 4;
	for (const i of own === 4 ? [4] : [own, 4]) {
		const [slow, answers] = [game[3][i], game[3][i + 1]];
		if (answers < MIN_ANSWERS) continue;
		const who = i === 0 ? 'AMD players' : i === 2 ? 'NVIDIA players' : 'Players';
		return { share: slow / answers, line: `${who}: ${percent(slow, answers)} saw slowdowns (${slow} of ${answers} reports)` };
	}
	return null;
}

interface Pick {
	text: string;
	why: string[];
	/** Null when there is no version to compare the person's choice with. */
	proton: Proton | null;
	/** False where a slowdown note would add nothing. */
	runs: boolean;
}

function pick(input: Input): Pick {
	const { valve, community: game } = input;
	if (valve) {
		const proton = parseTool(valve.tool);
		const tested = valve.tested
			? [`Tested ${new Date(valve.tested * 1000).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })}`]
			: [];
		if (proton.family === 'native') {
			return { text: 'Native, no Proton needed', why: ['Valve recommends the Linux version', ...tested], proton: null, runs: true };
		}
		if (proton.family !== 'custom') {
			return { text: label(proton), why: ['Valve’s pick for this game', ...tested], proton, runs: true };
		}
	}

	if (!game && (input.failed?.valve || input.failed?.reports)) {
		return { text: 'Couldn’t check', why: ['Something went wrong while looking this game up'], proton: null, runs: false };
	}

	const { total, positive } = game ? reports(game) : { total: 0, positive: 0 };
	const summary = `Works in ${positive} of ${total} reports, last 12 months`;
	switch (game?.[0]) {
		case 'g':
		case 'e': {
			const option = game[0] === 'g' ? 'ge' : 'experimental';
			const proton: Proton = { family: option, version: [] };
			const lines = [optionLine(game, option), optionLine(game, 'official')].filter((l): l is string => l !== null);
			return { text: `${label(proton)} (community)`, why: lines, proton, runs: true };
		}
		case 'd':
			return { text: 'Default is fine', why: [summary], proton: { family: 'stable', version: [] }, runs: true };
		case 'm': {
			const lines = (['official', 'experimental', 'ge'] as const).map(o => optionLine(game, o)).filter((l): l is string => l !== null);
			return { text: 'Mixed reports', why: lines, proton: null, runs: true };
		}
		case 'x':
			return { text: 'Not working', why: [summary], proton: null, runs: false };
		case 'n':
			return { text: 'Native, no Proton needed', why: [summary], proton: null, runs: true };
		default:
			return { text: 'Not enough data', why: [total === 1 ? '1 report' : total ? `${total} reports` : 'Fewer than 3 reports', 'Last 12 months'], proton: null, runs: false };
	}
}

/** How the person's own choice compares with the pick. */
function compare(target: Proton, chosen: Proton, input: Input): { level: 'info' | 'warn'; why: string } | null {
	const worse = input.community?.[1] ?? '';
	if ((chosen.family === 'ge' && worse.includes('g')) || (chosen.family === 'experimental' && worse.includes('e'))) {
		return { level: 'warn', why: `${label({ ...chosen, version: [] })} works clearly less often in reports` };
	}
	const latest = input.latestStable ?? null;
	if (target.family === 'ge') {
		return chosen.family === 'ge' ? null
			: chosen.family === 'stable' ? { level: 'warn', why: 'GE-Proton works clearly more often in reports' }
			: { level: 'info', why: 'Reports favour GE-Proton' };
	}
	if (target.family === 'experimental') {
		if (chosen.family === 'experimental' || chosen.family === 'hotfix') return null;
		return chosen.family === 'stable' ? { level: 'warn', why: 'Your Proton is older than the recommended one' }
			: { level: 'info', why: 'You use a community build' };
	}
	// A stable target: Valve's numbered pick, or whatever stable is newest today.
	const wanted = target.version.length ? target.version : latest !== null ? [latest] : null;
	if (!wanted || !chosen.version.length) {
		return chosen.family === target.family ? null : { level: 'info', why: 'You use a different Proton' };
	}
	const order = compareVersions(chosen.version, wanted);
	if (order < 0) return { level: 'warn', why: 'Your Proton is older than the recommended one' };
	if (order > 0) return { level: 'info', why: 'Your Proton is newer than the recommended one' };
	return chosen.family === 'stable' ? null : { level: 'info', why: 'You use a community build' };
}

export function recommend(input: Input): Hint {
	const p = pick(input);
	const tooltip = [...p.why];
	if (input.failed?.valve && input.community) tooltip.push('Valve’s pick couldn’t be read');

	const slow = p.runs && input.community ? slowdowns(input.community, input.gpu) : null;
	const isSlow = slow !== null && slow.share >= SLOW_FROM;
	if (slow && isSlow) tooltip.push(slow.line);

	const chosen = input.selected?.byUser ? parseTool(input.selected.tool) : null;
	const comparable = chosen && chosen.family !== 'custom' && chosen.family !== 'native';
	const diff = p.proton && comparable && !input.muted ? compare(p.proton, chosen, input) : null;
	if (diff && chosen) {
		tooltip.unshift(diff.why);
		return { text: `${p.text} · you use ${label(chosen)}`, tooltip, level: diff.level, slow: isSlow };
	}
	return { text: isSlow ? `${p.text} · slowdowns reported` : p.text, tooltip, level: 'none', slow: isSlow };
}
