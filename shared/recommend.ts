import { compareAge, compareVersions, label, parseTool, type Proton } from './proton';

/**
 * One game in data/summary.json, as data/build_summary.py writes it:
 * verdict letter, letters of options clearly worse than the default, days the reports cover,
 * [reports, positive] for official/experimental/ge/native/older, then the reports that name none of these,
 * [slowdowns, answers] for AMD/NVIDIA/every desktop.
 */
export type GameSummary = [string, string, number, number[], number[]];

export type Gpu = 'amd' | 'nvidia' | null;

export interface Input {
	/** Valve's own pick for the game, only when Valve rates the game as working. */
	valve?: { tool: string; tested?: number } | null;
	community?: GameSummary | null;
	/** Date of the newest report in the data, as 2026-11-02. */
	through?: string | null;
	/** Steam runs the game's own Linux version. */
	native?: boolean;
	/** What Steam runs the game with, as its own name and the name people see. */
	inUse?: { tool: string; name: string } | null;
	/** The same tool, once it is known whether the person chose it for this game. */
	selected?: { tool: string; byUser: boolean } | null;
	/** Major version of the newest stable Proton Steam offers. */
	latestStable?: number | null;
	gpu?: Gpu;
	/** The person wants no warning for this game. */
	quiet?: boolean;
	/** What could not be read. Missing data and a failed look are different things to say. */
	failed?: { valve?: boolean; reports?: boolean };
}

/** What the popup shows when Steam lets us draw it: the facts of `tooltip`, sorted by how much they matter. */
export interface Card {
	/** The mark beside the title and the colour of the bar. */
	tone: 'good' | 'mixed' | 'bad' | 'unknown';
	title: string;
	/** The reason, in one line. */
	why: string;
	/** Only with enough reports for a percentage to mean something. */
	score: { yes: number; of: number; says: string } | null;
	/** Other versions, or the plain count when there are too few reports for a score. */
	beside: string | null;
	notes: { text: string; warn: boolean }[];
	/** What Steam runs the game with, and whether that is the pick. Null when a note already says it. */
	uses: string | null;
	/** Whose reports and how old they are, when any were counted. */
	source: string | null;
}

export interface Hint {
	/** The line under RECOMMENDED PROTON. */
	text: string;
	/** The popup as plain lines, for screen readers and for when the card can't be drawn. */
	tooltip: string[];
	card: Card;
	level: 'none' | 'info' | 'warn';
	/** There would be a warning, had the person not switched it off for this game. */
	silenced: boolean;
	slow: boolean;
}

const MIN_ANSWERS = 10;
const SLOW_FROM = 0.25;
/** An older Proton with this many reports and this share of good ones needs no warning. */
const MIN_OLDER = 5;
const GOOD_FROM = 0.8;
const OPTIONS = ['official', 'experimental', 'ge', 'native', 'older'] as const;
const OPTION_LABELS = ['Proton Stable', 'Proton Experimental', 'GE-Proton', 'Native', 'Older Proton'];

const monthOf = (date: Date) => date.toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
const percent = (part: number, whole: number) => `${Math.round((100 * part) / whole)}%`;

function reports(game: GameSummary): { total: number; positive: number; unnamed: number } {
	let total = 0;
	let positive = 0;
	for (let i = 0; i < OPTIONS.length; i++) {
		total += game[3][2 * i];
		positive += game[3][2 * i + 1];
	}
	return { total, positive, unnamed: game[3][2 * OPTIONS.length] ?? 0 };
}

function optionLine(game: GameSummary, option: (typeof OPTIONS)[number]): string | null {
	const i = OPTIONS.indexOf(option);
	const [n, yes] = [game[3][2 * i], game[3][2 * i + 1]];
	return n ? `${OPTION_LABELS[i]}: works in ${yes} of ${n} reports` : null;
}

const optionLines = (game: GameSummary, options: readonly (typeof OPTIONS)[number][] = OPTIONS) =>
	options.map(option => optionLine(game, option)).filter((line): line is string => line !== null);

/** Options side by side: as percentages, or as counts when none has enough reports for one. */
function sideBySide(game: GameSummary): string | null {
	const known = OPTIONS.map((_, i) => ({ name: OPTION_LABELS[i], n: game[3][2 * i], yes: game[3][2 * i + 1] })).filter(o => o.n > 0);
	const enough = known.filter(o => o.n >= MIN_ANSWERS);
	return (enough.length ? enough.map(o => `${o.name} ${percent(o.yes, o.n)}`) : known.map(o => `${o.name} ${o.yes} of ${o.n}`)).join(', ') || null;
}

