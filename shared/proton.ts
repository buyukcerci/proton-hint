/** What a Steam compatibility tool name stands for. */
export type Family = 'stable' | 'experimental' | 'hotfix' | 'ge' | 'native' | 'custom';

export interface Proton {
	family: Family;
	/** Version as numbers, [10, 34] for GE-Proton10-34. Empty when the name carries none. */
	version: number[];
}

/**
 * Reads Steam's internal tool names (proton_9, proton_63, proton_experimental),
 * Valve's per-game picks (proton-stable) and GE builds (GE-Proton10-34).
 * Anything else, proton-cachyos included, is a custom build we can't compare.
 */
export function parseTool(name: string): Proton {
	const n = name.trim().toLowerCase();
	if (n === 'native' || /^steamlinuxruntime/.test(n)) return { family: 'native', version: [] };
	if (/^proton[-_ ]experimental$/.test(n)) return { family: 'experimental', version: [] };
	if (/^proton[-_ ]hotfix$/.test(n)) return { family: 'hotfix', version: [] };
	if (/^proton[-_ ]stable$/.test(n)) return { family: 'stable', version: [] };

	const ge = n.match(/^ge-proton(\d+)-(\d+)/);
	if (ge) return { family: 'ge', version: [Number(ge[1]), Number(ge[2])] };

	// Steam writes 6.3 and 5.13 as proton_63 and proton_513, but 10 as proton_10.
	const old = n.match(/^proton_(\d)(\d{1,2})$/);
	if (old && Number(old[1]) >= 3) return { family: 'stable', version: [Number(old[1]), Number(old[2])] };
	const stable = n.match(/^proton[-_ ]v?(\d{1,2})(?:\.(\d+))?(?:-(\d+))?$/);
	if (stable) {
		return { family: 'stable', version: stable.slice(1).filter(p => p !== undefined).map(Number) };
	}
	return { family: 'custom', version: [] };
}

export function label(p: Proton): string {
	const [major, minor] = p.version;
	switch (p.family) {
		case 'experimental': return 'Experimental';
		case 'hotfix': return 'Hotfix';
		case 'native': return 'Native';
		case 'ge': return major === undefined ? 'GE-Proton' : `GE-Proton${major}-${minor}`;
		case 'stable': return major === undefined ? 'Stable' : `${major}.${minor ?? 0}`;
		case 'custom': return 'Custom';
	}
}

/** Negative when a is older. Compares only the parts both versions have. */
export function compareVersions(a: number[], b: number[]): number {
	for (let i = 0; i < Math.min(a.length, b.length); i++) {
		if (a[i] !== b[i]) return a[i] - b[i];
	}
	return 0;
}
