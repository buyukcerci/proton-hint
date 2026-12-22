import { findClassModule, findModuleExport } from 'millennium';
import type { ComponentType, ReactNode } from 'react';
import type { RowClasses } from './placement';

/** The parts of Steam's own page this plugin touches, all of them undocumented. */
interface SteamWindow {
	MainWindowBrowserManager?: { m_lastLocation?: { pathname?: string } };
	SP_REACTDOM?: { createRoot(host: Element): Root };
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
	/** Who chose it, as a number only Steam explains. 250 has been seen for a choice made by hand. */
	priority: number;
}

const steam = window as unknown as SteamWindow;

/** The game whose library page is open. Shortcuts to games outside Steam don't count. */
export function openGame(): number | null {
	const match = steam.MainWindowBrowserManager?.m_lastLocation?.pathname?.match(/\/library\/app\/(\d+)/);
	const appId = match ? Number(match[1]) : 0;
	return appId > 0 && appId < 0x80000000 ? appId : null;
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

/** Steam's class names for the row. They change with every Steam build, so they are looked up by meaning. */
export function rowClasses(): RowClasses | null {
	classes ??= (findClassModule(m => typeof m.GameStatsSection === 'string' && typeof m.PlayBarLabel === 'string') as RowClasses | undefined) ?? null;
	return classes;
}

type TooltipProps = { toolTipContent: ReactNode; children: ReactNode };
let tooltip: ComponentType<TooltipProps> | null | undefined;

/** Steam's own tooltip, or null when this Steam build doesn't have it where we look. */
export function steamTooltip(): ComponentType<TooltipProps> | null {
	if (tooltip === undefined) {
		try {
			tooltip = (findModuleExport(e => {
				if (typeof e !== 'function') return false;
				const source = String(e);
				return source.includes('toolTipContent') && source.includes('tool-tip-source');
			}) as ComponentType<TooltipProps> | undefined) ?? null;
		} catch {
			tooltip = null;
		}
	}
	return tooltip;
}
