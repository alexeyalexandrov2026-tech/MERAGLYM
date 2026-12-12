import { getPrisma } from "@/lib/prisma";
import { getCatalogOverview } from "@/lib/catalog";
import { getRequestLocale } from "@/lib/requestLocale";
import Dashboard from "@/components/Dashboard";

export const dynamic = 'force-dynamic';

export default async function Home() {
  const [prisma, locale] = await Promise.all([getPrisma(), getRequestLocale()]);
  const overview = await getCatalogOverview(prisma, locale);

  return (
    <main>
      <Dashboard
        initialNodes={overview.topNodes}
        categories={overview.categories}
        stats={overview.stats}
      />
    </main>
  );
}
