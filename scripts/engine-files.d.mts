/** Files to copy (or write) next to the pages that run the engine. */
export function engineFiles(): Array<{ relativeDest: string; absoluteSrc: string } | { relativeDest: string; contents: string }>;
