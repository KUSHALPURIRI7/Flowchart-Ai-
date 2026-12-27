import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Terms of Service · FlowPilot AI" };

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service" updated="27 December 2026">
      <p>These terms apply when you use FlowPilot AI (&quot;FlowPilot&quot;, &quot;we&quot;), operated by Kushal Puri, Meerut, Uttar Pradesh, India. By creating an account or using the service, you agree to these terms.</p>

      <h2 className="text-xl font-semibold">1. The service</h2>
      <p>FlowPilot lets you describe a task, turn it into a workflow, edit it, test it, and run it. Some features are marked as demo or not connected. Integrations that are not connected are simulated and say so. Email steps prepare drafts and do not send email unless an email connector is connected.</p>

      <h2 className="text-xl font-semibold">2. Your account</h2>
      <p>You must give a valid email address and keep your password private. You are responsible for activity in your account and workspaces. If you are under 18, you may use FlowPilot only with the involvement of a parent or guardian, and you may not buy a paid plan yourself.</p>

      <h2 className="text-xl font-semibold">3. Acceptable use</h2>
      <p>Do not use FlowPilot to break the law, send spam, attack or overload other systems, access data you are not allowed to access, or upload malware. We may suspend accounts that do this.</p>

      <h2 className="text-xl font-semibold">4. Your content</h2>
      <p>You keep ownership of the workflows and data you put into FlowPilot. You give us permission to store and process them only to run the service for you.</p>

      <h2 className="text-xl font-semibold">5. Plans and payment</h2>
      <p>Payments are not open yet. Until they are, every account uses the Free plan and nothing is charged. When payments open, prices will be shown on the <a className="underline" href="/pricing">Pricing</a> page before you pay, and payment will be handled by a payment provider. Refunds and cancellations are described in the <a className="underline" href="/refund">Refund &amp; Cancellation</a> policy.</p>

      <h2 className="text-xl font-semibold">6. Availability</h2>
      <p>FlowPilot is an early product. We work to keep it available, but we do not promise that it will always be available or free of errors. The service may be paused for maintenance or updates.</p>

      <h2 className="text-xl font-semibold">7. Disclaimer and liability</h2>
      <p>The service is provided &quot;as is&quot;. To the extent allowed by law, we are not liable for indirect or consequential losses, or for actions taken by third-party services you connect. Please review workflows before activating them.</p>

      <h2 className="text-xl font-semibold">8. Ending use</h2>
      <p>You can stop using FlowPilot at any time and ask us to delete your account by emailing support.</p>

      <h2 className="text-xl font-semibold">9. Changes</h2>
      <p>We may update these terms. The date at the top shows the latest version.</p>

      <h2 className="text-xl font-semibold">10. Governing law</h2>
      <p>These terms are governed by the laws of India. Courts in Meerut, Uttar Pradesh, India have jurisdiction, subject to any rights you have under applicable consumer protection law.</p>

      <h2 className="text-xl font-semibold">Contact</h2>
      <p><a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a></p>
    </LegalPage>
  );
}
