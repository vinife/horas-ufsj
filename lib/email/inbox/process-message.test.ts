import { beforeEach, describe, expect, test } from "bun:test";
import MailComposer from "nodemailer/lib/mail-composer";
import type { MailboxConfig } from "../config";
import {
  MAX_INBOUND_ATTEMPTS,
  processMessage,
  type InboundRecord,
  type InboxDeps,
} from "./process-message";

const mailbox: MailboxConfig = {
  id: "complementar",
  modality: "COMPLEMENTAR",
  importerEmail: "atvcomp_ccomp@ufsj.edu.br",
  host: "imap.exemplo.com",
  port: 993,
  secure: true,
  user: "u",
  pass: "p",
  folder: "INBOX",
  pollIntervalMs: 60_000,
  requireSenderAuth: false,
};

const STUDENT = { id: "user-1", name: "Ana", email: "ana@aluno.ufsj.edu.br" };
const PDF = { filename: "palestra.pdf", content: Buffer.from("%PDF-1.4"), contentType: "application/pdf" };

async function buildEmail(options: {
  from?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
  headers?: Record<string, string>;
}) {
  return new MailComposer({
    from: options.from ?? STUDENT.email,
    to: "horas@ufsj.edu.br",
    subject: "Certificado",
    text: "Segue o certificado.",
    messageId: "<msg-1@exemplo>",
    attachments: options.attachments ?? [],
    headers: options.headers,
  })
    .compile()
    .build();
}

type Row = InboundRecord & Record<string, unknown>;

function createFakes() {
  const rows = new Map<string, Row>();
  const events: string[] = [];
  const state = {
    rows,
    events,
    nextCertificate: 1,
    enqueueAccepted: true,
    certificateResult: null as null | { ok: false; reason: string },
  };
  const deps: InboxDeps = {
    log: { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined },
    store: {
      find: async (mailboxId, messageId) => {
        const row = rows.get(`${mailboxId}|${messageId}`);
        return row ? { ...row, certificateIds: [...row.certificateIds] } : null;
      },
      create: async ({ record, mailboxId, messageId, attempts }) => {
        const row: Row = {
          id: `rec-${rows.size + 1}`,
          status: "PROCESSING",
          attempts,
          certificateIds: [],
          ...record,
        };
        rows.set(`${mailboxId}|${messageId}`, row);
        return { ...row };
      },
      update: async (id, data) => {
        const row = [...rows.values()].find((r) => r.id === id)!;
        Object.assign(row, data);
      },
    },
    findStudentByEmail: async (email) => (email === STUDENT.email ? STUDENT : null),
    createCertificate: async () => {
      if (state.certificateResult) return state.certificateResult;
      const id = `cert-${state.nextCertificate++}`;
      events.push(`create:${id}`);
      return { ok: true, id };
    },
    enqueueCertificate: async (id) => {
      events.push(`enqueue:${id}`);
      return state.enqueueAccepted;
    },
    markSeen: async (uid) => {
      events.push(`seen:${uid}`);
    },
  };
  return { deps, state };
}

function message(source: Buffer, uid = 7) {
  return {
    uid,
    uidValidity: BigInt(1),
    messageId: "<msg-1@exemplo>",
    loadSource: async () => source,
  };
}

