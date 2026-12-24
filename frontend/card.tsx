import type { CSSProperties, ReactNode } from 'react';
import type { Card } from '../shared/recommend';

/** Steam's own greys, green and yellow. The red is lighter than Steam's, to be readable on the dark ground. */
const GROUND = '#23262e';
const TEXT = '#dcdedf';
const SOFT = '#a3aab2';
const TONES = { good: '#59bf40', mixed: '#ffc82c', bad: '#f0705a', unknown: '#b8bcbf' };

/** Everything the page around it could pass down is set here, as Steam puts the popup inside the play bar. */
const BOX: CSSProperties = {
	boxSizing: 'border-box',
	width: 300,
	padding: '12px 14px 10px',
	color: TEXT,
	background: GROUND,
	border: '1px solid #4a525f',
	borderRadius: 2,
	boxShadow: '0 0 14px rgba(0, 0, 0, 0.65)',
	fontFamily: '"Motiva Sans", "Motiva Sans fallback", Arial, Helvetica, sans-serif',
	fontSize: 13,
	fontWeight: 400,
	lineHeight: 1.45,
	overflowWrap: 'anywhere',
};
const RULE: CSSProperties = { marginTop: 8, paddingTop: 6, borderTop: '1px solid rgba(255, 255, 255, 0.11)', color: SOFT, fontSize: 11.5 };
const ROW: CSSProperties = { display: 'flex', alignItems: 'flex-start', gap: 7, marginTop: 8 };

const Mark = ({ size = 15, color = TONES.unknown, style, children }: { size?: number; color?: string; style?: CSSProperties; children: ReactNode }) => (
	<svg viewBox="0 0 16 16" width={size} height={size} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" style={{ flex: 'none', marginTop: 2, ...style }} aria-hidden="true">{children}</svg>
);

/** A shape of its own for every tone, so that nobody depends on the colour. */
const SHAPES = { good: 'm4.8 8.2 2.3 2.3 4.2-4.6', mixed: 'M4.4 9c1.2-2.2 2.4-2.2 3.6-1s2.4 1.2 3.6-1', bad: 'm5.3 5.3 5.4 5.4m0-5.4-5.4 5.4' };

const ToneMark = ({ tone }: { tone: Card['tone'] }) => (
	<Mark size={18} color={TONES[tone]}>
		{tone === 'unknown'
			? <><circle cx="8" cy="8" r="6.2" /><path d="M6 6.4a2 2 0 1 1 2.6 1.9c-.5.2-.6.5-.6 1.1M8 11.4v.4" /></>
			: <><circle cx="8" cy="8" r="7" fill={TONES[tone]} stroke="none" /><path d={SHAPES[tone]} stroke={GROUND} strokeWidth="1.8" /></>}
	</Mark>
);

function Score({ score: { yes, of, says }, tone }: { score: NonNullable<Card['score']>; tone: Card['tone'] }) {
	const share = `${Math.round((100 * yes) / of)}%`;
	return (
		<>
			<div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 9 }}>
				<div style={{ flex: 'none', color: '#fff', fontSize: 30, fontWeight: 700, lineHeight: 1 }}>{share}</div>
				<div style={{ lineHeight: 1.3 }}><div>{says}</div><div>{yes} of {of} reports</div></div>
			</div>
			<div style={{ height: 5, marginTop: 8, borderRadius: 1, background: 'rgba(255, 255, 255, 0.12)' }}>
				<div style={{ width: share, minWidth: 2, height: '100%', borderRadius: 1, background: TONES[tone] }} />
			</div>
		</>
	);
}

/** A yellow warning triangle, drawn here because not every font has the sign. */
export const Warning = ({ size, style }: { size?: number; style?: CSSProperties }) => (
	<Mark size={size} color={TONES.mixed} style={style}><path d="M8 1.6 15 14H1z" /><path d="M8 6v4M8 11.4v1.2" /></Mark>
);

/** The popup: the answer first, then how sure it is, then what else to know. `action` is what a click does. */
export function PopupCard({ card, action, test }: { card: Card; action: string; test: string[] }) {
	return (
		<div className="proton-hint-card" style={BOX}>
			<div style={{ display: 'flex', alignItems: 'flex-start', gap: 8, color: '#fff', fontSize: 16, fontWeight: 700, lineHeight: 1.3 }}>
				<ToneMark tone={card.tone} /><div>{card.title}</div>
			</div>
			<div style={{ color: SOFT }}>{card.why}</div>
			{card.score && <Score score={card.score} tone={card.tone} />}
			{card.beside && <div style={{ marginTop: 6, color: card.score ? SOFT : TEXT }}>{card.beside.replace(/ (?=\d)/g, '\u00a0')}</div>}
			{card.notes.map(({ text, warn }) => (
				<div key={text} style={ROW}>
					{warn
						? <Warning />
						: <Mark><circle cx="8" cy="8" r="6.2" /><path d="M8 7v4.4M8 4.4v1.2" /></Mark>}
					<div>{text.replace(/\(.*\)/, count => count.replaceAll(' ', '\u00a0'))}</div>
				</div>
			))}
			{card.uses && <div style={ROW}><Mark><path d="M2 5.5h11M10 2.5l3 3-3 3M14 10.5H3M6 7.5l-3 3 3 3" /></Mark><div>{card.uses}</div></div>}
			<div style={{ ...RULE, display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', columnGap: 10 }}>
				{card.source && <div>{card.source}</div>}
				<div>{action}</div>
			</div>
			{test.length > 0 && <div style={RULE}>{test.map(line => <div key={line}>{line}</div>)}</div>}
		</div>
	);
}
