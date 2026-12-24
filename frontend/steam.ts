import { findClassModule, findModuleExport } from 'millennium';
import type { ComponentType, CSSProperties, ReactNode } from 'react';
import type { RowClasses } from './placement';

/** The parts of Steam's own page this plugin touches, all of them undocumented. */
interface SteamWindow {
	MainWindowBrowserManager?: { m_lastLocation?: { pathname?: string } };
	SP_REACTDOM?: { createRoot(host: Element): Root };
	appStore?: { GetAppOverviewByAppID?(appId: number): { BIsApplicationOrTool?(): boolean } | null | undefined };
	SteamClient?: {
		Apps?: { RegisterForAppDetails?(appId: number, callback: (details: AppDetails) => void): { unregister(): void } };
	};
}

export interface Root {
	render(node: ReactNode): void;
	unmount(): void;
}

interface AppDetails {
	strCompatToolName?: string;
	strCompatToolDisplayName?: string;
	nCompatToolPriority?: number;
}

/** What Steam runs a game with. */
export interface ToolInUse {
	tool: string;
	name: string;
	/** Who chose it, as a number only Steam explains. */
	priority: number;
}

/**
 * The priority of a Proton the person picked for this very game, seen on a real Steam. Its own
 * page words 75 the same way, but 75 has been seen on a game with nothing chosen: it is Steam's default.
 */
export const PICKED_BY_HAND = 250;

const steam = window as unknown as SteamWindow;

/** The game whose library page is open. Shortcuts to games outside Steam don't count. */
export function openGame(): number | null {
	const match = steam.MainWindowBrowserManager?.m_lastLocation?.pathname?.match(/\/library\/app\/(\d+)/);
	const appId = match ? Number(match[1]) : 0;
	return appId > 0 && appId < 0x80000000 ? appId : null;
}

/** Proton itself, the Linux runtimes and programs have a library page with a play bar too. */
export function isTool(appId: number): boolean {
	return steam.appStore?.GetAppOverviewByAppID?.(appId)?.BIsApplicationOrTool?.() ?? false;
}

export function createRoot(host: Element): Root | null {
	return steam.SP_REACTDOM?.createRoot(host) ?? null;
}

/** Calls back with the Proton a game uses, now and when it changes. Returns a function that stops it. */
export function watchTool(appId: number, callback: (tool: ToolInUse) => void): () => void {
	const registration = steam.SteamClient?.Apps?.RegisterForAppDetails?.(appId, details => {
		callback({
			tool: details.strCompatToolName ?? '',
			name: details.strCompatToolDisplayName ?? '',
			priority: details.nCompatToolPriority ?? 0,
		});
	});
	return () => registration?.unregister();
}

let classes: RowClasses | null = null;
let warned = false;

/**
 * Steam's class names for the row. They change with every Steam build, so they are looked up by meaning.
 * Null when they or Steam's React are missing, and then nothing can be drawn: say why in the log, once.
 */
export function rowClasses(): RowClasses | null {
	classes ??= (findClassModule(m => typeof m.GameStatsSection === 'string' && typeof m.PlayBarLabel === 'string') as RowClasses | undefined) ?? null;
	if (classes && steam.SP_REACTDOM) return classes;
	if (!warned) {
		warned = true;
		console.warn(`proton-hint: ${classes ? 'Steam’s React' : 'the play bar’s class names'} not found, so nothing is shown. Millennium may need an update for this Steam version.`);
	}
	return null;
}

/** Steam passes everything but the tooltip's own settings on to the box it puts around the children. */
type TooltipProps = { toolTipContent: ReactNode; children: ReactNode; style?: CSSProperties };
export interface Tooltip {
	Component: ComponentType<TooltipProps>;
	/** Shows the content as it is. The other kind puts it in Steam's light grey box, made for lines of text. */
	bare: boolean;
}
let tooltip: Tooltip | null | undefined;

const tooltipWhere = (wanted: (source: string) => boolean) => findModuleExport(e => {
	if (typeof e !== 'function') return false;
	const source = String(e);
	return source.includes('tool-tip-source') && wanted(source);
}) as Tooltip['Component'] | undefined;

/**
 * Steam's own tooltip, which knows when to open and where there is room. Steam has it with and without
 * a box around the content, and only the one with the box names toolTipContent in its code. Null when
 * this Steam build has neither where we look.
 */
export function steamTooltip(): Tooltip | null {
	if (tooltip === undefined) {
		try {
			const bare = tooltipWhere(source => source.includes('tooltipProps') && !source.includes('toolTipContent'));
			const Component = bare ?? tooltipWhere(source => source.includes('toolTipContent'));
			tooltip = Component ? { Component, bare: Boolean(bare) } : null;
		} catch {
			tooltip = null;
		}
	}
	return tooltip;
}
