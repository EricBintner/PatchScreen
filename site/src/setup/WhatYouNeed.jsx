import { REQUIREMENTS } from './requirements';

/** The “what you need” note on /setup/: the parts list the drawings leave out. */
export function WhatYouNeed() {
  return (
    <section
      id="what-you-need"
      aria-labelledby="what-you-need-title"
      className="border-t border-hairline pt-10 pb-2"
    >
      <p className="eyebrow">What you need</p>
      <h2
        id="what-you-need-title"
        className="mt-2 text-2xl font-bold tracking-[var(--tracking-display)] leading-[1.12] text-ink"
      >
        One connection to your computer.
      </h2>
      <dl className="mt-5 divide-y divide-hairline border-y border-hairline">
        {REQUIREMENTS.map((requirement) => (
          <div key={requirement.id} className="py-4">
            <dt className="text-[15px] font-semibold text-ink">{requirement.term}</dt>
            <dd className="mt-1 text-sm leading-relaxed text-ink-secondary max-w-[30rem]">
              {requirement.description}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