/** Where the numbers come from and how old they are. */
function sourceLine(from: string, game: GameSummary | null | undefined, through: string | null | undefined): string {
	const newest = new Date(`${through}T00:00:00Z`);
	const span = !game || game[2] === 365 ? '12 months' : `${game[2]} days`;
	return Number.isNaN(newest.getTime()) ? from : `${from}, ${span} to ${monthOf(newest)}`;
}

/** Slowdown reports from the person's own GPU brand, or from every desktop when those are few. */
export function slowdowns(game: GameSummary, gpu: Gpu | undefined): { share: number; line: string } | null {
	const own = gpu === 'amd' ? 0 : gpu === 'nvidia' ? 2 : 4;
	for (const i of own === 4 ? [4] : [own, 4]) {
		const [slow, answers] = [game[4][i], game[4][i + 1]];
		if (answers < MIN_ANSWERS) continue;
		const who = i === 0 ? 'AMD players' : i === 2 ? 'NVIDIA players' : 'players';
		return { share: slow / answers, line: `${percent(slow, answers)} of ${who} saw slowdowns (${slow} of ${answers} reports)` };
	}
	return null;
}

interface Choice {
	text: string;
	why: string[];
	/** Null when there is no version to compare the person's choice with. */
	proton: Proton | null;
	/** False where a slowdown note would add nothing. */
	runs: boolean;
	/** The lines in `why` count reports. */
	counts?: boolean;
	/** The version the text names, when it names one. "Default is fine" doesn't. */
	names?: Proton;
	card: Pick<Card, 'tone' | 'why' | 'score' | 'beside'> & { title?: string };
}

const NATIVE = 'Native, no Proton needed';
const LINUX: Proton = { family: 'native', version: [] };

/** A score, or the plain count when the reports are too few for a percentage. */
const scored = (yes: number, of: number, says = 'say the game works'): Pick<Card, 'score' | 'beside'> => (of >= MIN_ANSWERS
	? { score: { yes, of, says }, beside: null }
	: { score: null, beside: of ? `Works in ${yes} of ${of} reports` : null });

/** For a version we name. Never "bad": that would read as advice against it, and the score says enough. */
const toneOf = (yes: number, of: number) => (of < MIN_ANSWERS || yes / of >= GOOD_FROM ? 'good' : 'mixed');

