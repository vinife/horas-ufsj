/**
 * Contrato de autorização das Server Actions (RNF04): toda action exportada é
 * um endpoint público, então cada uma precisa recusar quem não tem sessão,
 * quem tem o perfil errado e o professor sem a permissão da modalidade.
 * Os guards, schemas e services rodam de verdade sobre o banco falso.
 */
import { beforeEach, describe, expect, test } from "bun:test";
import type { ActionResult } from "@/lib/action-result";
import type { AdminPermission } from "@/lib/server/auth";
import {
  callsTo,
  fake,
  resetFakes,
  signIn,
  stub,
} from "@/lib/server/testing/setup";

const adminExtensions = await import("./admin/extensions");
const adminInternships = await import("./admin/internships");
const adminNotifications = await import("./admin/notifications");
const adminUploads = await import("./admin/uploads");
const adminUsers = await import("./admin/users");
const adminSettings = await import("./admin/settings");
const adminAudit = await import("./admin/audit");
const studentExtensions = await import("./student/extensions");
const studentInternship = await import("./student/internship");
const studentNotifications = await import("./student/notifications");
const studentUploads = await import("./student/uploads");
const onboarding = await import("./onboarding");

type AnyAction = () => Promise<ActionResult<unknown>>;

const project = {
  title: "Projeto",
  coordinatorName: "Coord",
  coordinatorEmail: "coord@ufsj.edu.br",
  coordinatorInstitution: "UFSJ",
  workPlan: "Plano",
};

function pdfForm() {
  const formData = new FormData();
  formData.append(
    "file",
    new File([new Uint8Array(10)], "a.pdf", { type: "application/pdf" }),
  );
  return formData;
}

/** Ações de professor e a permissão que cada uma exige (null = qualquer professor aprovado). */
const adminActions: [string, AdminPermission | null, AnyAction][] = [
  ["getAdminExtensionsAction", "canManageExtensao", () => adminExtensions.getAdminExtensionsAction({ page: 1, pageSize: 10 })],
  ["reviewExtensionProjectAction", "canManageExtensao", () => adminExtensions.reviewExtensionProjectAction("p1", { decision: "allow" })],
  ["reviewExtensionCertificateAction", "canManageExtensao", () => adminExtensions.reviewExtensionCertificateAction("p1", { decision: "allow", hours: 10 })],
  ["getAdminInternshipsAction", "canManageEstagio", () => adminInternships.getAdminInternshipsAction({ page: 1, pageSize: 10 })],
  ["reviewInternshipSubmissionAction", "canManageEstagio", () => adminInternships.reviewInternshipSubmissionAction("s1", new FormData())],
  ["reviewInternshipDocumentAction", "canManageEstagio", () => adminInternships.reviewInternshipDocumentAction("i1", "d1", { decision: "allow" })],
  ["setInternshipHoursAction", "canManageEstagio", () => adminInternships.setInternshipHoursAction("i1", { hours: 10 })],
  ["finalizeInternshipAction", "canManageEstagio", () => adminInternships.finalizeInternshipAction("i1", { status: "COMPLETED" })],
  ["getAdminUploadsAction", "canManageComplementar", () => adminUploads.getAdminUploadsAction({ page: 1, pageSize: 10 })],
  ["reviewCertificateAction", "canManageComplementar", () => adminUploads.reviewCertificateAction("c1", { decision: "allow", hours: 10 })],
  ["getUsersAction", "canManageUsers", () => adminUsers.getUsersAction({ page: 1, pageSize: 10 })],
  ["updateUserAccessAction", "canManageUsers", () => adminUsers.updateUserAccessAction({ userId: "u1", status: "APPROVED" })],
  ["getAdminNotificationCountsAction", null, () => adminNotifications.getAdminNotificationCountsAction()],
  ["getSettingsAction", "canManageUsers", () => adminSettings.getSettingsAction("mail.smtp")],
  ["saveSettingsAction", "canManageUsers", () => adminSettings.saveSettingsAction({ key: "hours", value: {} as never, expectedVersion: 0 })],
  ["startConnectionTestAction", "canManageUsers", () => adminSettings.startConnectionTestAction({ kind: "smtp", value: {} })],
  ["getConnectionTestResultAction", "canManageUsers", () => adminSettings.getConnectionTestResultAction("1")],
  ["getMailStatusAction", "canManageUsers", () => adminSettings.getMailStatusAction()],
  ["retryFailedMailJobsAction", "canManageUsers", () => adminSettings.retryFailedMailJobsAction({ queue: "send-mail" })],
  ["getSystemStatusAction", "canManageUsers", () => adminSettings.getSystemStatusAction()],
  ["runBackupNowAction", "canManageUsers", () => adminSettings.runBackupNowAction()],
  ["listAuditEventsAction", "canViewAuditLog", () => adminAudit.listAuditEventsAction({})],
  ["getAuditFacetsAction", "canViewAuditLog", () => adminAudit.getAuditFacetsAction()],
  ["listEntityHistoryAction", "canViewAuditLog", () => adminAudit.listEntityHistoryAction({ entityType: "User", entityId: "u1" })],
  ["verifyAuditChainAction", "canViewAuditLog", () => adminAudit.verifyAuditChainAction()],
];

