import { normaliseReading } from './reading';
import { DEFAULT_OPTIONS, type ExportOptions, type Format } from './types';

export const FORMATS: Format[] = ['pdf', 'docx', 'html', 'markdown', 'json', 'txt'];

/**
 * Export settings as the popup saved them (`storage.local.options`), with defaults
 * for anything missing or from an older version. A message selection is never
 * carried over: it belongs to one chat.
 */
export function storedOptions(raw: unknown): ExportOptions {
  const stored = (raw ?? {}) as Partial<ExportOptions>;
  const format = FORMATS.includes(stored.format as Format) ? stored.format! : DEFAULT_OPTIONS.format;
  return { ...DEFAULT_OPTIONS, ...stored, format, messageIds: undefined, clipboard: undefined, reading: normaliseReading(stored.reading) };
}
