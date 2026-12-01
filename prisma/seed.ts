import { Prisma } from "@prisma/client";
import { db as prisma } from "../lib/db";

const TOTAL_STUDENTS = Number(process.env.SEED_STUDENTS ?? 120);
const CERTIFICATES_PER_STUDENT = Number(
  process.env.SEED_CERTIFICATES_PER_STUDENT ?? 18,
);
const BATCH_SIZE = Number(process.env.SEED_BATCH_SIZE ?? 400);
const RESET_DATA = (process.env.SEED_RESET ?? "true").toLowerCase() === "true";

const FIRST_ADMIN_EMAIL = "admin.inicial@ufsj.edu.br";

const CERTIFICATE_TITLES = [
  "Curso de Python",
  "Minicurso de Git e GitHub",
  "Oficina de React",
  "Evento de Inovacao",
  "Semana Academica de Computacao",
  "Projeto de Extensao em Comunidade",
  "Workshop de Design de Sistemas",
  "Curso de Banco de Dados",
  "Treinamento de Metodologia Cientifica",
  "Maratona de Programacao",
];

const CERTIFICATE_TYPES = ["COMPLEMENTAR"] as const;
const STATUS_POOL = ["PENDING", "APPROVED", "REJECTED"] as const;
const STATUS_WEIGHTS = [55, 35, 10];
const REVIEWED_STATUS_POOL = ["APPROVED", "REJECTED"] as const;
const REVIEWED_STATUS_WEIGHTS = [80, 20];
const COMPLEMENTAR_HOUR_TYPES = [
  "INICIACAO_CIENTIFICA",
  "MONITORIA",
  "ESTAGIO_NAO_OBRIGATORIO_TRAINEE",
  "CURSOS_LIVRES_CC",
  "PARTICIPACAO_EVENTOS",
  "ORGANIZACAO_EVENTOS",
  "APRESENTACAO_ARTIGO_COMPLETO",
  "APRESENTACAO_CURSO_CURTA_DURACAO",
  "REPRESENTACAO_ESTUDANTIL",
  "DOACAO_SANGUE",
] as const;

type StudentSeed = {
  id: string;
  email: string;
  name: string;
};

type CertificateStatus = (typeof STATUS_POOL)[number];
type CertificateType = (typeof CERTIFICATE_TYPES)[number];
type ComplementarHourTypeSeed =
  (typeof COMPLEMENTAR_HOUR_TYPES)[number];

type CertificateRow = {
  title: string;
  hours: number;
  certificatetype: CertificateType;
  fileUrl: string;
  fileId: string;
  status: CertificateStatus;
  feedback: string | null;
  userId: string;
  aiStatus: "QUEUED" | "PROCESSING" | "COMPLETED" | "FAILED";
  aiSuggestedTitle: string | null;
  aiSuggestedHours: number | null;
  aiSuggestedHourType: ComplementarHourTypeSeed | null;
  aiFeedback: string | null;
  createdAt: Date;
  updatedAt: Date;
  aiDecision: CertificateStatus;
  aiRaw: Prisma.InputJsonValue | typeof Prisma.DbNull;
};

function randomFrom<T>(items: readonly T[]) {
  return items[Math.floor(Math.random() * items.length)] as T;
}

function weightedStatus() {
  const roll = Math.random() * 100;
  let acc = 0;

  for (let i = 0; i < STATUS_POOL.length; i += 1) {
    acc += STATUS_WEIGHTS[i] ?? 0;
    if (roll <= acc) return STATUS_POOL[i];
  }

  return "PENDING";
}

function weightedReviewedStatus() {
  const roll = Math.random() * 100;
  let acc = 0;

  for (let i = 0; i < REVIEWED_STATUS_POOL.length; i += 1) {
    acc += REVIEWED_STATUS_WEIGHTS[i] ?? 0;
    if (roll <= acc) return REVIEWED_STATUS_POOL[i];
  }

  return "APPROVED";
}