const studentActions: [string, AnyAction][] = [
  ["getStudentExtensionsAction", () => studentExtensions.getStudentExtensionsAction()],
  ["createExtensionProjectAction", () => studentExtensions.createExtensionProjectAction(project)],
  ["resubmitExtensionProjectAction", () => studentExtensions.resubmitExtensionProjectAction("p1", project)],
  ["getStudentInternshipAction", () => studentInternship.getStudentInternshipAction()],
  ["createInternshipAction", () => studentInternship.createInternshipAction(pdfForm())],
  ["resubmitInternshipAction", () => studentInternship.resubmitInternshipAction(pdfForm())],
  ["getStudentNotificationCountsAction", () => studentNotifications.getStudentNotificationCountsAction()],
  ["markStudentNotificationsSeenAction", () => studentNotifications.markStudentNotificationsSeenAction("complementar")],
  ["getStudentUploadsAction", () => studentUploads.getStudentUploadsAction({})],
  ["deleteStudentUploadAction", () => studentUploads.deleteStudentUploadAction("c1")],
];

const NO_PERMISSIONS = {
  canManageComplementar: false,
  canManageExtensao: false,
  canManageEstagio: false,
  canManageUsers: false,
  canViewAuditLog: false,
};

function signInAdmin(permissions: Partial<typeof NO_PERMISSIONS>, accessStatus = "APPROVED") {
  signIn({ sub: "admin-1", role: "admin" });
  stub({
    "user.findUnique": {
      id: "admin-1",
      role: "ADMIN",
      accessStatus,
      ...NO_PERMISSIONS,
      ...permissions,
    },
  });
}

/** O acesso recusado vira um evento `denied` na auditoria, com o nome da action. */
function expectDeniedEvent(operation: string, status: number, actorId: string | null) {
  const events = callsTo("auditLog.create").map((args) => args.data);
  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    action: "access.denied",
    outcome: "denied",
    actorId,
    metadata: { operation, status },
  });
}

function statusOf(result: ActionResult<unknown>) {
  return result.ok ? 200 : result.status;
}

beforeEach(resetFakes);

describe("ações de professor", () => {
  for (const [name, permission, action] of adminActions) {
    describe(name, () => {
      test("sem sessão → 401", async () => {
        expect(statusOf(await action())).toBe(401);
        expectDeniedEvent(name, 401, null);
      });

      test("sessão de aluno → 403", async () => {
        signIn({ sub: "student-1", role: "student" });
        expect(statusOf(await action())).toBe(403);
      });

      test("professor ainda não aprovado → 403", async () => {
        signInAdmin({ ...NO_PERMISSIONS, canManageUsers: true }, "PENDING");
        expect(statusOf(await action())).toBe(403);
      });

      if (permission) {
        test(`professor sem ${permission} → 403`, async () => {
          // Todas as outras permissões, menos a exigida.
          signInAdmin({
            canManageComplementar: true,
            canManageExtensao: true,
            canManageEstagio: true,
            canManageUsers: true,
            canViewAuditLog: true,
            [permission]: false,
          });
          const result = await action();
          expect(statusOf(result)).toBe(403);
          // Só a leitura do próprio professor e o registro do acesso negado;
          // nada da modalidade é lido ou alterado.
          expect(new Set(fake.dbCalls.map((call) => call.op))).toEqual(
            new Set(["user.findUnique", "auditLog.create"]),
          );
          expectDeniedEvent(name, 403, "admin-1");
        });
      }
    });
  }
});

