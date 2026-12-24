import { expect, mock, test } from 'bun:test';
import { Window } from 'happy-dom';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoxedTooltip, somethingElse } from './steam-tooltip';

const page = new Window();
Object.assign(globalThis, { window: page });
mock.module('millennium', () => ({
	findClassModule: () => undefined,
	findModuleExport: (wanted: (e: unknown) => boolean) => [null, {}, somethingElse, BoxedTooltip].find(wanted),
}));
const { Entry } = await import('../frontend/entry');

test('without Steam’s boxless tooltip its grey box gets plain lines, not a card in a frame', () => {
	page.document.body.innerHTML = renderToStaticMarkup(<Entry appId={10} classes={{ GameStat: 'gs' }} />);
	const box = page.document.body.querySelector('template')!;
	expect(box.innerHTML).toContain('<div class="grey-box"><div>Looking up this game</div><div>Click to open ProtonDB</div></div>');
	expect(box.innerHTML).not.toContain('proton-hint-card');
});
