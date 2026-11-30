/** What a tool replies: text for the model, flagged when it reports a problem. */
export type ToolText = { text: string; isError?: boolean };

export const problem = (text: string): ToolText => ({ text, isError: true });
