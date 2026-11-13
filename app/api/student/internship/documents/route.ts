import { db } from "@/lib/db";
import { getDriveClient } from "@/lib/drive";
import { internshipDocumentUploadSchema } from "@/lib/schemas/internship-document.schema";
import { validateFormData } from "@/lib/validators/validate-form-data";
import { getDocumentIneligibilityReason } from "@/lib/internship/rules";
import type { Prisma } from "@prisma/client";
import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import {
  requireStudentSession,
  toDocumentPayload,
  uploadInternshipFile,
} from "../_shared";

export async function POST(request: NextRequest) {
  const auth = await requireStudentSession(request);
  if (auth instanceof Response) return auth;
  const { session } = auth;

  const internship = await db.internship.findFirst({
    where: { userId: session.sub },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      start: true,
      end: true,
      finalizedAt: true,
      documents: { select: { kind: true, status: true } },
    },
  });

  if (!internship) {
    return NextResponse.json(
      { error: "Estágio não encontrado." },
      { status: 404 },
    );
  }

  const form = await request.formData();
  const validationResult = validateFormData(
    form,
    internshipDocumentUploadSchema,
  );
  if (!validationResult.success) {
    return NextResponse.json(
      { error: validationResult.error, issues: validationResult.issues },
      { status: 422 },
    );
  }

  const { kind, file } = validationResult.data;

  // Art. 5º: prazos e condições de cada documento.
  const ineligibilityReason = getDocumentIneligibilityReason(internship, kind);
  if (ineligibilityReason) {
    return NextResponse.json({ error: ineligibilityReason }, { status: 409 });
  }

  const drive = await getDriveClient();
  const { fileUrl, fileId } = await uploadInternshipFile(drive, session, file);

  const created = await db.internshipDocument.create({
    data: {
      internshipId: internship.id,
      kind,
      fileUrl,
      fileId,
      status: "PENDING",
    } satisfies Prisma.InternshipDocumentUncheckedCreateInput,
  });

  return NextResponse.json(
    { document: toDocumentPayload(created) },
    { status: 201 },
  );
}
