import { NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { getPrisma } from "@/lib/prisma";
import { buildJobPayload } from "@/lib/jobAdapters";
import { authFailureResponse, identify, requireRole, roleAtLeast } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { caseProblemForJob, jobScope, parseId } from "@/lib/cases";
import { errorSummary } from "@/lib/jobErrors";

export const dynamic = "force-dynamic";

const RATE_PER_MINUTE = Number(process.env.JOBS_RATE_PER_MINUTE ?? 10);
const MAX_QUEUED = Number(process.env.JOBS_MAX_QUEUED ?? 50);
const NO_STORE = { "cache-control": "no-store" };

/**
 * Job counts by status for everyone; for an ANALYST or ADMIN also the 50 most
 * recently updated jobs they may see, with payloads and errors but without
 * results. A result can hold personal data and is read one job at a time at
 * GET /api/jobs/<id>, which records the read in the audit log.
 */
export async function GET(request: Request) {
  try {
    const { actor } = await identify(request, { readOnly: true });
    // Visitors below ANALYST see neither jobs nor how many there are.
    if (!actor || !roleAtLeast(actor.role, "ANALYST")) {
      return NextResponse.json({ counts: {}, jobs: null }, { headers: NO_STORE });
    }
    const prisma = await getPrisma();
    // Counted over the same jobs the actor may list: their own, or all for admins.
    const grouped = await prisma.job.groupBy({ by: ["status"], where: jobScope(actor), _count: { _all: true } });
    const counts = Object.fromEntries(grouped.map((row) => [row.status, row._count._all]));
    const jobs = await prisma.job.findMany({
      where: jobScope(actor),
      orderBy: { updatedAt: "desc" },
      take: 50,
      omit: { result: true },
    });
    // A transient failure keeps its traceback (worker.py); only admins get it in
    // the list, others see the message line. GET /api/jobs/<id> has it in full.
    const full = actor.role === "ADMIN";
    return NextResponse.json(
      {
        counts,
        jobs: jobs.map((job) => ({
          ...job,
          error: full ? job.error : errorSummary(job.error),
          result: null,
          hasResult: job.status === "COMPLETED",
        })),
      },
      { headers: NO_STORE },
    );
  } catch (error) {
    console.error("Error fetching jobs:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Queue an OSINT adapter run for the Python worker.
 * Body: { "adapter": "<identifier>", "target": "<value>", "caseId": <open case> }
 * Needs the ANALYST role (or the admin token, with which caseId may be left out).
 */
export async function POST(request: Request) {
  const auth = await requireRole(request, "ANALYST");
  if (!auth.ok) return authFailureResponse(auth.failure);
  const { actor } = auth;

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
  const caseId = rawCaseId === undefined || rawCaseId === null ? null : parseId(rawCaseId);
  if (rawCaseId !== undefined && rawCaseId !== null && caseId === null) {
    return NextResponse.json({ error: "caseId must be a positive integer" }, { status: 400 });
  }

  try {
    const prisma = await getPrisma();
    const found =
      caseId === null
        ? null
        : await prisma.case.findUnique({ where: { id: caseId }, select: { ownerId: true, status: true } });
    const problem = caseProblemForJob(actor, caseId, found);
    if (problem) return NextResponse.json({ error: problem.error }, { status: problem.status });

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

    const job = await prisma.$transaction(async (tx) => {
      const created = await tx.job.create({
        data: {
          type: "run_adapter",
          status: "PENDING",
          payload: built.payload as Prisma.InputJsonValue,
          createdById: actor.userId,
          caseId,
        },
      });
      await writeAudit(tx, request, actor, {
        action: "job.create",
        targetType: "Job",
        targetId: created.id,
        caseId,
        details: { adapter: String(built.payload.adapter_identifier) },
      });
      return created;
    });
    return NextResponse.json(job, { status: 201 });
  } catch (error) {
    console.error("Error creating job:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
