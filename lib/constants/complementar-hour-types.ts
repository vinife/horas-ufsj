import type { ComplementarHourType } from "@prisma/client";

export const COMPLEMENTAR_HOUR_TYPE_LABELS: Record<
  ComplementarHourType,
  string
> = {
  INICIACAO_CIENTIFICA: "Projetos e/ou programas de iniciação científica",
  MONITORIA: "Projetos e/ou programas de monitoria",
  ESTAGIO_NAO_OBRIGATORIO_TRAINEE:
    "Estágio não obrigatório ou trainee em Empresa Júnior",
  CERTIFICACAO_LINGUA_ESTRANGEIRA: "Certificação em língua estrangeira",
  CURSO_IDIOMAS: "Curso de idiomas",
  CURSOS_LIVRES_CC:
    "Cursos livres, presenciais ou online, na área de Ciência da Computação",
  CERTIFICACAO_TECNOLOGIA_CC:
    "Certificação oficial em linguagens/tecnologias/metodologias de CC",
  GRUPO_ESTUDO_CC: "Participação em grupo de estudo na área de CC",
  PARTICIPACAO_EVENTOS: "Participação em eventos",
  ORGANIZACAO_EVENTOS: "Organização de eventos",
  PUBLICACAO_ARTIGO_COMPLETO:
    "Publicação de artigo completo em congresso ou periódico (qualis A/B)",
  APRESENTACAO_ARTIGO_COMPLETO:
    "Apresentação de artigo completo em congresso/simpósio (qualis A/B)",
  APRESENTACAO_CURSO_CURTA_DURACAO: "Apresentação de curso de curta duração",
  EQUIPE_COMPETICAO_UFSJ: "Participação de equipe de competição da UFSJ",
  COMPETICAO_EQUIPE_REGISTRADA_UFSJ:
    "Participação em competição por equipe registrada na UFSJ",
  REPRESENTACAO_ESTUDANTIL: "Representação estudantil",
  DIRETORIA_ATLETICA: "Participação na diretoria da Atlética",
  PET_GET: "Programa / Grupo de Educação Tutorial (PET/GET)",
  COMPETICAO_ATLETICA: "Participação em competição pela Atlética",
  GESTAO_EMPRESA_JUNIOR: "Participação em cargos de gestão da Empresa Júnior",
  DOACAO_SANGUE: "Doação de sangue para fundação pública",
};

/**
 * Teto total por tipo no curso. `null` = sem teto explícito (Anexo I, IN 01/2024
 * CCOMP). É o valor PADRÃO: o valor em vigor vem de getSetting("hours").
 */
export const COMPLEMENTAR_HOUR_TYPE_CAPS: Record<
  ComplementarHourType,
  number | null
> = {
  INICIACAO_CIENTIFICA: null,
  MONITORIA: 180,
  ESTAGIO_NAO_OBRIGATORIO_TRAINEE: 180,
  CERTIFICACAO_LINGUA_ESTRANGEIRA: 45,
  CURSO_IDIOMAS: 30,
  CURSOS_LIVRES_CC: 45,
  CERTIFICACAO_TECNOLOGIA_CC: 90,
  GRUPO_ESTUDO_CC: 60,
  PARTICIPACAO_EVENTOS: 30,
  ORGANIZACAO_EVENTOS: 60,
  PUBLICACAO_ARTIGO_COMPLETO: null,
  APRESENTACAO_ARTIGO_COMPLETO: null,
  APRESENTACAO_CURSO_CURTA_DURACAO: 30,
  EQUIPE_COMPETICAO_UFSJ: 90,
  COMPETICAO_EQUIPE_REGISTRADA_UFSJ: 60,
  REPRESENTACAO_ESTUDANTIL: 90,
  DIRETORIA_ATLETICA: 90,
  PET_GET: 180,
  COMPETICAO_ATLETICA: 30,
  GESTAO_EMPRESA_JUNIOR: 180,
  DOACAO_SANGUE: 30,
};

/**
 * Como cada tipo é contado (Anexo I). Espelha worker-ia/src/rules.py e é o
 * valor padrão da configuração "hours" (lib/settings/definitions/hours.ts).
 * hoursPerUnit: horas fixas por unidade (null = usa a carga do documento).
 * perCertificateCap: máximo aproveitável de um único certificado.
 */
export const COMPLEMENTAR_HOUR_TYPE_COUNTING: Record<
  ComplementarHourType,
  { hoursPerUnit: number | null; unit: string | null; perCertificateCap: number | null }
> = {
  INICIACAO_CIENTIFICA: { hoursPerUnit: 90, unit: "semestre de projeto", perCertificateCap: null },
  MONITORIA: { hoursPerUnit: 90, unit: "disciplina por semestre", perCertificateCap: null },
  ESTAGIO_NAO_OBRIGATORIO_TRAINEE: { hoursPerUnit: 90, unit: "semestre", perCertificateCap: null },
  CERTIFICACAO_LINGUA_ESTRANGEIRA: { hoursPerUnit: 45, unit: "certificado", perCertificateCap: null },
  CURSO_IDIOMAS: { hoursPerUnit: null, unit: null, perCertificateCap: null },
  CURSOS_LIVRES_CC: { hoursPerUnit: null, unit: null, perCertificateCap: 15 },
  CERTIFICACAO_TECNOLOGIA_CC: { hoursPerUnit: 45, unit: "certificado", perCertificateCap: null },
  GRUPO_ESTUDO_CC: { hoursPerUnit: null, unit: null, perCertificateCap: null },
  PARTICIPACAO_EVENTOS: { hoursPerUnit: null, unit: null, perCertificateCap: 15 },
  ORGANIZACAO_EVENTOS: { hoursPerUnit: null, unit: null, perCertificateCap: null },
  PUBLICACAO_ARTIGO_COMPLETO: { hoursPerUnit: 60, unit: "trabalho", perCertificateCap: null },
  APRESENTACAO_ARTIGO_COMPLETO: { hoursPerUnit: 30, unit: "trabalho", perCertificateCap: null },
  APRESENTACAO_CURSO_CURTA_DURACAO: { hoursPerUnit: 15, unit: "curso", perCertificateCap: null },
  EQUIPE_COMPETICAO_UFSJ: { hoursPerUnit: 45, unit: "semestre", perCertificateCap: null },
  COMPETICAO_EQUIPE_REGISTRADA_UFSJ: { hoursPerUnit: 15, unit: "competição", perCertificateCap: null },
  REPRESENTACAO_ESTUDANTIL: { hoursPerUnit: 45, unit: "semestre", perCertificateCap: null },
  DIRETORIA_ATLETICA: { hoursPerUnit: 45, unit: "semestre", perCertificateCap: null },
  PET_GET: { hoursPerUnit: 90, unit: "semestre", perCertificateCap: null },
  COMPETICAO_ATLETICA: { hoursPerUnit: 15, unit: "modalidade", perCertificateCap: null },
  GESTAO_EMPRESA_JUNIOR: { hoursPerUnit: 90, unit: "semestre", perCertificateCap: null },
  DOACAO_SANGUE: { hoursPerUnit: 10, unit: "doação", perCertificateCap: null },
};

export const COMPLEMENTAR_HOUR_TYPE_OPTIONS = Object.entries(
  COMPLEMENTAR_HOUR_TYPE_LABELS,
).map(([value, label]) => ({
  value: value as ComplementarHourType,
  label,
}));
