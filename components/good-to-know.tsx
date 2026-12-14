import {
  AUTO_REJECT_AFTER_MS,
  DELIVERY_KEEP_WAITING_MS,
  DELIVERY_OFFER_AFTER_MS,
  READY_EXPIRE_AFTER_MS,
  READY_WARM_MS,
} from "@/lib/order-policy";

/**
 * Landing page FAQ. The timings come from the same policy constants the
 * server enforces, so the copy cannot drift from the rules.
 */

const MINUTE = 60 * 1000;
const acceptMinutes = Math.round(AUTO_REJECT_AFTER_MS / MINUTE);
const warmMinutes = Math.round(READY_WARM_MS / MINUTE);
const expireHours = Math.round(READY_EXPIRE_AFTER_MS / (60 * MINUTE));
const deliveryOfferMinutes = Math.round(DELIVERY_OFFER_AFTER_MS / MINUTE);
const deliveryWaitMinutes = Math.round(DELIVERY_KEEP_WAITING_MS / MINUTE);

const QUESTIONS: Array<{ q: string; a: string }> = [
  {
    q: "Do I need an account?",
    a: "No. You can check out as a guest with your name, phone and email, and the tracking link works anywhere. If you want your order history, saved details and delivery spots across devices, sign in with your phone number and a PIN you choose. Guest orders already on this phone join your account the first time you sign in.",
  },
  {
    q: "How do I pay?",
    a: "On Novac's checkout, by card, bank transfer or USSD. It is one charge: your tray, a small platform fee and, for delivery, your zone's delivery fee, all shown before you pay.",
  },
  {
    q: "What if the kitchen doesn't accept my order?",
    a: `A kitchen has ${acceptMinutes} minutes from your confirmed payment to accept. If it turns the order down or the time runs out, the order is cancelled and everything you paid, platform fee included, is refunded through Novac.`,
  },
  {
    q: "I paid, so why does my order still say awaiting payment?",
    a: "Nosh only marks an order paid once Novac Verify confirms the reference, amount and currency. Your tracking page keeps checking on its own, so give it a few seconds. Until then the kitchen never sees the ticket, so nothing is cooked on an unconfirmed payment.",
  },
  {
    q: "What if I'm late for a pickup order?",
    a: `Food is kept warm for about ${warmMinutes} minutes after the kitchen marks it ready. You can still collect for up to ${expireHours} hours after that, or until 11:58 PM the same day, whichever comes first. After that the order closes as not collected. The food was already made, so it is not refunded.`,
  },
  {
    q: "What if no rider takes my delivery?",
    a: `Riders see your order once the kitchen marks it ready. If nobody takes it within ${deliveryOfferMinutes} minutes, you can switch to pickup and get the delivery fee back, or wait another ${deliveryWaitMinutes} minutes. Once a rider has picked up your food it can no longer be cancelled in the app, and the rider completes it with the four-digit code at your door.`,
  },
  {
    q: "Can a friend pick it up for me?",
    a: "Yes. Tick \"Someone else is collecting this\" at checkout, add their name, and send them your pickup code. Each code works once, so keep it between the two of you.",
  },
];

export function GoodToKnow() {
  return (
    <section
      id="good-to-know"
      aria-labelledby="good-to-know-title"
      className="shell mt-20 scroll-mt-20"
    >
      <div className="grid gap-10 border-t border-ink/10 pt-10 md:grid-cols-[0.8fr_1.2fr]">
        <div className="md:sticky md:top-24 md:self-start">
          <p className="eyebrow">Good to know</p>
          <h2
            id="good-to-know-title"
            className="mt-2 text-3xl text-forest sm:text-4xl"
          >
            Before you order
          </h2>
          <p className="mt-4 max-w-xs text-sm leading-6 text-ink/55">
            The rules Nosh runs on, in plain words. These are the same timers
            the kitchens see.
          </p>
          <dl className="mt-6 grid max-w-xs grid-cols-3 gap-3">
            <div className="faq-stat">
              <dt>Accept</dt>
              <dd>{acceptMinutes}m</dd>
            </div>
            <div className="faq-stat">
              <dt>Rider wait</dt>
              <dd>{deliveryOfferMinutes}m</dd>
            </div>
            <div className="faq-stat">
              <dt>Pickup held</dt>
              <dd>{expireHours}h</dd>
            </div>
          </dl>
        </div>

        <div className="space-y-3">
          {QUESTIONS.map((item) => (
            <details key={item.q} name="nosh-faq" className="faq-item group">
              <summary className="faq-summary">
                <span>{item.q}</span>
                <span aria-hidden className="faq-icon" />
              </summary>
              <p className="faq-answer">{item.a}</p>
            </details>
          ))}
        </div>
      </div>
    </section>
  );
}
