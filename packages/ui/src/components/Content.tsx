import type { ReactNode } from 'react';
import { useUi } from '../i18n.tsx';
import { Icon, type IconName } from '../icons.tsx';

export interface FaqItem {
  question: string;
  /** Plain text: the same string goes into the FAQPage JSON-LD (`faqJsonLd`), which must match. */
  answer: string;
}

export interface FaqProps {
  heading: ReactNode;
  items: readonly FaqItem[];
  level?: 2 | 3 | 4;
}

/**
 * Frequently asked questions as an accordion of `<details>` (design.md §5, §10): every answer is in the
 * static HTML and opens without JavaScript. Use `faqJsonLd(items)` for the matching FAQPage markup.
 */
export function Faq({ heading, items, level = 2 }: FaqProps) {
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <section className="ui-faq">
      <H>{heading}</H>
      {items.map((item) => (
        <details key={item.question} className="ui-faq-item">
          <summary className="ui-faq-question">
            <span>{item.question}</span>
            <Icon name="chevron-down" size="sm" />
          </summary>
          <p className="ui-faq-answer">{item.answer}</p>
        </details>
      ))}
    </section>
  );
}

export interface HowToStep {
  name: string;
  text: string;
}

export interface HowToStepsProps {
  heading: ReactNode;
  steps: readonly HowToStep[];
  level?: 2 | 3 | 4;
}

/** Numbered steps ("How it works", design.md §7). Pair with `howToJsonLd()` for HowTo markup. */
export function HowToSteps({ heading, steps, level = 2 }: HowToStepsProps) {
  const { t } = useUi();
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  const S = `h${String(level + 1)}` as 'h3' | 'h4' | 'h5';
  return (
    <section className="ui-howto">
      <H>{heading}</H>
      <ol className="ui-howto-list">
        {steps.map((step, i) => (
          <li key={step.name} className="ui-howto-step">
            <span className="ui-howto-number" aria-hidden="true">
              {t('ui.howTo.step', { number: i + 1 })}
            </span>
            <S className="ui-howto-name">{step.name}</S>
            <p>{step.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}

export interface RelatedTool {
  href: string;
  name: string;
  description: string;
  icon?: IconName;
}

export interface RelatedToolsProps {
  heading: ReactNode;
  tools: readonly RelatedTool[];
  level?: 2 | 3 | 4;
}

/** Links to related tools (internal linking, design.md §10): icon, name and one line each. */
export function RelatedTools({ heading, tools, level = 2 }: RelatedToolsProps) {
  const H = `h${String(level)}` as 'h2' | 'h3' | 'h4';
  return (
    <section className="ui-related">
      <H>{heading}</H>
      <ul className="ui-related-list">
        {tools.map((tool) => (
          <li key={tool.href} className="ui-related-item">
            <Icon name={tool.icon ?? 'file'} size="lg" />
            <a href={tool.href} className="ui-related-link">
              {tool.name}
            </a>
            <p className="ui-field-hint">{tool.description}</p>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Long-form typography for guides and info pages: headings, paragraphs, lists, quotes, code, tables. */
export function Prose({ children }: { children: ReactNode }) {
  return <div className="ui-prose">{children}</div>;
}
