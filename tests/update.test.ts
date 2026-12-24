import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';
import { updateReports } from '../frontend/update';

const save_reports = mock(async (_content: string, _problem: string) => 'saved');
const github = spyOn(globalThis, 'fetch');
const answers = (answer: () => Promise<Response>) => github.mockImplementation(answer as never);

beforeEach(() => {
	save_reports.mockClear();
	github.mockReset();
	Object.assign(globalThis, { backend: { save_reports } });
});
afterEach(() => github.mockReset());

test('asks one address, the same for everyone, and says nothing else', async () => {
	answers(async () => new Response('{"v":3}'));
	await updateReports();
	expect(github).toHaveBeenCalledTimes(1);
	const [address, options] = github.mock.calls[0];
	expect(address).toBe('https://raw.githubusercontent.com/buyukcerci/proton-hint/main/data/summary.json');
	const { signal, ...rest } = options as RequestInit;
	expect(signal).toBeInstanceOf(AbortSignal);
	expect(rest).toEqual({ cache: 'no-cache', credentials: 'omit', referrerPolicy: 'no-referrer' });
	expect(save_reports.mock.calls).toEqual([['{"v":3}', '']]);
});

test.each([
	['offline', async () => { throw new TypeError('Failed to fetch'); }, 'TypeError: Failed to fetch'],
	['the file is gone', async () => new Response('404: Not Found', { status: 404 }), 'Error: GitHub answered 404'],
	['GitHub has trouble', async () => new Response('', { status: 503 }), 'Error: GitHub answered 503'],
	['too large for Millennium', async () => new Response('x'.repeat(4_000_001)), 'Error: the file is too large'],
	['the connection drops halfway', async () => new Response(new ReadableStream({
		start(stream) {
			stream.enqueue(new TextEncoder().encode('{"v":3,'));
			stream.error(new TypeError('network error'));
		},
	})), 'TypeError: network error'],
])('tells the backend why there is nothing: %s', async (_, answer, problem) => {
	answers(answer);
	await updateReports();
	expect(save_reports.mock.calls).toEqual([['', problem]]);
});

test('a backend that is gone is a line in the log, nothing more', async () => {
	const warn = spyOn(console, 'warn').mockImplementation(() => {});
	answers(async () => new Response('{"v":3}'));
	Object.assign(globalThis, { backend: { save_reports: async () => { throw new Error('plugin not running'); } } });
	await updateReports();
	expect(warn).toHaveBeenCalledTimes(1);
	warn.mockRestore();
});
