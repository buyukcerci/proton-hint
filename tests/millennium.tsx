import { mock } from 'bun:test';
import type { ReactElement, ReactNode } from 'react';

/** Millennium's settings file, as far as this plugin sees it. What is saved goes through JSON there. */
export const settings = {
	file: {} as Record<string, unknown>,
	/** Makes the next calls fail, as when Millennium's own process is gone. */
	broken: false,
};
export const pluginConfig = {
	get: mock(async (key: string): Promise<unknown> => {
		if (settings.broken) throw new Error('no answer');
		return JSON.parse(JSON.stringify(settings.file[key] ?? null));
	}),
	set: mock(async (key: string, value: unknown) => {
		if (settings.broken) throw new Error('no answer');
		settings.file[key] = JSON.parse(JSON.stringify(value));
	}),
};

export const Menu = ({ children }: { label: string; children?: ReactNode }) => <>{children}</>;
export const MenuItem = ({ children }: { onSelected?(): void; children?: ReactNode }) => <div>{children}</div>;
/** Steam draws the menu in a place of its own. Here it is only kept, with the element it was opened at. */
export const showContextMenu = mock((_menu: ReactElement<{ children: ReactElement<{ onSelected(): void; children: string }>[] }>, _at: Element) => {});

/** The texts in the menu opened last, and a way to choose one. */
export const menu = {
	texts: () => showContextMenu.mock.lastCall![0].props.children.map(item => item.props.children),
	choose: (text: string) => showContextMenu.mock.lastCall![0].props.children.find(item => item.props.children === text)!.props.onSelected(),
};
