import type { ReactNode } from 'react';

type Props = { toolTipContent: ReactNode; children: ReactNode };

/** As in Steam's tooltip.js: takes the tooltip's own settings out and leaves the rest for the box around the children. */
function split({ toolTipContent, children, ...divProps }: Props) {
	return { divProps, tooltipProps: { content: toolTipContent }, children };
}
/** The tooltip that shows its content as it is. The plugin tells the two apart by their code, so neither may be reworded. */
export function BareTooltip(props: Props) {
	const { divProps, tooltipProps, children } = split(props);
	return <div className="tool-tip-source" {...divProps}><template>{tooltipProps.content}</template>{children}</div>;
}
/** The one that puts the content in Steam's light grey box. */
export function BoxedTooltip(props: Props) {
	const { divProps, tooltipProps, children } = split({ ...props, toolTipContent: <div className="grey-box">{props.toolTipContent}</div> });
	return <div className="tool-tip-source" {...divProps}><template>{tooltipProps.content}</template>{children}</div>;
}
export const somethingElse = () => 'toolTipContent';
