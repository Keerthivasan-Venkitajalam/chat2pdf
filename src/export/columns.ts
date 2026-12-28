import { visualLength } from '../model/filter';

/**
 * Column widths in characters for a table too wide for the page, shared out as browsers do: each
 * column gets its longest word, and what is left goes to the columns with the most text. `widths` is
 * missing for a table that fits, which takes its natural size; `tight` means that not even the
 * longest words fit side by side.
 */
export function columnWidths(cells: string[][], room: number): { widths?: number[]; tight?: boolean } {
  const cols = cells[0]?.length ?? 0;
  // The header row is bold, so wider.
  const column = (i: number, measure: (cell: string) => number) => Math.max(1, ...cells.map((r, row) => measure(r[i]) * (row ? 1 : 1.15)));
  const widest = Array.from({ length: cols }, (_, i) => Math.min(120, column(i, visualLength)));
  const sum = (list: number[]) => list.reduce((a, b) => a + b, 0);
  if (sum(widest) <= room) return {};
  const least = Array.from({ length: cols }, (_, i) =>
    Math.min(
      16,
      column(i, (cell) => Math.max(0, ...cell.split(/\s+|(?<=[-/_])/).map(visualLength))),
    ),
  );
  const spare = room - sum(least);
  if (spare < 0) return { widths: least, tight: true };
  const wish = widest.map((w, i) => Math.max(0, w - least[i]));
  return { widths: least.map((w, i) => w + (spare * wish[i]) / Math.max(1, sum(wish))) };
}
