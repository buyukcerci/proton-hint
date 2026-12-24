/** One address for everyone, so it says nothing about the person or their games. */
const ADDRESS = 'https://raw.githubusercontent.com/buyukcerci/proton-hint/main/data/summary.json';
const TIMEOUT_MS = 60_000;

/** Many times today's size. Millennium drops a backend that is sent more than 16 MB. */
const MAX_LENGTH = 4_000_000;

/**
 * Gets the newest report data and hands it to the backend, which checks and keeps it.
 * Called when the backend says it is time, at most once a week. A page never waits for it.
 */
export async function updateReports(): Promise<void> {
	let content = '';
	let problem = '';
	try {
		const answer = await fetch(ADDRESS, {
			// Asks GitHub whether the file changed instead of downloading it again.
			cache: 'no-cache',
			credentials: 'omit',
			referrerPolicy: 'no-referrer',
			signal: AbortSignal.timeout(TIMEOUT_MS),
		});
		if (!answer.ok) throw new Error(`GitHub answered ${answer.status}`);
		const text = await answer.text();
		if (text.length > MAX_LENGTH) throw new Error('the file is too large');
		content = text;
	} catch (error) {
		problem = String(error) || 'unknown';
	}
	try {
		await backend.save_reports(content, problem);
	} catch (error) {
		console.warn('proton-hint: can’t hand over the report data', error);
	}
}
