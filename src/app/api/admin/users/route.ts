import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";
import { isRole, isUuid, leavesAnAdmin, type Role } from "@/lib/roles";

export const dynamic = "force-dynamic";

/**
 * User management (ADMIN). Users appear here after their first sign-in, as
 * VIEWER; an admin then grants ANALYST or ADMIN, or disables the account.
 */
export async function GET(request: Request) {
  const gate = await requireRole(request, "ADMIN");
  if (!gate.ok) return gate.response;
  try {
    const prisma = await getPrisma();
    const users = await prisma.appUser.findMany({
      orderBy: [{ role: "desc" }, { email: "asc" }],
      take: 500,
      include: { _count: { select: { cases: true, jobs: true } } },
    });
    return NextResponse.json(users, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error listing users:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/** Body: { "id": "<uuid>", "role"?: "VIEWER"|"ANALYST"|"ADMIN", "isActive"?: boolean }. */
export async function PATCH(request: Request) {
  const gate = await requireRole(request, "ADMIN");
  if (!gate.ok) return gate.response;
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const { id, role, isActive } = (body ?? {}) as { id?: unknown; role?: unknown; isActive?: unknown };
  if (!isUuid(id)) return NextResponse.json({ error: "id must be a user id" }, { status: 400 });
  if (role !== undefined && !isRole(role)) {
    return NextResponse.json({ error: "role must be VIEWER, ANALYST or ADMIN" }, { status: 400 });
  }
  if (isActive !== undefined && typeof isActive !== "boolean") {
    return NextResponse.json({ error: "isActive must be a boolean" }, { status: 400 });
  }
  if (role === undefined && isActive === undefined) {
    return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  }
  const change = { role: role as Role | undefined, isActive: isActive as boolean | undefined };

  try {
    const prisma = await getPrisma();
    const result = await prisma.$transaction(async (tx) => {
      const target = await tx.appUser.findUnique({ where: { id } });
      if (!target) return { status: 404 as const };
      const activeAdmins = await tx.appUser.count({ where: { role: "ADMIN", isActive: true } });
      if (!leavesAnAdmin(activeAdmins, target, change)) return { status: 409 as const };
      const updated = await tx.appUser.update({
        where: { id },
        data: {
          ...(change.role !== undefined ? { role: change.role } : {}),
          ...(change.isActive !== undefined ? { isActive: change.isActive } : {}),
        },
      });
      await writeAudit(tx, gate.principal, request, {
        action: "user.update",
        objectType: "user",
        objectId: id,
        details: {
          ...(change.role !== undefined ? { role: { from: target.role, to: change.role } } : {}),
          ...(change.isActive !== undefined ? { isActive: { from: target.isActive, to: change.isActive } } : {}),
        },
      });
      return { status: 200 as const, user: updated };
    });
    if (result.status === 404) return NextResponse.json({ error: "User not found" }, { status: 404 });
    if (result.status === 409) {
      return NextResponse.json({ error: "At least one active ADMIN must remain" }, { status: 409 });
    }
    return NextResponse.json(result.user);
  } catch (error) {
    console.error("Error updating user:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
