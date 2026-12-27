import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Refund & Cancellation · FlowPilot AI" };

export default function RefundPage() {
  return (
    <LegalPage title="Refund & Cancellation" updated="27 December 2026">
      <p>Payments are not open yet, and nothing is charged today. This policy will apply when paid plans become available.</p>

      <h2 className="text-xl font-semibold">Cancellation</h2>
      <p>You can cancel a monthly or annual subscription at any time by emailing support. After cancellation, your paid access continues until the end of the period you already paid for, and then the account moves to the Free plan. You will not be charged again.</p>

      <h2 className="text-xl font-semibold">Refunds</h2>
      <ul className="list-disc pl-5">
        <li>If you were charged by mistake or charged twice, we will refund the extra charge in full.</li>
        <li>If you ask within 7 days of your first payment for a plan and have not made heavy use of it, we will refund that payment.</li>
        <li>The Founding Member offer (1 year of Pro access) can be refunded within 7 days of purchase.</li>
        <li>Other payments are non-refundable, except where the law requires otherwise.</li>
      </ul>

      <h2 className="text-xl font-semibold">How to ask</h2>
      <p>Email <a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a> from the email address on your account, with the payment date. We aim to reply within 3 business days. Approved refunds are returned through the original payment method, and the time it takes depends on the payment provider and your bank.</p>

      <h2 className="text-xl font-semibold">Governing law</h2>
      <p>This policy is governed by the laws of India.</p>
    </LegalPage>
  );
}