function pick(input: Input): Choice {
	const { valve, community: game } = input;
	const { total, positive, unnamed } = game ? reports(game) : { total: 0, positive: 0, unnamed: 0 };
	const summary = `Works in ${positive} of ${total} reports`;
	if (valve) {
		const proton = parseTool(valve.tool);
		// Valve's test can be old, so what players say stands beside it. It never changes the pick.
		const more = [...(valve.tested ? [`Tested ${monthOf(new Date(valve.tested * 1000))}`] : []), ...(total ? [summary] : [])];
		const tested = valve.tested ? `, tested ${monthOf(new Date(valve.tested * 1000))}` : '';
		const card = { tone: toneOf(positive, total), why: `Valve’s pick${tested}`, ...scored(positive, total) } as const;
		if (proton.family === 'native') {
			return { text: NATIVE, why: ['Valve recommends the Linux version', ...more], proton: null, runs: true, counts: total > 0, names: LINUX, card };
		}
		// A name we can't read is still Valve's pick, so it is shown as Valve wrote it.
		const known = proton.family !== 'custom';
		return { text: known ? label(proton) : valve.tool, why: ['Valve’s pick for this game', ...more], proton: known ? proton : null, runs: true, counts: total > 0, names: proton, card };
	}

	if (input.native) {
		const lines = game ? optionLines(game, ['native']) : [];
		const [n, yes] = game ? game[3].slice(2 * OPTIONS.indexOf('native')) : [0, 0];
		const card = { tone: toneOf(yes, n), why: 'Steam runs the Linux version', ...scored(yes, n, 'say the Linux version works') } as const;
		return { text: NATIVE, why: ['Steam runs the Linux version', ...lines], proton: null, runs: true, counts: lines.length > 0, names: LINUX, card };
	}

	if (!game && (input.failed?.valve || input.failed?.reports)) {
		const why = 'Something went wrong while looking this game up';
		return { text: 'Couldn’t check', why: [why], proton: null, runs: false, card: { tone: 'unknown', why, score: null, beside: null } };
	}

	switch (game?.[0]) {
		case 'g':
		case 'e': {
			const option = game[0] === 'g' ? 'ge' : 'experimental';
			const proton: Proton = { family: option, version: [] };
			const [n, yes] = game[3].slice(2 * OPTIONS.indexOf(option));
			const [defaults, fine] = game[3];
			const card = {
				title: label(proton),
				tone: toneOf(yes, n),
				why: 'Works best in players’ reports',
				...scored(yes, n, `say it works with ${label(proton)}`),
				...(defaults && n >= MIN_ANSWERS ? { beside: `${OPTION_LABELS[0]} works in ${fine} of ${defaults}` } : {}),
			} as const;
			return { text: `${label(proton)} (community)`, why: optionLines(game, [option, 'official']), proton, runs: true, counts: true, names: proton, card };
		}
		case 'd':
			return {
				text: 'Default is fine', why: [summary], proton: { family: 'stable', version: [] }, runs: true, counts: true,
				card: { tone: 'good', why: 'No other Proton is clearly better', ...scored(positive, total) },
			};
		case 'm':
			return {
				text: 'Mixed reports', why: optionLines(game), proton: null, runs: true, counts: true,
				card: { tone: 'mixed', why: 'No Proton clearly stands out', ...scored(positive, total), beside: sideBySide(game) },
			};
		case 'x':
			return {
				text: 'Mostly not working', why: [summary], proton: null, runs: false, counts: true,
				card: { tone: 'bad', why: 'Most reports say it doesn’t work', ...scored(positive, total) },
			};
		case 'n':
			return {
				text: NATIVE, why: [summary], proton: null, runs: true, counts: true, names: LINUX,
				card: { tone: 'good', why: 'Most reports are about the Linux version', ...scored(positive, total) },
			};
		default: {
			const all = total + unnamed;
			const why = !game ? ['Fewer than 3 reports']
				: all < MIN_ANSWERS ? [`Only ${all} reports`]
				: total < MIN_ANSWERS ? [`Only ${total} of ${all} reports name a Proton we can compare`]
				: ['No reports on Proton Stable to compare with', ...optionLines(game)];
			const card = { tone: 'unknown', why: why[0], score: null, beside: game && why.length > 1 ? sideBySide(game) : null } as const;
			return { text: 'Not enough data', why, proton: null, runs: false, counts: true, card };
		}
	}
}

/** `rest` goes on after "You picked Proton 8.0". */
type Difference = { level: 'info' | 'warn'; rest: string; counts?: boolean } | null;

const COMMUNITY_BUILD: Difference = { level: 'info', rest: ', a community build' };
const OLDER = ', older than the recommended one';

/** For a warning about age: only information when players report that older Proton works. */
function unlessOlderWorks(rest: string, chosen: Proton, input: Input): Difference {
	const latest = input.latestStable ?? null;
	const older = chosen.family === 'stable' && chosen.version.length > 0 && (latest === null || chosen.version[0] < latest);
	const i = 2 * OPTIONS.indexOf('older');
	const [n, yes] = older && input.community ? [input.community[3][i], input.community[3][i + 1]] : [0, 0];
	return n >= MIN_OLDER && yes / n >= GOOD_FROM
		? { level: 'info', rest: `. Older versions work in ${yes} of ${n} reports`, counts: true }
		: { level: 'warn', rest };
}

