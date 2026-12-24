/** What a Steam compatibility tool name stands for. */
export type Family = 'stable' | 'experimental' | 'hotfix' | 'ge' | 'native' | 'custom';

export interface Proton {
	family: Family;
	/** Version as numbers, [10, 0, 3] for proton-10.0-3 and [10, 34] for GE-Proton10-34. Empty when the name carries none. */
	version: number[];
}

/** After the number: proton-10.0-3, also as proton-10.0-3RC, proton-8.0-4c or proton-11.0-beta. */
const STABLE = /^proton[-_ ]v?(\d{1,2})(?:\.(\d+))?(?:-(\d+)(?:-?(?:rc|beta)\d*|[a-z])?|-(?:rc|beta)\d*)?$/;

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
	// ProtonPlus installs a GE-Proton that updates itself under this name.
	if (n === 'proton-ge latest') return { family: 'ge', version: [] };

	// Steam writes 6.3 and 5.13 as proton_63 and proton_513, but 10 as proton_10.
	const old = n.match(/^proton_(\d)(\d{1,2})$/);
	if (old && Number(old[1]) >= 3) return { family: 'stable', version: [Number(old[1]), Number(old[2])] };
	const stable = n.match(STABLE);
	if (stable) {
		const [, major, minor = '0', build] = stable;
		return { family: 'stable', version: [major, minor, ...(build ? [build] : [])].map(Number) };
	}
	return { family: 'custom', version: [] };
}

/** The full name, so that nobody has to know that Stable and Experimental are Protons. */
export function label(p: Proton): string {
	const [major, minor] = p.version;
	switch (p.family) {
		case 'experimental': return 'Proton Experimental';
		case 'hotfix': return 'Proton Hotfix';
		case 'native': return 'Native';
		case 'ge': return major === undefined ? 'GE-Proton' : `GE-Proton${major}-${minor}`;
		case 'stable': return major === undefined ? 'Proton Stable' : `Proton ${major}.${minor ?? 0}`;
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

/**
 * Negative when a is older. Only the first number means the same everywhere: the
 * 34 in GE-Proton10-34 counts GE's builds, the 0 in 10.0 is Valve's minor version.
 */
export function compareAge(a: Proton, b: Proton): number {
	return a.family === b.family ? compareVersions(a.version, b.version) : compareVersions(a.version.slice(0, 1), b.version.slice(0, 1));
}
