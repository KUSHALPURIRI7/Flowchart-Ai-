import type { Metadata } from "next";
import { LegalPage } from "@/components/LegalPage";

export const metadata: Metadata = { title: "About & Contact · FlowPilot AI" };

export default function ContactPage() {
  return (
    <LegalPage title="About & Contact">
      <h2 className="text-xl font-semibold">About FlowPilot AI</h2>
      <p>FlowPilot AI is a workflow automation app. You describe a task in plain language, review and edit the workflow it creates, test it with sample data, and activate it only after you confirm.</p>
      <p>FlowPilot is an early product. Features that are not connected yet are labeled as demo or not connected.</p>

      <h2 className="text-xl font-semibold">Owner</h2>
      <p>Kushal Puri<br />Meerut, Uttar Pradesh, India</p>

      <h2 className="text-xl font-semibold">Support</h2>
      <p>Email: <a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a></p>
      <p className="muted text-sm">Please include the email address on your account and a short description of the problem.</p>
    </LegalPage>
  );
}
