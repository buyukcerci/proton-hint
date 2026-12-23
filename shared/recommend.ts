import { compareAge, label, parseTool, type Proton } from './proton';

/**
 * One game in data/summary.json, as data/build_summary.py writes it:
 * verdict letter, letters of options clearly worse than the default,
 * [reports, positive] for official/experimental/ge/native/older, then the reports that name none of these,
 * [slowdowns, answers] for AMD/NVIDIA/every desktop.
 */
export type GameSummary = [string, string, number[], number[]];

export type Gpu = 'amd' | 'nvidia' | null;

export interface Input {
	/** Valve's own pick for the game, only when Valve rates the game as working. */
	valve?: { tool: string; tested?: number } | null;
	community?: GameSummary | null;
	/** Date of the newest report in the data, as 2026-11-02. */
	through?: string | null;
	/** Steam runs the game's own Linux version. */
	native?: boolean;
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
	/** The line under RECOMMENDED PROTON. A warning starts with ⚠. */
	text: string;
	tooltip: string[];
	level: 'none' | 'info' | 'warn';
	slow: boolean;
}

const MIN_ANSWERS = 10;
const MIN_GAP = 0.2;
const SLOW_FROM = 0.25;
const OPTIONS = ['official', 'experimental', 'ge', 'native', 'older'] as const;
const OPTION_LABELS = ['Stable', 'Experimental', 'GE-Proton', 'Native', 'Older Proton'];

const monthOf = (date: Date) => date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;

function reports(game: GameSummary): { total: number; positive: number; unnamed: number } {
	let total = 0;
	let positive = 0;
	for (let i = 0; i < OPTIONS.length; i++) {
		total += game[2][2 * i];
		positive += game[2][2 * i + 1];
	}
	return { total, positive, unnamed: game[2][2 * OPTIONS.length] ?? 0 };
}

function optionLine(game: GameSummary, option: (typeof OPTIONS)[number]): string | null {
	const i = OPTIONS.indexOf(option);
	const [n, yes] = [game[2][2 * i], game[2][2 * i + 1]];
	return n ? `${OPTION_LABELS[i]}: works in ${yes} of ${n} reports` : null;
}

const optionLines = (game: GameSummary, options: readonly (typeof OPTIONS)[number][] = OPTIONS) =>
	options.map(option => optionLine(game, option)).filter((line): line is string => line !== null);

/** Where the numbers come from and how old they are. */
function sourceLine(through: string | null | undefined): string {
	const newest = new Date(`${through}T00:00:00Z`);
	return Number.isNaN(newest.getTime()) ? 'ProtonDB reports' : `ProtonDB reports, 12 months to ${monthOf(newest)}`;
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
	/** The lines in `why` count reports. */
	counts?: boolean;
}

const NATIVE = 'Native, no Proton needed';

function pick(input: Input): Pick {
	const { valve, community: game } = input;
	if (valve) {
		const proton = parseTool(valve.tool);
		const tested = valve.tested ? [`Tested ${monthOf(new Date(valve.tested * 1000))}`] : [];
		if (proton.family === 'native') {
			return { text: NATIVE, why: ['Valve recommends the Linux version', ...tested], proton: null, runs: true };
		}
		// A name we can't read is still Valve's pick, so it is shown as Valve wrote it.
		const known = proton.family !== 'custom';
		return { text: known ? label(proton) : valve.tool, why: ['Valve’s pick for this game', ...tested], proton: known ? proton : null, runs: true };
	}

	if (input.native) {
		const lines = game ? optionLines(game, ['native']) : [];
		return { text: NATIVE, why: ['Steam runs the Linux version', ...lines], proton: null, runs: true, counts: lines.length > 0 };
	}

	if (!game && (input.failed?.valve || input.failed?.reports)) {
		return { text: 'Couldn’t check', why: ['Something went wrong while looking this game up'], proton: null, runs: false };
	}

	const { total, positive, unnamed } = game ? reports(game) : { total: 0, positive: 0, unnamed: 0 };
	const summary = `Works in ${positive} of ${total} reports`;
	switch (game?.[0]) {
		case 'g':
		case 'e': {
			const option = game[0] === 'g' ? 'ge' : 'experimental';
			const proton: Proton = { family: option, version: [] };
			return { text: `${label(proton)} (community)`, why: optionLines(game, [option, 'official']), proton, runs: true, counts: true };
		}
		case 'd':
			return { text: 'Default is fine', why: [summary], proton: { family: 'stable', version: [] }, runs: true, counts: true };
		case 'm':
			return { text: 'Mixed reports', why: optionLines(game), proton: null, runs: true, counts: true };
		case 'x':
			return { text: 'Not working', why: [summary], proton: null, runs: false, counts: true };
		case 'n':
			return { text: NATIVE, why: [summary], proton: null, runs: true, counts: true };
		default: {
			const why = !game ? ['Fewer than 3 reports']
				: [unnamed ? `Only ${total} of ${total + unnamed} reports name a Proton we can compare` : `${total} reports`];
			// Enough reports, but none on the default: say what they are about.
			if (game && total >= MIN_ANSWERS) why.push(...optionLines(game));
			return { text: 'Not enough data', why, proton: null, runs: false, counts: true };
		}
	}
}

