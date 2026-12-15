import { describe, expect, it } from 'vitest';
import { breadcrumbJsonLd, faqJsonLd, howToJsonLd, jsonLdScript } from './jsonld.ts';

describe('JSON-LD builders', () => {
  it('builds FAQPage from the visible questions and answers', () => {
    const data = faqJsonLd([{ question: 'Q?', answer: 'A.' }]);
    expect(data).toEqual({
      '@context': 'https://schema.org',
      '@type': 'FAQPage',
      mainEntity: [
        { '@type': 'Question', name: 'Q?', acceptedAnswer: { '@type': 'Answer', text: 'A.' } },
      ],
    });
  });

  it('numbers HowTo steps from 1', () => {
    const data = howToJsonLd('Merge', [
      { name: 'Add', text: 'Add files.' },
      { name: 'Save', text: 'Save it.' },
    ]);
    expect(data['step']).toEqual([
      { '@type': 'HowToStep', position: 1, name: 'Add', text: 'Add files.' },
      { '@type': 'HowToStep', position: 2, name: 'Save', text: 'Save it.' },
    ]);
  });

  it('makes breadcrumb URLs absolute', () => {
    const data = breadcrumbJsonLd([{ name: 'Home', href: '/en/' }], 'https://example.org');
    expect(data['itemListElement']).toEqual([
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://example.org/en/' },
    ]);
  });

  it('escapes < so the text cannot end the script element', () => {
    expect(jsonLdScript({ a: '</script>' })).toBe('{"a":"\\u003c/script>"}');
  });
});
