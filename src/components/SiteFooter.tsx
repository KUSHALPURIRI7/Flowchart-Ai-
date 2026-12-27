import Link from "next/link";

const LINKS = [
  ["Pricing", "/pricing"],
  ["About & Contact", "/contact"],
  ["Terms of Service", "/terms"],
  ["Privacy Policy", "/privacy"],
  ["Refund & Cancellation", "/refund"],
] as const;

export function SiteFooter() {
  return (
    <footer className="mt-12 border-t pt-6 pb-4 text-sm" style={{ borderColor: "var(--line)" }}>
      <nav className="flex flex-wrap gap-x-5 gap-y-2" aria-label="Footer">
        {LINKS.map(([label, href]) => (
          <Link key={href} href={href} className="muted hover:underline">{label}</Link>
        ))}
      </nav>
      <p className="muted mt-3 text-xs">
        FlowPilot AI is operated by Kushal Puri, Meerut, Uttar Pradesh, India. Support:{" "}
        <a className="underline" href="mailto:kushalpuri120@gmail.com">kushalpuri120@gmail.com</a>
      </p>
    </footer>
  );
}
