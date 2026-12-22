import { useEffect, useState } from 'react';
import { recommend, type GameSummary, type Gpu } from '../shared/recommend';
import type { RowClasses } from './placement';
import { steamTooltip, watchTool, type ToolInUse } from './steam';

/** Test builds add what Steam reports and how long the lookup took to the tooltip. */
const TEST_BUILD = true;

/** What backend/rpc_functions.lua answers. */
interface Game {
	valve?: { tool?: string; category: number; tested?: number };
	valveError?: string;
	reportsError?: string;
	community?: GameSummary;
	gpu?: Gpu | 'none';
	timing?: string;
}

/** Valve's "Playable" and "Verified". Below these the pick says nothing about the game working. */
const WORKS_FROM = 2;

const muted = 'rgba(255, 255, 255, 0.4)';

/** Our own drawing, so no Steam update can make it disappear. */
const Icon = () => (
	<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke={muted} strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
		<path d="M9 17.5c0-2.4-3.2-3.7-3.2-7.8a6.2 6.2 0 0 1 12.4 0c0 4.1-3.2 5.4-3.2 7.8z" fill={muted} stroke="none" />
		<path d="M9.8 21h4.4" />
	</svg>
);

/** Millennium hands over JSON text from the backend already parsed. Text is accepted too. */
function readReply(reply: unknown): Game {
	const value: unknown = typeof reply === 'string' ? JSON.parse(reply) : reply;
	if (typeof value !== 'object' || value === null) throw new Error('empty reply');
	return value;
}

function useGame(appId: number): Game | null {
	const [game, setGame] = useState<Game | null>(null);
	useEffect(() => {
		let current = true;
		backend.get_game(appId)
			.then(readReply)
			.catch((error: unknown): Game => ({ valveError: String(error), reportsError: String(error) }))
			.then((found: Game) => { if (current) setGame(found); });
		return () => { current = false; };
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

export function Entry({ appId, classes }: { appId: number; classes: RowClasses }) {
	const game = useGame(appId);
	const inUse = useTool(appId);

	const valve = game?.valve;
	const hint = game && recommend({
		valve: valve?.tool && valve.category >= WORKS_FROM ? { tool: valve.tool, tested: valve.tested } : null,
		community: game.community,
		gpu: game.gpu === 'none' ? null : game.gpu,
		failed: { valve: Boolean(game.valveError), reports: Boolean(game.reportsError) },
	});

	const lines = hint ? [...hint.tooltip] : ['Looking up this game'];
	if (inUse) lines.push(`Steam uses: ${inUse.name || inUse.tool || 'no Proton'}`);
	if (TEST_BUILD && game) {
		lines.push(
			`Test: tool "${inUse?.tool ?? '?'}", priority ${inUse?.priority ?? '?'}`,
			`Test: Valve "${valve?.tool ?? '-'}", category ${valve?.category ?? '-'}${game.valveError ? `, ${game.valveError}` : ''}${game.reportsError && game.reportsError !== game.valveError ? `, ${game.reportsError}` : ''}`,
			`Test: ${game.gpu ?? '?'}, ${game.timing ?? '?'}`,
		);
	}

	const Tooltip = steamTooltip();
	const body = (
		<div
			className={['proton-hint', classes.GameStat, classes.LastPlayed].filter(Boolean).join(' ')}
			style={{ cursor: 'pointer' }}
			title={Tooltip ? undefined : lines.join('\n')}
			onClick={() => window.open(`steam://openurl_external/https://www.protondb.com/app/${appId}`)}
		>
			<div className={[classes.GameStatIcon, classes.PlaytimeIcon].filter(Boolean).join(' ')}><Icon /></div>
			<div className={classes.GameStatRight}>
				<div className={classes.PlayBarLabel}>Recommended Proton</div>
				<div className={[classes.PlayBarDetailLabel, classes.LastPlayedInfo].filter(Boolean).join(' ')}>{hint?.text ?? '…'}</div>
			</div>
		</div>
	);
	return Tooltip ? <Tooltip toolTipContent={lines.map(line => <div key={line}>{line}</div>)}>{body}</Tooltip> : body;
}
