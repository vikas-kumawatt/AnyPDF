import type { IslandI18n } from '@anypdf/i18n';
import { Faq, HowToSteps, Prose, RelatedTools, UiProvider, type RelatedTool } from '@anypdf/ui';
import type { ToolContent as ToolEntry } from '../site/content-schema.ts';

export interface ToolContentProps {
  /** `islandMessages(locale, ['ui'])`: the step numbers of `HowToSteps`. */
  i18n: IslandI18n;
  tool: ToolEntry;
  headings: {
    howItWorks: string;
    features: string;
    tips: string;
    faq: string;
    related: string;
    guides: string;
    privacy: string;
  };
  related: readonly RelatedTool[];
  guides: readonly RelatedTool[];
  privacyLink: { href: string; text: string };
}

/**
 * The SEO content of a tool page (design.md §4.2, §7; PRD §6.7): how it works, features, tips, FAQ,
 * related tools, guides and the privacy note, all from the tool's content entry (P1-31). Rendered by
 * Astro at build time with no client directive, so it is static HTML and ships no JavaScript; the FAQ
 * opens without it (`<details>`). ToolLayout adds the HowTo and FAQPage JSON-LD from the same values.
 */
export function ToolContent({
  i18n,
  tool,
  headings,
  related,
  guides,
  privacyLink,
}: ToolContentProps) {
  return (
    <UiProvider i18n={i18n}>
      <div className="tool-content">
        <HowToSteps heading={headings.howItWorks} steps={tool.steps} />
        <section className="tool-features">
          <h2>{headings.features}</h2>
          <ul>
            {tool.features.map((feature) => (
              <li key={feature.name}>
                <h3>{feature.name}</h3>
                <p>{feature.text}</p>
              </li>
            ))}
          </ul>
        </section>
        <section>
          <h2>{headings.tips}</h2>
          <Prose>
            <ul>
              {tool.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          </Prose>
        </section>
        <Faq heading={headings.faq} items={tool.faq} />
        <RelatedTools heading={headings.related} tools={related} />
        {guides.length > 0 && <RelatedTools heading={headings.guides} tools={guides} />}
        <section className="tool-privacy">
          <h2>{headings.privacy}</h2>
          <p>{tool.privacy}</p>
          <p>
            <a href={privacyLink.href}>{privacyLink.text}</a>
          </p>
        </section>
      </div>
    </UiProvider>
  );
}