/** How the person's own choice compares with the pick. */
function compare(target: Proton, chosen: Proton, input: Input): Difference {
	// Whatever the reports say, nobody is warned about using what we recommend.
	if (target.family === chosen.family && target.family !== 'stable') return null;

	const worse = input.community?.[1] ?? '';
	if ((chosen.family === 'ge' && worse.includes('g')) || (chosen.family === 'experimental' && worse.includes('e'))) {
		// The reports are about every GE-Proton together, not about this build.
		return { level: 'warn', rest: `. ${chosen.version.length ? 'GE-Proton' : 'It'} works clearly less often in reports` };
	}

	const latest = input.latestStable ?? null;
	if (target.family === 'ge') {
		if (chosen.family !== 'stable') return { level: 'info', rest: '. Reports favour GE-Proton' };
		return unlessOlderWorks('. GE-Proton works clearly more often in reports', chosen, input);
	}
	if (target.family === 'experimental' || target.family === 'hotfix') {
		// Both are ahead of Stable and neither has a number to go by.
		if (chosen.family === 'experimental' || chosen.family === 'hotfix') return null;
		return chosen.family === 'stable' ? unlessOlderWorks(OLDER, chosen, input) : COMMUNITY_BUILD;
	}

	// A stable target: Valve's numbered pick, or whatever stable is newest today.
	if (!chosen.version.length) {
		return chosen.family === 'stable' ? null : chosen.family === 'ge' ? COMMUNITY_BUILD : { level: 'info', rest: ' instead' };
	}
	const numbered = target.version.length > 0;
	if (!numbered && latest === null) {
		return chosen.family === 'stable' ? { level: 'info', rest: '. Couldn’t tell which Proton is newest' } : COMMUNITY_BUILD;
	}
	const order = compareAge(chosen, numbered ? target : { family: 'stable', version: [latest as number] });
	if (order < 0) {
		return unlessOlderWorks(numbered ? OLDER : `, older than today’s Proton Stable (${latest})`, chosen, input);
	}
	if (chosen.family !== 'stable') return COMMUNITY_BUILD;
	return order > 0 ? { level: 'info', rest: ', newer than the recommended one' } : null;
}

/** What Steam runs the game with. Says how it compares only where the pick is a version and both are known. */
function usesLine(names: Proton | undefined, inUse: Input['inUse'], latest: number | null): string | null {
	if (!inUse) return null;
	if (!inUse.tool) return 'Steam uses no Proton';
	const own = parseTool(inUse.tool);
	const name = own.family === 'native' ? 'the Linux version' : inUse.name || inUse.tool;
	if (!names) return `Steam uses ${name}`;
	if (names.family !== own.family) return `Steam uses ${name} instead`;
	const today = names.family === 'stable' && !names.version.length;
	// Two names we can't read, or "Stable" beside a number when nobody told us which number is Stable today.
	if (names.family === 'custom' || (today && latest === null)) return `Steam uses ${name}`;
	return compareVersions(today ? [latest as number] : names.version, own.version) === 0 ? `Steam already uses ${name}` : `Steam uses ${name} instead`;
}

export function recommend(input: Input): Hint {
	const p = pick(input);
	const tooltip = [...p.why];
	const notes: Card['notes'] = [];
	const note = (text: string, warn = true) => {
		tooltip.push(text);
		notes.push({ text, warn });
	};

	const chosen = input.selected?.byUser ? parseTool(input.selected.tool) : null;
	const comparable = chosen && chosen.family !== 'custom' && chosen.family !== 'native';
	const found = p.proton && comparable ? compare(p.proton, chosen, input) : null;
	const silenced = found?.level === 'warn' && Boolean(input.quiet);
	const diff = silenced ? null : found;
	const difference = diff && chosen ? `You picked ${label(chosen)}${diff.rest}` : null;
	if (difference) {
		tooltip.unshift(difference);
		notes.push({ text: difference, warn: diff?.level === 'warn' });
	}
	if (silenced) note('Warnings are off for this game', false);

	const checked = Boolean(input.valve || input.native || input.community);
	// Valve's data has two parts, so a pick from one can stand beside an error in the other.
	if (checked && input.failed?.valve) note(input.valve ? 'Part of Valve’s data couldn’t be read' : 'Valve’s pick couldn’t be read');
	if (checked && input.failed?.reports) note('Reports couldn’t be read');

	const slow = p.runs && input.community ? slowdowns(input.community, input.gpu) : null;
	const isSlow = slow !== null && slow.share >= SLOW_FROM;
	if (slow && isSlow) note(slow.line);
	const counted = p.counts || isSlow || diff?.counts;
	if (counted) tooltip.push(sourceLine('ProtonDB reports', input.community, input.through));
	const card: Card = {
		title: p.text,
		...p.card,
		notes,
		uses: difference ? null : usesLine(p.names, input.inUse, input.latestStable ?? null),
		source: counted ? sourceLine('ProtonDB', input.community, input.through) : null,
	};

	// The row has no room for a second note, so with a difference slowdowns stay in the tooltip.
	const more = diff && chosen ? ` · you use ${label(chosen)}` : isSlow ? ' · slowdowns reported' : '';
	return { text: p.text + more, tooltip, card, level: diff?.level ?? 'none', silenced, slow: isSlow };
}
