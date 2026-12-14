"use client";

import { useEffect, useRef, useState } from "react";

/**
 * "How it works" strip on the landing page.
 *
 * Motion: when the section scrolls into view, a gold track draws across the
 * three steps, each step's node lights up as the track reaches it, the copy
 * rises in, and a small "order" dot keeps travelling the track from order to
 * collection.
 *
 * Progressive enhancement: the server renders the final, fully visible state.
 * Only after hydration, and only when the section is still off screen and the
 * visitor has not asked for reduced motion, is it "armed" (hidden) so it can
 * play once on scroll. No JS, reduced motion or an already visible section
 * all mean no hidden content.
 */

type MotionState = "idle" | "armed" | "play";

const STEPS = [
  {
    n: "01",
    title: "Order and pay",
    body: "Build your tray, choose pickup or a delivery zone, and pay on Novac checkout. Card, transfer or USSD.",
  },
  {
    n: "02",
    title: "Verified, then cooked",
    body: "We confirm the payment with Novac Verify, reference, amount and currency, before the kitchen gets the ticket.",
  },
  {
    n: "03",
    title: "Collect or get it delivered",
    body: "Pickup orders show a six-character code at the counter. Delivery orders are matched to a rider, and the four-digit delivery code confirms the handoff at your door.",
  },
] as const;

export function HowItWorks() {
  const sectionRef = useRef<HTMLElement>(null);
  const [motion, setMotion] = useState<MotionState>("idle");

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (!("IntersectionObserver" in window)) return;

    const rect = section.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.8 && rect.bottom > 0) {
      // Already on screen (deep link, tall display): never hide what the
      // visitor is looking at, just start the runner.
      setMotion("play");
      return;
    }

    setMotion("armed");
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setMotion("play");
          observer.disconnect();
        }
      },
      { threshold: 0.35 }
    );
    observer.observe(section);
    return () => observer.disconnect();
  }, []);

  return (
    <section
      ref={sectionRef}
      data-motion={motion}
      aria-labelledby="how-it-works-title"
      className="hiw shell mt-20"
    >
      <div className="relative overflow-hidden rounded-3xl bg-forest p-8 text-paper sm:p-10">
        <div aria-hidden className="hiw-glow" />
        <p id="how-it-works-title" className="eyebrow relative text-gold">
          How it works
        </p>

        <div className="relative mt-8">
          <div aria-hidden className="hiw-track">
            <span className="hiw-track-fill" />
            <span className="hiw-runner" />
          </div>

          <ol className="grid gap-10 md:grid-cols-3 md:gap-6">
            {STEPS.map((step, index) => (
              <li
                key={step.n}
                className="hiw-step relative pl-10 md:pl-0 md:pt-8"
                style={{ "--i": index } as React.CSSProperties}
              >
                <span aria-hidden className="hiw-node" />
                <p className="font-display text-3xl text-gold">{step.n}</p>
                <h3 className="mt-3 text-lg text-paper">{step.title}</h3>
                <p className="mt-2 text-sm leading-6 text-paper/65">{step.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