function randomDateInLastMonths(months = 18) {
  const now = Date.now();
  const span = months * 30 * 24 * 60 * 60 * 1000;
  return new Date(now - Math.floor(Math.random() * span));
}

function slugify(input: string) {
  return input
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

async function createBaseUsers() {
  const firstAdmin = await prisma.user.upsert({
    where: { email: FIRST_ADMIN_EMAIL },
    update: {
      name: "Admin Inicial",
      role: "ADMIN",
      accessStatus: "APPROVED",
      reviewedAt: new Date(),
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
      canViewAuditLog: true,
    },
    create: {
      name: "Admin Inicial",
      email: FIRST_ADMIN_EMAIL,
      role: "ADMIN",
      accessStatus: "APPROVED",
      reviewedAt: new Date(),
      canManageComplementar: true,
      canManageExtensao: true,
      canManageEstagio: true,
      canManageUsers: true,
      canViewAuditLog: true,
    },
  });

  const admin = await prisma.user.upsert({
    where: { email: "admin@ufsj.edu.br" },
    update: {
      name: "Admin UFSJ",
      role: "ADMIN",
      accessStatus: "APPROVED",
      reviewedAt: new Date(),
      canManageComplementar: false,
      canManageExtensao: false,
      canManageEstagio: false,
      canManageUsers: false,
      canViewAuditLog: false,
    },
    create: {
      name: "Admin UFSJ",
      email: "admin@ufsj.edu.br",
      role: "ADMIN",
      accessStatus: "APPROVED",
      reviewedAt: new Date(),
      canManageComplementar: false,
      canManageExtensao: false,
      canManageEstagio: false,
      canManageUsers: false,
      canViewAuditLog: false,
    },
  });

  const reviewer = await prisma.user.upsert({
    where: { email: "coordenacao@ufsj.edu.br" },
    update: {
      name: "Coordenacao UFSJ",
      role: "ADMIN",
      accessStatus: "APPROVED",
      reviewedAt: new Date(),
      canManageComplementar: false,
      canManageExtensao: false,
      canManageEstagio: false,
      canManageUsers: false,
      canViewAuditLog: false,
    },
    create: {
      name: "Coordenacao UFSJ",
      email: "coordenacao@ufsj.edu.br",
      role: "ADMIN",
      accessStatus: "APPROVED",
      reviewedAt: new Date(),
      canManageComplementar: false,
      canManageExtensao: false,
      canManageEstagio: false,
      canManageUsers: false,
      canViewAuditLog: false,
    },
  });

  await prisma.user.upsert({
    where: { email: "pendente.solicitacao@aluno.ufsj.edu.br" },
    update: {
      name: "Solicitacao Pendente",
      role: "STUDENT",
      accessStatus: "PENDING",
      reviewedAt: null,
    },
    create: {
      name: "Solicitacao Pendente",
      email: "pendente.solicitacao@aluno.ufsj.edu.br",
      role: "STUDENT",
      accessStatus: "PENDING",
    },
  });

  await prisma.user.upsert({
    where: { email: "solicitacao.rejeitada@aluno.ufsj.edu.br" },
    update: {
      name: "Solicitacao Rejeitada",
      role: "STUDENT",
      accessStatus: "REJECTED",
      reviewedAt: new Date(),
    },
    create: {
      name: "Solicitacao Rejeitada",
      email: "solicitacao.rejeitada@aluno.ufsj.edu.br",
      role: "STUDENT",
      accessStatus: "REJECTED",
      reviewedAt: new Date(),
    },
  });

  await prisma.systemConfig.upsert({
    where: { id: "current_config" },
    update: {
      tunedTextModel: "tunedModels/gemini-ufsj-texto-v1",
    },
    create: {
      id: "current_config",
      tunedTextModel: "tunedModels/gemini-ufsj-texto-v1",
    },
  });

  return [firstAdmin, admin, reviewer];
}

async function createStudents(total: number) {
  const students: StudentSeed[] = [];

  for (let i = 1; i <= total; i += 1) {
    const name = `Aluno ${String(i).padStart(4, "0")}`;
    const email = `aluno${String(i).padStart(4, "0")}@aluno.ufsj.edu.br`;

    const user = await prisma.user.upsert({
      where: { email },
      update: {
        name,
        role: "STUDENT",
        accessStatus: "APPROVED",
        reviewedAt: new Date(),
      },
      create: {
        name,
        email,
        role: "STUDENT",
        accessStatus: "APPROVED",
        reviewedAt: new Date(),
      },
      select: { id: true, email: true, name: true },
    });

    students.push({
      id: user.id,
      email: user.email,
      name: user.name ?? name,
    });
  }

  return students;
}

async function createCertificates(students: StudentSeed[], perStudent: number) {
  const rows: CertificateRow[] = [];
  const DAY = 86400000;

  for (const [studentIndex, student] of students.entries()) {
    const isReviewedOnlyStudent = studentIndex % 3 === 0;

    for (let i = 1; i <= perStudent; i += 1) {
      const title = randomFrom(CERTIFICATE_TITLES);
      const type = CERTIFICATE_TYPES[i % CERTIFICATE_TYPES.length];
      const mustForcePending = !isReviewedOnlyStudent && i === 1;

      let status: CertificateStatus;
      if (isReviewedOnlyStudent) {
        status = weightedReviewedStatus();
      } else {
        status = mustForcePending ? "PENDING" : weightedStatus();
      }

      let createdAt = randomDateInLastMonths(24);

      if (status === "PENDING" && mustForcePending) {
        switch (studentIndex % 4) {
          case 0:
            // Hoje ou ontem
            createdAt = new Date(
              Date.now() - Math.floor(Math.random() * 2) * DAY,
            );
            break;

          case 1:
            // Exatamente no limite (15 dias)
            createdAt = new Date(Date.now() - 15 * DAY);
            break;

          case 2:
            // Dentro do prazo (10–14 dias)
            createdAt = new Date(
              Date.now() - (10 + Math.floor(Math.random() * 5)) * DAY,
            );
            break;

          default:
            // Fora do prazo (16–25 dias)
            createdAt = new Date(
              Date.now() - (16 + Math.floor(Math.random() * 10)) * DAY,
            );
            break;
        }
      }

      const updatedAt =
        status === "PENDING"
          ? createdAt
          : new Date(
              createdAt.getTime() + Math.floor(Math.random() * 10) * DAY,
            );

      const baseSlug = slugify(`${student.email}-${title}-${i}`);

      const aiStatusIndex =
        (studentIndex * perStudent + i - 1) % 100;
      const aiStatus =
        aiStatusIndex < 95
          ? "COMPLETED"
          : aiStatusIndex < 97
            ? "QUEUED"
            : aiStatusIndex < 99
              ? "PROCESSING"
              : "FAILED";

      const aiSuggestedHours = Math.min(120, Math.max(1, 8 + (i % 25)));
      const aiSuggestedHourType =
        aiStatus === "COMPLETED"
          ? COMPLEMENTAR_HOUR_TYPES[(studentIndex + i) % COMPLEMENTAR_HOUR_TYPES.length]
          : null;

      const aiDecision =
        aiStatus === "COMPLETED" ? weightedStatus() : "PENDING";

      const aiRaw: Prisma.InputJsonValue | null =
        aiStatus === "COMPLETED"
          ? {
              raw_text:
                "Certificado de participação em atividade acadêmica\n" +
                `Título: ${title}\n` +
                `Carga horária: ${aiSuggestedHours} horas\n` +
                `Aluno: ${student.name}\n` +
                "Instituição emissora: UFSJ",
              is_certificate: true,
              legible: true,
              student_name_on_document: student.name,
              student_name_matches: true,
              issuer: "UFSJ",
              activity_period: "Semestre vigente",
              has_signature: true,
              signature_verifiable: null,
              certificate_type: "COMPLEMENTAR",
              complementar_hour_type: aiSuggestedHourType,
              title,
              hours_on_document: aiSuggestedHours,
              units: null,
              reasons:
                aiDecision === "APPROVED"
                  ? [
                      "Documento legível e com assinatura.",
                      "A atividade corresponde ao tipo sugerido pela análise.",
                      "A carga horária indicada foi identificada no certificado.",
                    ]
                  : aiDecision === "REJECTED"
                    ? [
                        "Não foi possível validar a atividade indicada.",
                        "A assinatura ou a identificação do participante não está clara.",
                      ]
                    : [
                        "A análise encontrou evidências suficientes para encaminhamento.",
                        "A decisão final depende da revisão do administrador.",
                      ],
              valid:
                aiDecision === "APPROVED"
                  ? true
                  : aiDecision === "REJECTED"
                    ? false
                    : null,
              confidence: Number((0.65 + (i % 30) / 100).toFixed(2)),
              suggested_hours: aiSuggestedHours,
              already_approved_hours_same_type: 0,
              decision: aiDecision,
              model_used: "gemini-seed-test",
            }
          : null;

      const aiFeedback =
        aiStatus === "COMPLETED"
          ? aiDecision === "APPROVED"
            ? [
                "- Documento legível e com assinatura.",
                "- A atividade corresponde ao tipo sugerido pela análise.",
                "- A carga horária indicada foi identificada no certificado.",
              ].join("\n")
            : aiDecision === "REJECTED"
              ? [
                  "- Não foi possível validar a atividade indicada.",
                  "- A assinatura ou a identificação do participante não está clara.",
                ].join("\n")
              : [
                  "- A análise encontrou evidências suficientes para encaminhamento.",
                  "- A decisão final depende da revisão do administrador.",
                ].join("\n")
          : aiStatus === "FAILED"
            ? "Não foi possível concluir a análise. Solicite uma revisão manual do certificado."
            : null;

      rows.push({
        title,
        hours: 10 + Math.floor(Math.random() * 71),
        certificatetype: type,
        fileUrl: `https://drive.google.com/file/d/${baseSlug}/view`,
        fileId: baseSlug,
        status,
        feedback:
          status === "REJECTED"
            ? "Documento ilegivel ou informacoes incompletas."
            : null,
        userId: student.id,
        aiStatus,
        aiSuggestedTitle: aiStatus === "COMPLETED" ? title : null,
        aiSuggestedHours: aiStatus === "COMPLETED" ? aiSuggestedHours : null,
        aiSuggestedHourType,
        aiFeedback,
        aiDecision,
        aiRaw: aiRaw ?? Prisma.DbNull,
        createdAt,
        updatedAt,
      });
    }

  }

  for (let i = 0; i < rows.length; i += BATCH_SIZE) {
    await prisma.certificate.createMany({
      data: rows.slice(i, i + BATCH_SIZE),
    });
  }

  return rows.length;
}

const EXTENSION_PROJECT_TITLES = [
  "Programa de Extensão em Educação Digital",
  "Projeto Comunidade e Tecnologia",
  "Ação de Extensão em Software Livre",
  "Programa de Inclusão Digital",
  "Projeto de Extensão em Robótica Educacional",
];

const COORDINATOR_NAMES = [
  "Prof. Dr. Carlos Almeida",
  "Profa. Dra. Mariana Costa",
  "Prof. Dr. Rafael Souza",
  "Profa. Dra. Juliana Lima",
];

async function createExtensionProjects(students: StudentSeed[]) {
  let total = 0;

  for (const [studentIndex, student] of students.entries()) {
    if (studentIndex % 3 !== 0) continue;

    const scenario = Math.floor(studentIndex / 3) % 4;
    const title = randomFrom(EXTENSION_PROJECT_TITLES);
    const coordinatorName = randomFrom(COORDINATOR_NAMES);
    const createdAt = randomDateInLastMonths(12);
    const baseSlug = slugify(`${student.email}-${title}-extensao`);

    const projectData = {
      userId: student.id,
      title,
      coordinatorName,
      coordinatorEmail: `${slugify(coordinatorName)}@ufsj.edu.br`,
      coordinatorInstitution: "UFSJ",
      workPlan:
        "Atividades de extensão junto à comunidade, com encontros quinzenais e relatórios de acompanhamento.",
      createdAt,
      updatedAt: createdAt,
    } satisfies Omit<Prisma.ExtensionProjectUncheckedCreateInput, "status">;

    if (scenario === 0) {
      await prisma.extensionProject.create({
        data: { ...projectData, status: "PENDING" },
      });
    } else if (scenario === 1) {
      await prisma.extensionProject.create({
        data: { ...projectData, status: "ACTIVE" },
      });
    } else if (scenario === 2) {
      const project = await prisma.extensionProject.create({
        data: { ...projectData, status: "ACTIVE" },
      });
      await prisma.certificate.create({
        data: {
          title,
          certificatetype: "EXTENSAO",
          fileUrl: `https://drive.google.com/file/d/${baseSlug}/view`,
          fileId: baseSlug,
          status: "PENDING",
          userId: student.id,
          extensionProjectId: project.id,
        },
      });
    } else {
      const project = await prisma.extensionProject.create({
        data: { ...projectData, status: "COMPLETED" },
      });
      await prisma.certificate.create({
        data: {
          title,
          certificatetype: "EXTENSAO",
          hours: 40,
          fileUrl: `https://drive.google.com/file/d/${baseSlug}/view`,
          fileId: baseSlug,
          status: "APPROVED",
          userId: student.id,
          extensionProjectId: project.id,
        },
      });
    }

    total += 1;
  }

  return total;
}

async function cleanSeededData() {
  await prisma.certificate.deleteMany({
    where: {
      OR: [
        { user: { email: { startsWith: "aluno" } } },
        { user: { email: { startsWith: "pendente.solicitacao" } } },
        { user: { email: { startsWith: "solicitacao.rejeitada" } } },
        { user: { email: FIRST_ADMIN_EMAIL } },
        { user: { email: "admin@ufsj.edu.br" } },
        { user: { email: "coordenacao@ufsj.edu.br" } },
      ],
    },
  });

  await prisma.user.deleteMany({
    where: {
      OR: [
        { email: { startsWith: "aluno" } },
        { email: { startsWith: "pendente.solicitacao" } },
        { email: { startsWith: "solicitacao.rejeitada" } },
        { email: FIRST_ADMIN_EMAIL },
        { email: "admin@ufsj.edu.br" },
        { email: "coordenacao@ufsj.edu.br" },
      ],
    },
  });
}

export async function seed() {
  if (!Number.isFinite(TOTAL_STUDENTS) || TOTAL_STUDENTS <= 0) {
    throw new Error("SEED_STUDENTS must be a positive number");
  }

  if (
    !Number.isFinite(CERTIFICATES_PER_STUDENT) ||
    CERTIFICATES_PER_STUDENT <= 0
  ) {
    throw new Error("SEED_CERTIFICATES_PER_STUDENT must be a positive number");
  }

  if (!Number.isFinite(BATCH_SIZE) || BATCH_SIZE <= 0) {
    throw new Error("SEED_BATCH_SIZE must be a positive number");
  }

  if (RESET_DATA) {
    await cleanSeededData();
  }

  await createBaseUsers();
  const students = await createStudents(TOTAL_STUDENTS);
  const certificatesTotal = await createCertificates(
    students,
    CERTIFICATES_PER_STUDENT,
  );
  const extensionProjectsTotal = await createExtensionProjects(students);

  console.log("Seed finished:");
  console.log(`- students: ${students.length}`);
  console.log(`- certificates: ${certificatesTotal}`);
  console.log(`- extension projects: ${extensionProjectsTotal}`);
  console.log(`- batch size: ${BATCH_SIZE}`);
  console.log(`- first admin: ${FIRST_ADMIN_EMAIL}`);
}

seed()
  .catch((error) => {
    console.error("Erro ao executar seed:", error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
