import { useEffect, useState, type CSSProperties } from 'react';
import { parseTool } from '../shared/proton';
import { recommend, type Card, type GameSummary, type Gpu, type Hint } from '../shared/recommend';
import { PopupCard, Warning } from './card';
import { hasMenu, openMenu } from './menu';
import type { RowClasses } from './placement';
import { useQuiet } from './quiet';
import { PICKED_BY_HAND, steamTooltip, watchTool, type ToolInUse } from './steam';
import { updateReports } from './update';

/** Test builds add what Steam reports and how long the lookup took to the tooltip. */
const TEST_BUILD = true;

/** What backend/rpc_functions.lua answers. */
interface Game {
	valve?: { tool?: string; category: number; tested?: number };
	valveError?: string;
	/** The tool Valve ties the game to, whatever its compatibility test says. */
	listed?: string;
	/** The numbered Proton that is Proton Stable today, "proton_11". */
	stable?: string;
	reportsError?: string;
	community?: GameSummary;
	through?: string;
	gpu?: Gpu | 'none';
	timing?: string;
	/** Time for the weekly question whether there is newer report data. */
	askGitHub?: boolean;
	/** Where the report data came from, for test builds. */
	origin?: string;
}

/** Valve's "Playable" and "Verified". Below these the pick says nothing about the game working. */
const WORKS_FROM = 2;

/** Steam may have been writing its records during the first look. */
const RETRY_MS = 3000;

/**
 * A firefly, our own drawing, so no Steam update can make it disappear. This is the small
 * version of assets/logo.svg: the lamp has rays and the wings are fainter, which keeps it
 * from looking like a bug symbol at 24 px. The strength is set once, on the whole drawing,
 * because see-through shapes would show where they overlap.
 */
export const Icon = () => (
	<svg viewBox="0 0 24 24" width="24" height="24" fill="#fff" opacity="0.4" aria-hidden="true">
		<path d="M9 1.5c.4 1.3 1 2 1.9 2.4M15 1.5c-.4 1.3-1 2-1.9 2.4" fill="none" stroke="#fff" strokeWidth="1.5" strokeLinecap="round" />
		<path d="M9 6.2a3 3 0 0 1 6 0z" />
		<path d="M10.8 7.7C8 7.7 3.2 8.9 1.7 12.3c-.5 1.2.5 2.2 1.8 1.9 3.7-.9 6.9-3.2 7.3-6.5zM13.2 7.7c2.8 0 7.6 1.2 9.1 4.6.5 1.2-.5 2.2-1.8 1.9-3.7-.9-6.9-3.2-7.3-6.5z" opacity="0.6" />
		<path d="M12 10.2c2.1 1.5 3.4 3.3 3.4 5.4a3.4 3.4 0 0 1-6.8 0c0-2.1 1.3-3.9 3.4-5.4z" />
		<path d="M12 21.3v1.2M6.9 18.9l-1.3 1M17.1 18.9l1.3 1" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" />
	</svg>
);

/**
 * The row wraps and Steam cuts off its second line, so an entry that doesn't fit is gone
 * altogether. Ours therefore starts at the width of its icon, grows to what the text
 * needs and shortens the text when there is less. Without room for the icon it is hidden,
 * see hideIfCutOff.
 */
