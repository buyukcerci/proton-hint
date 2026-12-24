import { Menu, MenuItem, showContextMenu } from 'millennium';

/** Millennium looks these up in Steam's code, so a Steam update can leave us without them. */
export const hasMenu = (): boolean => [showContextMenu, Menu, MenuItem].every(Boolean);

/** Steam's own menu, below an element. It closes by itself on a choice, a click elsewhere or Escape. */
export function openMenu(at: Element, choices: { text: string; act: () => void }[]): void {
	showContextMenu(
		<Menu label="proton-hint">
			{choices.map(({ text, act }) => <MenuItem key={text} onSelected={act}>{text}</MenuItem>)}
		</Menu>,
		at,
	);
}
