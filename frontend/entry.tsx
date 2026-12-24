import { useEffect, useState, type CSSProperties } from 'react';
import { recommend, type Card, type GameSummary, type Gpu, type Hint } from '../shared/recommend';
import { PopupCard } from './card';
import type { RowClasses } from './placement';
import { steamTooltip, watchTool, type ToolInUse } from './steam';

/** Test builds add what Steam reports and how long the lookup took to the tooltip. */
const TEST_BUILD = true;

/** What backend/rpc_functions.lua answers. */
interface Game {
	valve?: { tool?: string; category: number; tested?: number };
	valveError?: string;
	/** The tool Valve ties the game to, whatever its compatibility test says. */
	listed?: string;
	reportsError?: string;
	community?: GameSummary;
	through?: string;
	gpu?: Gpu | 'none';
	timing?: string;
}

/** Valve's "Playable" and "Verified". Below these the pick says nothing about the game working. */
const WORKS_FROM = 2;

/** Steam may have been writing its records during the first look. */
const RETRY_MS = 3000;

const muted = 'rgba(255, 255, 255, 0.4)';

/** Our own drawing, so no Steam update can make it disappear. */
export const Icon = () => (
	<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke={muted} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M9 17.5c0-2.4-3.2-3.7-3.2-7.8a6.2 6.2 0 0 1 12.4 0c0 4.1-3.2 5.4-3.2 7.8z" fill={muted} stroke="none" />
		<path d="M9.8 21h4.4" />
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
		void look(appId).then(found => {
			if (!current) return;
			setGame(found);
			if (!found.valveError && !found.reportsError) return;
			// Once more and no further: this must never become polling.
			retry = setTimeout(() => void look(appId).then(again => { if (current) setGame(again); }), RETRY_MS);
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

function hintFor(game: Game, inUse: ToolInUse | null): Hint {
	try {
		return recommend({
			valve: valvePick(game),
			community: game.community,
			through: game.through,
			native: inUse?.tool.startsWith('steamlinuxruntime') ?? false,
			inUse,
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
	const hint = game && hintFor(game, inUse);

	const card = hint?.card ?? LOOKING;
	const lines = hint ? [...hint.tooltip] : [card.title];
	if (card.uses) lines.push(card.uses);
	lines.push('Click to open ProtonDB');
	const test: string[] = [];
	if (TEST_BUILD && game) {
		const errors = Array.from(new Set([game.valveError, game.reportsError])).filter(Boolean);
		test.push(
			`Test: tool "${inUse?.tool ?? '?'}", priority ${inUse?.priority ?? '?'}`,
			`Test: Valve "${game.valve?.tool ?? '-'}", category ${game.valve?.category ?? '-'}, listed "${game.listed ?? '-'}"${errors.map(e => `, ${e}`).join('')}`,
			`Test: ${game.gpu ?? '?'}, ${game.timing ?? '?'}`,
		);
	}

	// Steam's box, or the plain title when Steam's tooltip is missing, has room for lines only.
	const tooltip = steamTooltip();
	const content = tooltip?.bare ? <PopupCard card={card} test={test} /> : [...lines, ...test].map(line => <div key={line}>{line}</div>);
	const text = hint?.text ?? '…';
	const openPage = () => window.open(`steam://openurl_external/https://www.protondb.com/app/${appId}`);
	const body = (
		<div
			className={['proton-hint', classes.GameStat, classes.LastPlayed].filter(Boolean).join(' ')}
			style={{ cursor: 'pointer', ...(tooltip ? {} : FITS) }}
			title={tooltip ? undefined : [...lines, ...test].join('\n')}
			role="link"
			tabIndex={0}
			aria-label={[`Recommended Proton: ${text}`, ...lines].join('. ')}
			onClick={openPage}
			onKeyDown={event => { if (event.key === 'Enter') openPage(); }}
		>
			{/* Steam hides the other icons in a narrow window. This one stays, as it may be all there is room for. */}
			<div className={[classes.GameStatIconForced ?? classes.GameStatIcon, classes.PlaytimeIcon].filter(Boolean).join(' ')} style={{ flex: 'none' }}><Icon /></div>
			<div className={classes.GameStatRight} style={{ minWidth: 0 }}>
				<div className={classes.PlayBarLabel} style={ONE_LINE}>Recommended Proton</div>
				<div className={[classes.PlayBarDetailLabel, classes.LastPlayedInfo].filter(Boolean).join(' ')} style={ONE_LINE}>{text}</div>
			</div>
		</div>
	);
	return tooltip ? <tooltip.Component style={FITS} toolTipContent={content}>{body}</tooltip.Component> : body;
}