describe("ações de aluno", () => {
  for (const [name, action] of studentActions) {
    describe(name, () => {
      test("sem sessão → 401", async () => {
        expect(statusOf(await action())).toBe(401);
      });

      test("sessão de professor → 403", async () => {
        signIn({ sub: "admin-1", role: "admin" });
        expect(statusOf(await action())).toBe(403);
      });
    });
  }
});

describe("escopo do aluno: as consultas usam o id da sessão", () => {
  beforeEach(() => signIn({ sub: "student-1", role: "student" }));

  test("excluir certificado procura só entre os do aluno logado", async () => {
    const result = await studentUploads.deleteStudentUploadAction("cert-de-outro");
    expect(statusOf(result)).toBe(404);
    expect(callsTo("certificate.findFirst")[0].where.userId).toBe("student-1");
  });

  test("reenviar projeto de outro aluno → 404", async () => {
    stub({
      "extensionProject.findUnique": { id: "p1", userId: "outro-aluno", status: "REJECTED" },
    });
    const result = await studentExtensions.resubmitExtensionProjectAction("p1", project);
    expect(statusOf(result)).toBe(404);
    expect(callsTo("extensionProject.update")).toEqual([]);
  });

  test("marcar notificações como vistas altera só o próprio usuário", async () => {
    await studentNotifications.markStudentNotificationsSeenAction("estagio");
    expect(callsTo("user.update")[0].where).toEqual({ id: "student-1" });
  });

  test("o estágio consultado é o do aluno logado", async () => {
    await studentInternship.getStudentInternshipAction();
    expect(callsTo("internship.findFirst")[0].where).toEqual({ userId: "student-1" });
  });
});

describe("validação da entrada nas actions", () => {
  test("id vazio → 422 antes de consultar o banco", async () => {
    signIn({ sub: "student-1", role: "student" });
    const result = await studentUploads.deleteStudentUploadAction("   ");
    expect(statusOf(result)).toBe(422);
    expect(callsTo("certificate.findFirst")).toEqual([]);
  });

  test("recusa sem motivo → 422 com a issue no campo", async () => {
    signInAdmin({ canManageComplementar: true });
    const result = await adminUploads.reviewCertificateAction("c1", {
      decision: "deny",
      hours: 0,
    });
    expect(result).toMatchObject({
      ok: false,
      status: 422,
      issues: [{ path: "commentary", message: "Informe o motivo da recusa." }],
    });
  });

  test("aba de notificação inexistente → 422", async () => {
    signIn({ sub: "student-1", role: "student" });
    const result = await studentNotifications.markStudentNotificationsSeenAction(
      "inexistente" as never,
    );
    expect(statusOf(result)).toBe(422);
  });
});

describe("onboarding", () => {
  test("sem sessão → 401", async () => {
    expect(statusOf(await onboarding.markOnboardingSeenAction("student.estagio"))).toBe(401);
  });

  test("aluno não marca chave de professor → 403", async () => {
    signIn({ sub: "student-1", role: "student" });
    expect(statusOf(await onboarding.markOnboardingSeenAction("admin.usuarios"))).toBe(403);
  });

  test("chave já vista não é gravada de novo", async () => {
    signIn({ sub: "student-1", role: "student" });
    stub({ "user.findUnique": { onboardingSeen: ["student.estagio"] } });
    await onboarding.markOnboardingSeenAction("student.estagio");
    expect(callsTo("user.update")).toEqual([]);

    stub({ "user.findUnique": { onboardingSeen: [] } });
    await onboarding.markOnboardingSeenAction("student.estagio");
    expect(callsTo("user.update")[0]).toEqual({
      where: { id: "student-1" },
      data: { onboardingSeen: { push: "student.estagio" } },
    });
  });
});
