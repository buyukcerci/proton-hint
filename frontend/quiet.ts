import { pluginConfig } from 'millennium';
import { useEffect, useState } from 'react';

/** Kept in Millennium's own settings file, so a restart or a new version of the plugin changes nothing. */
const KEY = 'no_warning_for';

const isAppId = (id: unknown): id is number => typeof id === 'number';

async function load(): Promise<number[]> {
	const saved = await pluginConfig.get<unknown>(KEY);
	return Array.isArray(saved) ? saved.filter(isAppId) : [];
}

// Asked for once. Every later game page finds the answer here.
let games: Promise<number[]> | undefined;

async function isQuiet(appId: number): Promise<boolean> {
	games ??= load();
	try {
		return (await games).includes(appId);
	} catch (error) {
		// Ask again on the next page. Until then a warning too many is better than one too few.
		games = undefined;
		console.warn('proton-hint: can’t read the games without a warning', error);
		return false;
	}
}

async function save(appId: number, quiet: boolean): Promise<void> {
	// Read again first: saving on top of a list that couldn't be read would lose the other games.
	const others = (await load()).filter(id => id !== appId);
	const next = quiet ? [...others, appId] : others;
	await pluginConfig.set(KEY, next as never);
	games = Promise.resolve(next);
}

/**
 * Whether the person switched the warning off for a game, and how to change that. Null until it is
 * known. The answer changes only once it is saved, so what the page shows is what a restart keeps.
 */
export function useQuiet(appId: number): [boolean | null, (quiet: boolean) => void] {
	const [quiet, setQuiet] = useState<boolean | null>(null);
	useEffect(() => {
		let current = true;
		void isQuiet(appId).then(answer => { if (current) setQuiet(answer); });
		return () => { current = false; };
	}, [appId]);
	const change = (next: boolean) => void save(appId, next).then(
		() => setQuiet(next),
		(error: unknown) => console.warn('proton-hint: can’t save the games without a warning', error),
	);
	return [quiet, change];
}
