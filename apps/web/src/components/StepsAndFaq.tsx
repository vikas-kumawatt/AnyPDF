import type { IslandI18n } from '@anypdf/i18n';
import { Faq, HowToSteps, UiProvider, type FaqItem, type HowToStep } from '@anypdf/ui';

export interface StepsAndFaqProps {
  /** `islandMessages(locale, ['ui'])`: the step numbers of `HowToSteps`. */
  i18n: IslandI18n;
  stepsHeading: string;
  steps: readonly HowToStep[];
  faqHeading: string;
  /** Left out when empty; the page then emits no FAQPage JSON-LD either. */
  faq: readonly FaqItem[];
}

/** "How it works" and FAQ for content pages other than tools (format pages, P1-31). Static HTML. */
export function StepsAndFaq({ i18n, stepsHeading, steps, faqHeading, faq }: StepsAndFaqProps) {
  return (
    <UiProvider i18n={i18n}>
      <HowToSteps heading={stepsHeading} steps={steps} />
      {faq.length > 0 && <Faq heading={faqHeading} items={faq} />}
    </UiProvider>
  );
}
