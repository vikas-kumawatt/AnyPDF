import { describe, expect, it } from 'vitest';
import { choicesFor } from './tool-choices.ts';

// Names as a page would pass them; the ids are the framework tools in `src/tools/manifests.ts`.
const tools = [
  { id: 'ORG-01', name: 'Merge PDF' },
  { id: 'ORG-06', name: 'Rotate PDF' },
];

describe('"Use in tool…" choices', () => {
  it('lists the tools that read a PDF, by type or by extension, in catalogue order', () => {
    const ids = (file: { name: string; type: string }) => choicesFor(file, tools).map((t) => t.id);
    expect(ids({ name: 'report.pdf', type: 'application/pdf' })).toEqual(['ORG-01', 'ORG-06']);
    expect(ids({ name: 'REPORT.PDF', type: '' })).toEqual(['ORG-01', 'ORG-06']);
    expect(choicesFor({ name: 'report.pdf', type: 'application/pdf' }, tools)[1]?.name).toBe(
      'Rotate PDF',
    );
  });

  it('lists nothing for a type no tool reads', () => {
    expect(choicesFor({ name: 'notes.txt', type: 'text/plain' }, tools)).toEqual([]);
    expect(choicesFor({ name: 'photo.jpg', type: 'image/jpeg' }, tools)).toEqual([]);
  });

  it('leaves out a tool the page gave no name or link for', () => {
    const only = choicesFor({ name: 'a.pdf', type: 'application/pdf' }, tools.slice(1));
    expect(only.map((t) => t.id)).toEqual(['ORG-06']);
  });
});
