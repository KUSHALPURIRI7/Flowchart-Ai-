import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "Privacy Policy · FlowPilot AI" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy" updated="27 December 2026">
      <p>This policy explains what FlowPilot AI (&quot;FlowPilot&quot;, &quot;we&quot;), operated by Kushal Puri, Meerut, Uttar Pradesh, India, collects and how it is used.</p>

      <h2 className="text-xl font-semibold">What we collect</h2>
      <ul className="list-disc pl-5">
        <li>Account details: your name, email address, and a hashed password.</li>
        <li>Workspace content: workflows, workflow versions, run history, saved records, notifications, and team membership.</li>
        <li>Technical data: a session cookie that keeps you signed in, and basic request information used for rate limiting and security.</li>
        <li>Local drafts: unsaved editor changes are stored only in your own browser.</li>
      </ul>

      <h2 className="text-xl font-semibold">How we use it</h2>
      <p>To create and secure your account, run your workflows, show your history and usage, and answer support requests. We do not sell your personal data.</p>

      <h2 className="text-xl font-semibold">AI features</h2>
      <p>When an AI provider key is configured, the text you type into the AI builder or assistant is sent to that provider to generate a result. When no key is configured, the builder uses fixed rules in labeled demo mode and nothing is sent to an AI provider.</p>

      <h2 className="text-xl font-semibold">Payments</h2>
      <p>Payments are not open yet. FlowPilot does not collect card or bank details. When payments open, they will be handled by a payment provider on its own site.</p>

      <h2 className="text-xl font-semibold">Service providers</h2>
      <p>FlowPilot is hosted by Render, which stores the application and its database. These providers process data only to provide hosting.</p>

      <h2 className="text-xl font-semibold">Cookies</h2>
      <p>We use a session cookie that is needed to keep you signed in. We do not use advertising cookies.</p>

      <h2 className="text-xl font-semibold">Retention and deletion</h2>
      <p>We keep your data while your account exists. You can ask us to delete your account and its data by emailing support.</p>

      <h2 className="text-xl font-semibold">Your rights</h2>
      <p>You can ask to see, correct, or delete your personal data by contacting us.</p>

      <h2 className="text-xl font-semibold">Governing law</h2>
      <p>This policy is governed by the laws of India.</p>

      <h2 className="text-xl font-semibold">Contact</h2>
      <p><a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a></p>
    </LegalPage>
  );
}
