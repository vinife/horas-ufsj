/**
 * Fakes compartilhados pelos testes do servidor (somente `bun test`).
 *
 * `mock.module` do Bun vale para o processo inteiro, então todos os arquivos
 * de teste registram os MESMOS mocks a partir deste módulo e só mudam o
 * estado mutável abaixo, que é zerado por `resetFakes()` em cada teste.
 *
 * Uso: `import { fake, resetFakes } from "@/lib/server/testing/setup";` no
 * topo do teste e `await import(...)` do módulo testado depois disso.
 */
/* eslint-disable @typescript-eslint/no-explicit-any --
   fake do Prisma: os argumentos e respostas de cada operação são dinâmicos. */
import { mock } from "bun:test";
import type { SessionPayload } from "@/lib/session";
import { SETTINGS, type SettingKey, type SettingValues } from "@/lib/settings/registry";

type Handler = (args: any) => unknown;
type DbCall = { op: string; args: any };

export type FakeSession = Omit<SessionPayload, "provider"> &
  Partial<Pick<SessionPayload, "provider">>;

export const fake = {
  /** Respostas do banco por operação, ex.: `"certificate.findFirst"`. */
  stubs: {} as Record<string, Handler>,
  /** Todas as chamadas ao banco, na ordem em que aconteceram. */
  dbCalls: [] as DbCall[],
  /** Transações executadas (lista de operações de cada uma). */
  transactions: [] as string[][],

  sessionCookie: undefined as string | undefined,
  session: null as SessionPayload | null,
  /** Sessões criadas por `createSession` (login). */
  createdSessions: [] as SessionPayload[],

  emails: [] as { to: string; subject: string; html: string }[],
  milestoneChecks: [] as string[],
  enqueuedCertificates: [] as string[],
  enqueueAccepted: true,
  driveUploads: [] as string[],
  driveRemovals: [] as string[],
  driveRemoveError: null as Error | null,
  /** Configurações em vigor (Configurações do sistema); ausente = padrão. */
  settings: {} as Partial<SettingValues>,
};

export function resetFakes() {
  fake.stubs = {};
  fake.dbCalls = [];
  fake.transactions = [];
  fake.sessionCookie = undefined;
  fake.session = null;
  fake.createdSessions = [];
  fake.emails = [];
  fake.milestoneChecks = [];
  fake.enqueuedCertificates = [];
  fake.enqueueAccepted = true;
  fake.driveUploads = [];
  fake.driveRemovals = [];
  fake.driveRemoveError = null;
  fake.settings = {};
}

/** Valor padrão de uma configuração, para alterar só um campo nos testes. */
export function settingDefaults<K extends SettingKey>(key: K): SettingValues[K] {
  return SETTINGS[key].defaults() as SettingValues[K];
}

/** Define a resposta de uma ou mais operações do banco. */
export function stub(handlers: Record<string, Handler | unknown>) {
  for (const [op, value] of Object.entries(handlers)) {
    fake.stubs[op] =
      typeof value === "function" ? (value as Handler) : () => value;
  }
}

/** Chamadas a uma operação específica, ex.: `callsTo("certificate.update")`. */
export function callsTo(op: string) {
  return fake.dbCalls.filter((call) => call.op === op).map((call) => call.args);
}

/** Simula um login: cookie presente e sessão válida no Redis. */
export function signIn(session: FakeSession) {
  fake.sessionCookie = "session-id";
  fake.session = { provider: "institucional", ...session };
}

function modelProxy(model: string) {
  return new Proxy(
    {},
    {
      get(_target, method: string) {
        const op = `${model}.${method}`;
        return (args: any) => {
          fake.dbCalls.push({ op, args });
          const handler = fake.stubs[op];
          const promise = Promise.resolve(handler ? handler(args) : null);
          // Identifica a operação quando ela é passada para `$transaction([...])`.
          return Object.assign(promise, { op });
        };
      },
    },
  );
}

export const fakeDb: any = new Proxy(
  {},
  {
    get(_target, key: string) {
      if (key === "$transaction") {
        return async (input: unknown) => {
          if (Array.isArray(input)) {
            fake.transactions.push(input.map((operation) => operation.op));
            return Promise.all(input);
          }
          const start = fake.dbCalls.length;
          const result = await (input as (tx: unknown) => unknown)(fakeDb);
          fake.transactions.push(
            fake.dbCalls.slice(start).map((call) => call.op),
          );
          return result;
        };
      }
      // Evita que o Proxy seja tratado como "thenable" por `await`.
      if (key === "then") return undefined;
      return modelProxy(key);
    },
  },
);

const fakeDrive = {
  files: {
    create: async ({ requestBody }: { requestBody: { name: string } }) => {
      fake.driveUploads.push(requestBody.name);
      return {
        data: {
          id: `drive-${fake.driveUploads.length}`,
          webViewLink: `https://drive.google.com/file/d/drive-${fake.driveUploads.length}/view`,
        },
      };
    },
  },
};

mock.module("server-only", () => ({}));

mock.module("@/lib/db", () => ({ db: fakeDb }));

const notInTests = () => {
  throw new Error("não disponível nos testes do servidor");
};

mock.module("@/lib/settings/server", () => ({
  SETTINGS_CHANGED_CHANNEL: "settings:changed",
  getSetting: async (key: SettingKey) => fake.settings[key] ?? settingDefaults(key),
  getSettingForClient: notInTests,
  getSettingVersions: notInTests,
  saveSetting: notInTests,
  importSettingsFromEnv: notInTests,
}));

mock.module("@/lib/session", () => ({
  getSession: async () => fake.session,
  createSession: async (payload: SessionPayload) => {
    fake.createdSessions.push(payload);
    return { id: `session-${fake.createdSessions.length}`, expiresAt: new Date(Date.now() + 60_000) };
  },
}));

mock.module("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) =>
      name === "session" && fake.sessionCookie
        ? { value: fake.sessionCookie }
        : undefined,
  }),
}));

mock.module("@/lib/drive", () => ({
  getDriveClient: async () => fakeDrive,
  ensureStudentFolder: async (_drive: unknown, name: string) => ({ id: `folder-${name}` }),
  ensureChildFolder: async (_drive: unknown, parent: { id: string }, name: string) => ({
    id: `${parent.id}/${name}`,
  }),
  removeFileFromDrive: async (_drive: unknown, fileId: string) => {
    if (fake.driveRemoveError) throw fake.driveRemoveError;
    fake.driveRemovals.push(fileId);
  },
  getDriveFileIdFromUrl: (url: string) => /\/d\/([^/]+)/.exec(url)?.[1] ?? null,
  getErrorMessage: (error: unknown) =>
    error instanceof Error ? error.message : "Erro desconhecido.",
}));

mock.module("@/lib/email/queue", () => ({
  SEND_MAIL_QUEUE: "send-mail",
  SEND_MAIL_ATTEMPTS: 5,
  sendMailQueue: {},
  enqueueMail: async (email: { to: string; subject: string; html: string }) => {
    fake.emails.push(email);
  },
}));

mock.module("@/lib/email/hour-milestones", () => ({
  notifyHourMilestones: async (userId: string) => {
    fake.milestoneChecks.push(userId);
  },
}));

mock.module("@/lib/queue", () => ({
  enqueueCertificate: async (id: string) => {
    fake.enqueuedCertificates.push(id);
    return fake.enqueueAccepted;
  },
}));
