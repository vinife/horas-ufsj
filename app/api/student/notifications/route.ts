import { db } from "@/lib/db";
import {
  markStudentNotificationsSeenSchema,
  type StudentNotificationCounts,
  type StudentNotificationTab,
} from "@/lib/schemas/student-notification.schema";
import { validateJsonRequest } from "@/lib/validators/validate-request";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { requireStudentSession } from "../extensions/_shared";

const SEEN_FIELD: Record<
  StudentNotificationTab,
  "studentSeenComplementarAt" | "studentSeenExtensaoAt" | "studentSeenEstagioAt"
> = {
  complementar: "studentSeenComplementarAt",
  extensao: "studentSeenExtensaoAt",
  estagio: "studentSeenEstagioAt",
};

const REVIEWED = { in: ["APPROVED", "REJECTED"] as ("APPROVED" | "REJECTED")[] };

// Novidades = respostas da coordenação posteriores à última visita do aluno
// em cada aba.
async function countComplementar(userId: string, seenAt: Date) {
  return db.certificate.count({
    where: {
      userId,
      certificatetype: "COMPLEMENTAR",
      internshipId: null,
      status: REVIEWED,
      updatedAt: { gt: seenAt },
    },
  });
}

async function countExtensao(userId: string, seenAt: Date) {
  // Aprovar o certificado também move o projeto para COMPLETED, então conta
  // uma novidade por projeto em vez de somar os dois eventos.
  const projects = await db.extensionProject.findMany({
    where: {
      userId,
      OR: [
        {
          status: { in: ["ACTIVE", "REJECTED", "COMPLETED"] },
          updatedAt: { gt: seenAt },
        },
        { certificate: { status: REVIEWED, updatedAt: { gt: seenAt } } },
      ],
    },
    select: { id: true },
  });
  return projects.length;
}

async function countEstagio(userId: string, seenAt: Date) {
  const [submissions, documents, finalized, hours] = await Promise.all([
    db.internshipSubmission.count({
      where: {
        internship: { userId },
        status: REVIEWED,
        reviewedAt: { gt: seenAt },
      },
    }),
    db.internshipDocument.count({
      where: {
        internship: { userId },
        status: REVIEWED,
        reviewedAt: { gt: seenAt },
      },
    }),
    db.internship.count({
      where: {
        userId,
        status: { in: ["COMPLETED", "TERMINATED"] },
        updatedAt: { gt: seenAt },
      },
    }),
    db.certificate.count({
      where: {
        userId,
        internshipId: { not: null },
        updatedAt: { gt: seenAt },
      },
    }),
  ]);
  return submissions + documents + finalized + hours;
}

export async function GET(request: NextRequest) {
  const auth = await requireStudentSession(request);
  if (auth instanceof Response) return auth;
  const { session } = auth;

  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: {
      studentSeenComplementarAt: true,
      studentSeenExtensaoAt: true,
      studentSeenEstagioAt: true,
    },
  });

  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const [complementar, extensao, estagio] = await Promise.all([
    countComplementar(session.sub, user.studentSeenComplementarAt),
    countExtensao(session.sub, user.studentSeenExtensaoAt),
    countEstagio(session.sub, user.studentSeenEstagioAt),
  ]);

  const counts: StudentNotificationCounts = { complementar, extensao, estagio };
  return NextResponse.json(counts, { status: 200 });
}

export async function POST(request: NextRequest) {
  const auth = await requireStudentSession(request);
  if (auth instanceof Response) return auth;
  const { session } = auth;

  const body = await validateJsonRequest(
    request,
    markStudentNotificationsSeenSchema,
  );
  if (body instanceof Response) return body;

  await db.user.update({
    where: { id: session.sub },
    data: { [SEEN_FIELD[body.tab]]: new Date() },
  });

  return new NextResponse(null, { status: 204 });
}
