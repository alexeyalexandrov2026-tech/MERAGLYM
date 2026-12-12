import { NextResponse } from "next/server";
import { getPrisma } from "@/lib/prisma";
import { authFailureResponse, isRole, requireRole } from "@/lib/auth";
import { writeAudit } from "@/lib/audit";

export const dynamic = "force-dynamic";

/** Every account (AUTH_MODE=supabase), oldest first. ADMIN only. */
export async function GET(request: Request) {
  const auth = await requireRole(request, "ADMIN", { readOnly: true });
  if (!auth.ok) return authFailureResponse(auth.failure);
  try {
    const prisma = await getPrisma();
    const users = await prisma.appUser.findMany({ orderBy: { createdAt: "asc" }, take: 1000 });
    return NextResponse.json(users, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    console.error("Error listing users:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}

/**
 * Change an account's role or block it. ADMIN only.
 * Body: { "id": "<user id>", "role"?: "VIEWER" | "ANALYST" | "ADMIN", "disabled"?: boolean }.
 * An admin cannot demote or block their own account, so one always remains.
 */
export async function PATCH(request: Request) {
  const auth = await requireRole(request, "ADMIN");
  if (!auth.ok) return authFailureResponse(auth.failure);
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Body must be JSON" }, { status: 400 });
  }
  const { id, role, disabled } = (body ?? {}) as { id?: unknown; role?: unknown; disabled?: unknown };
  if (typeof id !== "string" || !id) return NextResponse.json({ error: "id is required" }, { status: 400 });
  if (role !== undefined && !isRole(role)) {
    return NextResponse.json({ error: "role must be VIEWER, ANALYST or ADMIN" }, { status: 400 });
  }
  if (disabled !== undefined && typeof disabled !== "boolean") {
    return NextResponse.json({ error: "disabled must be true or false" }, { status: 400 });
  }
  if (role === undefined && disabled === undefined) {
    return NextResponse.json({ error: "Nothing to change" }, { status: 400 });
  }
  if (id === auth.actor.userId && ((role !== undefined && role !== "ADMIN") || disabled === true)) {
    return NextResponse.json({ error: "You cannot demote or block your own account" }, { status: 409 });
  }

  try {
    const prisma = await getPrisma();
    const found = await prisma.appUser.findUnique({ where: { id } });
    if (!found) return NextResponse.json({ error: "User not found" }, { status: 404 });
    const data: { role?: string; disabledAt?: Date | null } = {};
    if (role !== undefined) data.role = role;
    if (disabled !== undefined) data.disabledAt = disabled ? (found.disabledAt ?? new Date()) : null;
    const updated = await prisma.$transaction(async (tx) => {
      const row = await tx.appUser.update({ where: { id }, data });
      await writeAudit(tx, request, auth.actor, {
        action: "user.update",
        targetType: "AppUser",
        targetId: id,
        details: { from: { role: found.role, disabled: !!found.disabledAt }, to: { role: row.role, disabled: !!row.disabledAt } },
      });
      return row;
    });
    return NextResponse.json(updated);
  } catch (error) {
    console.error("Error updating user:", error);
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