const ICON_WIDTH = 58;
const FITS: CSSProperties = { flex: `1 1 ${ICON_WIDTH}px`, minWidth: 0, maxWidth: 'max-content' };
const ONE_LINE: CSSProperties = { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' };
/** In front of the text, without making the line taller. */
const SIGN: CSSProperties = { display: 'inline', margin: '0 5px 0 0', verticalAlign: 'text-bottom' };

/** Millennium hands over JSON text from the backend already parsed. Text is accepted too. */
function readReply(reply: unknown): Game {
	const value: unknown = typeof reply === 'string' ? JSON.parse(reply) : reply;
	if (typeof value !== 'object' || value === null) throw new Error('empty reply');
	return value;
}

const look = (appId: number): Promise<Game> => backend.get_game(appId)
	.then(readReply)
	.catch((error: unknown): Game => ({ valveError: String(error), reportsError: String(error) }));

function useGame(appId: number): Game | null {
	const [game, setGame] = useState<Game | null>(null);
	useEffect(() => {
		let current = true;
		let retry: ReturnType<typeof setTimeout> | undefined;
		const show = async () => {
			const found = await look(appId);
			if (current) setGame(found);
			return found;
		};
		const first = async () => {
			const found = await show();
			// Also when the page is gone by now: the backend won't ask for it again today.
			if (found.askGitHub) void updateReports().then(() => { if (current) void show(); });
			return found;
		};
		void first().then(found => {
			if (!current || (!found.valveError && !found.reportsError)) return;
			// Once more and no further: this must never become polling.
			retry = setTimeout(() => void first(), RETRY_MS);
		});
		return () => {
			current = false;
			clearTimeout(retry);
		};
	}, [appId]);
	return game;
}

function useTool(appId: number): ToolInUse | null {
	const [tool, setTool] = useState<ToolInUse | null>(null);
	useEffect(() => watchTool(appId, next => {
		// Steam calls back for every change to the game, download progress included.
		setTool(old => (old && old.tool === next.tool && old.name === next.name && old.priority === next.priority ? old : next));
	}), [appId]);
	return tool;
}

/** Valve's list is what Steam goes by, so it comes before the compatibility test. */
function valvePick({ listed, valve }: Game): { tool: string; tested?: number } | null {
	if (listed) return { tool: listed };
	return valve?.tool && valve.category >= WORKS_FROM ? { tool: valve.tool, tested: valve.tested } : null;
}

function hintFor(game: Game, inUse: ToolInUse | null, quiet: boolean | null): Hint {
	try {
		return recommend({
			valve: valvePick(game),
			community: game.community,
			through: game.through,
			native: inUse?.tool.startsWith('steamlinuxruntime') ?? false,
			inUse,
			// Not before it is known whether a warning may show, or it would flash up and go.
			selected: inUse && quiet !== null ? { tool: inUse.tool, byUser: inUse.priority === PICKED_BY_HAND } : null,
			quiet: quiet ?? false,
			latestStable: game.stable ? parseTool(game.stable).version[0] : null,
			gpu: game.gpu === 'none' ? null : game.gpu,
			failed: { valve: Boolean(game.valveError), reports: Boolean(game.reportsError) },
		});
	} catch (error) {
		console.warn('proton-hint: can’t read the answer for this game', error);
		return recommend({ inUse, failed: { valve: true, reports: true } });
	}
}

const LOOKING: Card = { tone: 'unknown', title: 'Looking up this game', why: 'One moment', score: null, beside: null, notes: [], uses: null, source: null };

export function Entry({ appId, classes }: { appId: number; classes: RowClasses }) {
	const game = useGame(appId);
	const inUse = useTool(appId);
	const [quiet, setQuiet] = useQuiet(appId);
	const hint = game && hintFor(game, inUse, quiet);

	const openPage = () => window.open(`steam://openurl_external/https://www.protondb.com/app/${appId}`);
	// Straight to the page, as long as there is nothing else to choose.
	const choices = hint && (hint.level === 'warn' || hint.silenced) && hasMenu() ? [
		{ text: 'Open ProtonDB', act: openPage },
		{ text: hint.silenced ? 'Warn about this game again' : 'Don’t warn for this game', act: () => setQuiet(!hint.silenced) },
	] : null;
	const act = (event: { currentTarget: Element }) => (choices ? openMenu(event.currentTarget, choices) : void openPage());

	const card = hint?.card ?? LOOKING;
	const lines = hint ? [...hint.tooltip] : [card.title];
	if (card.uses) lines.push(card.uses);
	lines.push(choices ? 'Click for options' : 'Click to open ProtonDB');
	const test: string[] = [];
	if (TEST_BUILD && game) {
		const errors = Array.from(new Set([game.valveError, game.reportsError])).filter(Boolean);
		test.push(
			`Test: tool "${inUse?.tool ?? '?'}", priority ${inUse?.priority ?? '?'}`,
			`Test: Valve "${game.valve?.tool ?? '-'}", category ${game.valve?.category ?? '-'}, listed "${game.listed ?? '-'}", stable "${game.stable ?? '-'}"${errors.map(e => `, ${e}`).join('')}`,
			`Test: ${game.gpu ?? '?'}, ${game.timing ?? '?'}`,
			`Test: report data ${game.origin ?? '?'}`,
		);
	}

	// Steam's box, or the plain title when Steam's tooltip is missing, has room for lines only.
	const tooltip = steamTooltip();
	const action = choices ? 'Click for options' : card.source ? 'Click to open' : 'Click to open ProtonDB';
	const content = tooltip?.bare ? <PopupCard card={card} action={action} test={test} /> : [...lines, ...test].map(line => <div key={line}>{line}</div>);
	const text = hint?.text ?? '…';
	const warns = hint?.level === 'warn';
	const body = (
		<div
			className={['proton-hint', classes.GameStat, classes.LastPlayed].filter(Boolean).join(' ')}
			style={{ cursor: 'pointer', ...(tooltip ? {} : FITS) }}
			title={tooltip ? undefined : [...lines, ...test].join('\n')}
			role={choices ? 'button' : 'link'}
			aria-haspopup={choices ? 'menu' : undefined}
			tabIndex={0}
			aria-label={[`${warns ? 'Warning. ' : ''}Recommended Proton: ${text}`, ...lines].join('. ')}
			onClick={act}
			onKeyDown={event => { if (event.key === 'Enter') act(event); }}
		>
			{/* Steam hides the other icons in a narrow window. This one stays, as it may be all there is room for. */}
			<div className={[classes.GameStatIconForced ?? classes.GameStatIcon, classes.PlaytimeIcon].filter(Boolean).join(' ')} style={{ flex: 'none' }}><Icon /></div>
			<div className={classes.GameStatRight} style={{ minWidth: 0 }}>
				<div className={classes.PlayBarLabel} style={ONE_LINE}>Recommended Proton</div>
				<div className={[classes.PlayBarDetailLabel, classes.LastPlayedInfo].filter(Boolean).join(' ')} style={ONE_LINE}>{warns && <Warning size={13} style={SIGN} />}{text}</div>
			</div>
		</div>
	);
	return tooltip ? <tooltip.Component style={FITS} toolTipContent={content}>{body}</tooltip.Component> : body;
}
