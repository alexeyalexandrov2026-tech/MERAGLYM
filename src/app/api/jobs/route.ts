import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { buildJobPayload } from "@/lib/jobAdapters";
import { deniedResponse, requireRole, resolvePrincipal } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { checkCaseForJob, hasRole, parseIntId, summarizeResult } from "@/lib/roles";

export const dynamic = "force-dynamic";

const RATE_PER_MINUTE = Number(process.env.JOBS_RATE_PER_MINUTE ?? 10);
const MAX_QUEUED = Number(process.env.JOBS_MAX_QUEUED ?? 50);
const NO_STORE = { "cache-control": "no-store" };

const STATUSES = ["PENDING", "RUNNING", "RETRY", "COMPLETED", "FAILED"] as const;

/**
 * Anonymous callers and VIEWERs get queue counts only, nothing about any job.
 * An ANALYST gets the 50 most recently updated jobs they queued or that sit in
 * their cases; an ADMIN (or the admin token) gets all of them. `?caseId=`
 * narrows the list to one case. Results come without their observations: the
 * full result is GET /api/jobs/[id], which is audit-logged.
 */
export async function GET(request: Request) {
  try {
    const resolved = await resolvePrincipal(request, { countFailures: false });
    const principal = resolved.status === "ok" ? resolved.principal : null;
    const prisma = await getPrisma();

    if (!principal || !hasRole(principal.role, "ANALYST")) {
      if (resolved.status === "locked") return deniedResponse(resolved);
      const grouped = await prisma.job.groupBy({ by: ["status"], _count: { _all: true } });
      const counts: Record<string, number> = Object.fromEntries(STATUSES.map((s) => [s, 0]));
      for (const row of grouped) counts[row.status] = row._count._all;
      return NextResponse.json(
        { redacted: true, counts },
        { headers: { ...NO_STORE, "x-auth": resolved.status } },
      );
    }

    const where: Prisma.JobWhereInput = {};
    const caseParam = new URL(request.url).searchParams.get("caseId");
    if (caseParam !== null) {
      const caseId = parseIntId(caseParam);
      if (caseId === null) return NextResponse.json({ error: "Invalid caseId" }, { status: 400 });
      where.caseId = caseId;
    }
    if (principal.role !== "ADMIN") {
      where.OR = [{ createdById: principal.id }, { case: { ownerId: principal.id } }];
    }
    const jobs = await prisma.job.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      take: 50,
      include: { case: { select: { id: true, title: true, status: true } } },
    });
    return NextResponse.json(
      jobs.map((job) => ({ ...job, result: summarizeResult(job.result) })),
      { headers: { ...NO_STORE, "x-auth": "ok" } },
    );
  } catch (error) {
    console.error("Error fetching jobs:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Queue an OSINT adapter run for the Python worker (ANALYST or above).
 * Body: { "adapter": "<identifier>", "target": "<value>", "caseId": <id> }.
 * The case must be one of the caller's open cases (an admin: any open case);
 * with the admin token (AUTH_MODE=token) caseId may be omitted.
 */
export async function POST(request: Request) {
  const gate = await requireRole(request, "ANALYST");
  if (!gate.ok) return gate.response;
  const { principal } = gate;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const { adapter, target, caseId: rawCaseId } = (body ?? {}) as {
    adapter?: unknown;
    target?: unknown;
    caseId?: unknown;
  };
  const built = buildJobPayload(adapter, target);
  if (!built.ok) {
    return NextResponse.json({ error: built.error }, { status: 400 });
  }

  try {
    const prisma = await getPrisma();
    const requestedId = parseIntId(rawCaseId);
    const found = requestedId
      ? await prisma.case.findUnique({ where: { id: requestedId }, select: { id: true, ownerId: true, status: true } })
      : null;
    const caseCheck = checkCaseForJob(principal, rawCaseId, found);
    if (!caseCheck.ok) {
      return NextResponse.json({ error: caseCheck.error }, { status: caseCheck.status });
    }

    const since = new Date(Date.now() - 60_000);
    const [recent, queued] = await Promise.all([
      prisma.job.count({ where: { createdAt: { gte: since } } }),
      prisma.job.count({ where: { status: { in: ["PENDING", "RETRY", "RUNNING"] } } }),
    ]);
    if (recent >= RATE_PER_MINUTE) {
      return NextResponse.json(
        { error: `Rate limit: at most ${RATE_PER_MINUTE} jobs per minute` },
        { status: 429, headers: { "retry-after": "60" } },
      );
    }
    if (queued >= MAX_QUEUED) {
      return NextResponse.json({ error: `Queue is full (${queued} jobs waiting)` }, { status: 429 });
    }

    // The job and its audit entry are committed together.
    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          type: "run_adapter",
          status: "PENDING",
          payload: built.payload as Prisma.InputJsonValue,
          createdById: principal.id,
          caseId: caseCheck.caseId,
        },
      });
      await writeAudit(tx, principal, request, {
        action: "job.create",
        objectType: "job",
        objectId: created.id,
        caseId: caseCheck.caseId,
        details: { adapter: built.payload.adapter_identifier },
      });
      return created;
    });
    return NextResponse.json(job, { status: 201 });
  } catch (error) {
    console.error("Error creating job:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
