export type RowClasses = Partial<Record<
	'GameStatsSection' | 'GameStat' | 'GameStatIcon' | 'GameStatRight' | 'PlayBarLabel' | 'PlayBarDetailLabel'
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

export function sectionsIn(doc: Document, classes: RowClasses): Element[] {
	return classes.GameStatsSection ? Array.from(doc.querySelectorAll(byClass(classes.GameStatsSection))) : [];
}
