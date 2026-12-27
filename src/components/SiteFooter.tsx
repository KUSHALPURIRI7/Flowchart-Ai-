import Link from "next/link";

const LAUNCHPAD_BADGE = `<a href="https://launchpadindia.co/listing/flowpilot-ai" target="_blank" rel="noopener noreferrer" aria-label="Featured on LaunchPad India" style="display:inline-flex;align-items:center;gap:0;height:60px;box-sizing:border-box;padding:0 18px 0 6px;background:#ffffff;border:2px solid #f97316;border-radius:14px;text-decoration:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Inter,sans-serif;box-shadow:0 1px 2px rgba(249,115,22,0.08), 0 8px 20px -10px rgba(249,115,22,0.25);line-height:1;max-width:100%;">
  <img src="https://launchpadindia.co/logo.png" alt="" width="40" height="40" style="object-fit:contain;display:block;flex:none;" />
  <span style="display:inline-flex;flex-direction:column;align-items:flex-start;justify-content:center;gap:4px;line-height:1;text-align:left;">
    <span style="font-size:9px;font-weight:700;letter-spacing:0.16em;color:#78716c;text-transform:uppercase;white-space:nowrap;text-align:left;">FEATURED ON</span>
    <span style="font-size:21px;font-weight:700;letter-spacing:-0.025em;color:#0f172a;white-space:nowrap;">LaunchPad<span style="color:#f97316;">India</span></span>
  </span>
</a>`;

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
      <div className="mt-4" dangerouslySetInnerHTML={{ __html: LAUNCHPAD_BADGE }} />
    </footer>
  );
}