type Difference = { level: 'info' | 'warn'; why: string } | null;

const COMMUNITY_BUILD: Difference = { level: 'info', why: 'You use a community build' };

/** An older Proton that reports don't call worse than GE-Proton. GE is only measured against today's Stable. */
function olderWorksToo(game: GameSummary | null | undefined): boolean {
	if (!game) return false;
	const share = (option: (typeof OPTIONS)[number]) => {
		const i = 2 * OPTIONS.indexOf(option);
		return game[2][i] >= MIN_ANSWERS ? game[2][i + 1] / game[2][i] : null;
	};
	const [older, ge] = [share('older'), share('ge')];
	return older !== null && ge !== null && ge - older < MIN_GAP;
}

/** How the person's own choice compares with the pick. */
function compare(target: Proton, chosen: Proton, input: Input): Difference {
	// Whatever the reports say, nobody is warned about using what we recommend.
	if (target.family === chosen.family && target.family !== 'stable') return null;

	const worse = input.community?.[1] ?? '';
	if ((chosen.family === 'ge' && worse.includes('g')) || (chosen.family === 'experimental' && worse.includes('e'))) {
		return { level: 'warn', why: `${label({ ...chosen, version: [] })} works clearly less often in reports` };
	}

	const latest = input.latestStable ?? null;
	if (target.family === 'ge') {
		if (chosen.family !== 'stable') return { level: 'info', why: 'Reports favour GE-Proton' };
		const older = chosen.version.length > 0 && (latest === null || chosen.version[0] < latest);
		return older && olderWorksToo(input.community) ? { level: 'info', why: 'Reports favour GE-Proton' }
			: { level: 'warn', why: 'GE-Proton works clearly more often in reports' };
	}
	if (target.family === 'experimental' || target.family === 'hotfix') {
		// Both are ahead of Stable and neither has a number to go by.
		if (chosen.family === 'experimental' || chosen.family === 'hotfix') return null;
		return chosen.family === 'stable' ? { level: 'warn', why: 'Your Proton is older than the recommended one' } : COMMUNITY_BUILD;
	}

	// A stable target: Valve's numbered pick, or whatever stable is newest today.
	if (!chosen.version.length) {
		return chosen.family === 'stable' ? null : chosen.family === 'ge' ? COMMUNITY_BUILD : { level: 'info', why: 'You use a different Proton' };
	}
	const numbered = target.version.length > 0;
	if (!numbered && latest === null) {
		return chosen.family === 'stable' ? { level: 'info', why: 'Couldn’t tell which Proton is newest' } : COMMUNITY_BUILD;
	}
	const order = compareAge(chosen, numbered ? target : { family: 'stable', version: [latest as number] });
	if (order < 0) {
		return { level: 'warn', why: numbered ? 'Your Proton is older than the recommended one' : `Your Proton is older than today’s Stable (${latest})` };
	}
	if (chosen.family !== 'stable') return COMMUNITY_BUILD;
	return order > 0 ? { level: 'info', why: 'Your Proton is newer than the recommended one' } : null;
}

export function recommend(input: Input): Hint {
	const p = pick(input);
	const tooltip = [...p.why];
	const checked = Boolean(input.valve || input.native || input.community);
	if (checked && input.failed?.valve) tooltip.push('Valve’s pick couldn’t be read');
	if (checked && input.failed?.reports) tooltip.push('Reports couldn’t be read');

	const slow = p.runs && input.community ? slowdowns(input.community, input.gpu) : null;
	const isSlow = slow !== null && slow.share >= SLOW_FROM;
	if (slow && isSlow) tooltip.push(slow.line);
	if (p.counts || isSlow) tooltip.push(sourceLine(input.through));

	const chosen = input.selected?.byUser ? parseTool(input.selected.tool) : null;
	const comparable = chosen && chosen.family !== 'custom' && chosen.family !== 'native';
	const diff = p.proton && comparable && !input.muted ? compare(p.proton, chosen, input) : null;
	if (diff && chosen) {
		tooltip.unshift(diff.why);
		// The row has no room for a second note, so slowdowns stay in the tooltip here.
		const text = `${p.text} · you use ${label(chosen)}`;
		return { text: diff.level === 'warn' ? `⚠ ${text}` : text, tooltip, level: diff.level, slow: isSlow };
	}
	return { text: isSlow ? `${p.text} · slowdowns reported` : p.text, tooltip, level: 'none', slow: isSlow };
}
