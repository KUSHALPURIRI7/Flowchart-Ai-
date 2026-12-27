import { sql, sqlOne } from "./db";
import { id } from "./ids";
import { TEMPLATES } from "./templates";

export async function ensureSeed(): Promise<void> {
  const existing = await sqlOne<{ n: string }>("select count(*)::text as n from workflow_templates");
  if (Number(existing?.n ?? 0) > 0) return;
  for (const template of TEMPLATES) {
    await sql(
      `insert into workflow_templates
        (id, slug, name, summary, trigger_summary, actions_summary, required_integrations, limitations, graph)
       values ($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9::jsonb)
       on conflict (slug) do nothing`,
      [
        id(),
        template.slug,
        template.name,
        template.summary,
        template.trigger,
        template.actions,
        JSON.stringify(template.integrations),
        template.limitations,
        JSON.stringify(template.graph),
      ],
    );
  }
}
