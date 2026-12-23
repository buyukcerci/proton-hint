import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

/** Like Steam's own (tooltip.js): a box around the children that gets every property the tooltip doesn't use itself. */
function SteamTooltip({ toolTipContent, children, ...box }: { toolTipContent: ReactNode; children: ReactNode }) {
	return <div className="tool-tip-source" {...box}><template>{toolTipContent}</template>{children}</div>;
}
const somethingElse = () => 'toolTipContent';

const page = new Window();
Object.assign(globalThis, { window: page });
mock.module('millennium', () => ({
	findClassModule: () => undefined,
	findModuleExport: (wanted: (e: unknown) => boolean) => [null, {}, somethingElse, SteamTooltip].find(wanted),
}));
// Needs its own copy of frontend/steam.ts, which keeps the tooltip it found: hence --isolate in package.json.
const { Entry } = await import('../frontend/entry');

// In Steam the box around the tooltip is what sits in the row, so the box has to give way, not the entry in it.
test('Steam’s tooltip box takes the width that is left', () => {
	page.document.body.innerHTML = renderToStaticMarkup(<Entry appId={10} classes={{ GameStat: 'gs' }} />);
	const box = page.document.body.firstElementChild as unknown as HTMLElement;
	expect(box.className).toBe('tool-tip-source');
	expect([box.style.flexGrow, box.style.flexShrink, box.style.flexBasis]).toEqual(['1', '1', '58px']);
	expect(box.style.maxWidth).toBe('max-content');
	const entry = box.querySelector<HTMLElement>('.proton-hint')!;
	expect(entry.style.flexBasis).toBe('');
	expect(entry.getAttribute('title')).toBeNull();
	expect(box.querySelector('template')!.innerHTML).toContain('Looking up this game');
});
