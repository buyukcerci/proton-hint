export type RowClasses = Partial<Record<
	'InPage' | 'GameStatsSection' | 'GameStat' | 'GameStatIcon' | 'GameStatIconForced' | 'GameStatRight' | 'PlayBarLabel' | 'PlayBarDetailLabel'
	| 'LastPlayed' | 'LastPlayedInfo' | 'PlaytimeIcon' | 'StatusAndStats'
	| 'MiniAchievements' | 'AchievementProgressRow' | 'AchievementSVG' | 'AchievementCountLabel',
	string
>>;

const ACHIEVEMENTS = ['MiniAchievements', 'AchievementProgressRow', 'AchievementCountLabel', 'AchievementSVG'] as const;

const byClass = (name: string) => `.${name.trim().split(/\s+/).join('.')}`;

/** The whole achievements entry: the outermost element around it that isn't also around the other entries. */
function achievementsEntry(section: Element, classes: RowClasses): Element | null {
	const scope = (classes.StatusAndStats && section.closest(byClass(classes.StatusAndStats))) || section.parentElement;
	for (const key of ACHIEVEMENTS) {
		const name = classes[key];
		let node = name ? scope?.querySelector(byClass(name)) : null;
		if (!node || !scope) continue;
		while (node.parentElement && node.parentElement !== section && node.parentElement !== scope
			&& !node.parentElement.contains(section)) {
			node = node.parentElement;
		}
		return node;
	}
	return null;
}

/**
 * Puts our entry to the right of ACHIEVEMENTS, or at the end of the row for a game
 * without achievements. Steam can draw the achievements after us, so this is
 * called again on changes, and touches the page only when the place is wrong.
 */
export function place(host: Element, section: Element, classes: RowClasses): void {
	const achievements = achievementsEntry(section, classes);
	if (!achievements) {
		if (host.parentElement !== section) section.append(host);
		return;
	}
	const after = achievements.compareDocumentPosition(host) & 4 /* DOCUMENT_POSITION_FOLLOWING */;
	if (host.parentElement !== achievements.parentElement || !after) achievements.after(host);
}

/**
 * Hides our entry when it dropped to the row's second line, which Steam cuts off. It keeps
 * its place, so it comes back when there is room, but can't be reached with Tab: that would
 * scroll the row to it and push Steam's own entries out of sight.
 *
 * Only where the entry starts tells the line, not where its middle is. For a game with cloud
 * saves Steam keeps its other cloud states hidden below the current one. That makes the first
 * line, and with it every entry on it, twice as tall as the part of the row people see.
 */
export function hideIfCutOff(host: HTMLElement, section: Element, classes: RowClasses): void {
	const entry = host.firstElementChild?.getBoundingClientRect();
	const shown = ((classes.StatusAndStats && section.closest(byClass(classes.StatusAndStats))) || section).getBoundingClientRect();
	const cutOff = entry !== undefined && entry.top > (shown.top + shown.bottom) / 2;
	host.style.visibility = cutOff ? 'hidden' : '';
}

/**
 * The rows to fill. Steam draws two play bars on a game page: the one people see, and
 * a bar at the top that shows the game's name once the page is scrolled. The second
 * has the same row in it, invisible but still under the mouse, so it is left alone.
 */
export function sectionsIn(doc: Document, classes: RowClasses): Element[] {
	if (!classes.GameStatsSection) return [];
	const all = Array.from(doc.querySelectorAll(byClass(classes.GameStatsSection)));
	const inPage = classes.InPage;
	return inPage ? all.filter(section => section.closest(byClass(inPage))) : all;
}