describe("processMessage", () => {
  let fakes: ReturnType<typeof createFakes>;
  beforeEach(() => {
    fakes = createFakes();
  });

  test("cria um certificado por anexo válido e só marca como lido depois de enfileirar", async () => {
    const source = await buildEmail({
      attachments: [PDF, { ...PDF, filename: "curso.pdf" }],
    });
    const outcome = await processMessage(mailbox, message(source), fakes.deps);

    expect(outcome).toBe("enqueued");
    expect(fakes.state.events).toEqual([
      "create:cert-1",
      "create:cert-2",
      "enqueue:cert-1",
      "enqueue:cert-2",
      "seen:7",
    ]);
    const row = [...fakes.state.rows.values()][0];
    expect(row).toMatchObject({
      status: "ENQUEUED",
      certificateIds: ["cert-1", "cert-2"],
      userId: STUDENT.id,
      fromAddress: STUDENT.email,
      subject: "Certificado",
    });
  });

  test("e-mail já processado é ignorado (só marca como lido)", async () => {
    const source = await buildEmail({ attachments: [PDF] });
    await processMessage(mailbox, message(source), fakes.deps);
    fakes.state.events.length = 0;

    const outcome = await processMessage(mailbox, message(source, 8), fakes.deps);
    expect(outcome).toBe("skipped");
    expect(fakes.state.events).toEqual(["seen:8"]);
  });

  test("remetente desconhecido é recusado", async () => {
    const source = await buildEmail({ from: "estranho@gmail.com", attachments: [PDF] });
    const outcome = await processMessage(mailbox, message(source), fakes.deps);

    expect(outcome).toBe("rejected");
    expect(fakes.state.events).toEqual(["seen:7"]);
    expect([...fakes.state.rows.values()][0]).toMatchObject({
      status: "REJECTED",
      reason: "Remetente não cadastrado como aluno aprovado no Horas UFSJ.",
    });
  });

  test("sem anexo válido é recusado com o motivo", async () => {
    const source = await buildEmail({
      attachments: [{ filename: "planilha.xlsx", content: Buffer.from("x"), contentType: "application/vnd.ms-excel" }],
    });
    const outcome = await processMessage(mailbox, message(source), fakes.deps);

    expect(outcome).toBe("rejected");
    const row = [...fakes.state.rows.values()][0];
    expect(row.reason).toContain("planilha.xlsx (formato não aceito)");
    expect(row.userId).toBe(STUDENT.id);
  });

  test("limite de horas atingido vira recusa", async () => {
    fakes.state.certificateResult = { ok: false, reason: "Limite de 270h para complementar já foi atingido." };
    const source = await buildEmail({ attachments: [PDF] });
    const outcome = await processMessage(mailbox, message(source), fakes.deps);

    expect(outcome).toBe("rejected");
    expect([...fakes.state.rows.values()][0].reason).toContain("Limite de 270h");
  });

  test("falha ao enfileirar: não marca como lido e não recria o certificado na nova tentativa", async () => {
    const source = await buildEmail({ attachments: [PDF] });
    fakes.state.enqueueAccepted = false;

    expect(await processMessage(mailbox, message(source), fakes.deps)).toBe("failed");
    expect(fakes.state.events).toEqual(["create:cert-1", "enqueue:cert-1"]);
    expect([...fakes.state.rows.values()][0]).toMatchObject({
      status: "FAILED",
      certificateIds: ["cert-1"],
    });

    fakes.state.events.length = 0;
    fakes.state.enqueueAccepted = true;
    expect(await processMessage(mailbox, message(source), fakes.deps)).toBe("enqueued");
    expect(fakes.state.events).toEqual(["enqueue:cert-1", "seen:7"]);
  });

  test("desiste depois do número máximo de tentativas", async () => {
    const source = await buildEmail({ attachments: [PDF] });
    fakes.state.enqueueAccepted = false;
    for (let i = 0; i < MAX_INBOUND_ATTEMPTS - 1; i++) {
      expect(await processMessage(mailbox, message(source), fakes.deps)).toBe("failed");
    }
    expect(await processMessage(mailbox, message(source), fakes.deps)).toBe("gave-up");
    expect(fakes.state.events.at(-1)).toBe("seen:7");
  });

  test("e-mail malformado conta tentativa em vez de repetir para sempre", async () => {
    const broken = {
      ...message(Buffer.from("")),
      loadSource: async () => {
        throw new Error("conexão caiu");
      },
    };
    expect(await processMessage(mailbox, broken, fakes.deps)).toBe("failed");
    expect([...fakes.state.rows.values()][0]).toMatchObject({
      status: "FAILED",
      attempts: 1,
      reason: "conexão caiu",
    });
  });

  describe("com autenticação do remetente exigida", () => {
    const strict: MailboxConfig = { ...mailbox, requireSenderAuth: true, authservId: "mx.google.com" };

    test("From forjado (sem DKIM/DMARC) é recusado e nada é criado", async () => {
      const source = await buildEmail({
        attachments: [PDF],
        headers: {
          "Authentication-Results": "mx.google.com; dkim=fail header.d=aluno.ufsj.edu.br; dmarc=fail header.from=aluno.ufsj.edu.br",
        },
      });
      expect(await processMessage(strict, message(source), fakes.deps)).toBe("rejected");
      expect(fakes.state.events).toEqual(["seen:7"]);
      expect([...fakes.state.rows.values()][0].reason).toContain("não autenticado");
    });

    test("DMARC aprovado pelo nosso servidor é aceito", async () => {
      const source = await buildEmail({
        attachments: [PDF],
        headers: {
          "Authentication-Results": "mx.google.com; dkim=pass header.i=@aluno.ufsj.edu.br header.d=aluno.ufsj.edu.br; spf=pass; dmarc=pass (p=REJECT) header.from=aluno.ufsj.edu.br",
        },
      });
      expect(await processMessage(strict, message(source), fakes.deps)).toBe("enqueued");
    });
  });
});
