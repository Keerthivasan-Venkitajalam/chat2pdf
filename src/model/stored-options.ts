import { isLook } from './looks';
import { PAPERS } from './page';
import { normaliseReading } from './reading';
import { DEFAULT_OPTIONS, type ExportOptions, type Format } from './types';

export const FORMATS: Format[] = ['pdf', 'docx', 'html', 'markdown', 'json', 'txt'];

/**
 * Export settings as the popup saved them (`storage.local.options`), with defaults
 * for anything missing or from an older version. A message selection is never
 * carried over: it belongs to one chat. Neither is the language, which follows the browser.
 */
export function storedOptions(raw: unknown): ExportOptions {
  const stored = (raw ?? {}) as Partial<ExportOptions>;
  const format = FORMATS.includes(stored.format as Format) ? stored.format! : DEFAULT_OPTIONS.format;
  return {
    ...DEFAULT_OPTIONS,
    ...stored,
    format,
    look: isLook(stored.look) ? stored.look : DEFAULT_OPTIONS.look,
    paper: stored.paper && Object.hasOwn(PAPERS, stored.paper) ? stored.paper : DEFAULT_OPTIONS.paper,
    messageIds: undefined,
    clipboard: undefined,
    locale: undefined,
    reading: normaliseReading(stored.reading),
  };
}
