"""
Regras de horas do curso de Ciência da Computação (UFSJ), em forma de dados.

Fonte única da tabela do Anexo I da IN 01/2024 CCOMP. Ela é usada em dois lugares:
  1. Renderizada como texto e enviada ao Gemini junto de `regras_instituicao.txt`
     (o modelo escolhe o tipo de hora e lê os dados do documento).
  2. Aplicada de forma determinística em Python para calcular a carga horária
     sugerida (o modelo NÃO faz a conta de limites; quem faz é `compute_suggested_hours`).

Os códigos e os valores PADRÃO DEVEM bater com:
  - enum `ComplementarHourType` em horas-ufsj/prisma/schema.prisma
  - COMPLEMENTAR_HOUR_TYPE_CAPS / COMPLEMENTAR_HOUR_TYPE_COUNTING em
    horas-ufsj/lib/constants/complementar-hour-types.ts

Os valores EM VIGOR podem ser alterados pelo admin (Configurações → Horas):
`merge_hour_rules` aplica a configuração "hours" da tabela SystemSetting sobre
estes padrões (lida a cada job em `Database.get_hour_settings`).
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, replace
from typing import Any, Literal

CertificateType = Literal["EXTENSAO", "COMPLEMENTAR"]
AiDecision = Literal["APPROVED", "REJECTED", "PENDING"]


@dataclass(frozen=True)
class HourRule:
    code: str
    label: str
    # Horas fixas por unidade (ex.: 90h por semestre). None = usa a carga do documento.
    hours_per_unit: int | None
    # Descrição da unidade contada em `units` (só para regras de horas fixas).
    unit: str | None
    # Máximo aproveitável de um único certificado. None = sem teto por certificado.
    per_certificate_cap: int | None
    # Máximo aproveitável no curso inteiro para este tipo. None = sem teto.
    total_cap: int | None
    documentation: str
    notes: str = ""


HOUR_RULES: tuple[HourRule, ...] = (
    HourRule(
        "INICIACAO_CIENTIFICA",
        "Projetos e/ou programas de iniciação científica",
        90, "semestre de projeto", None, None,
        "Certificado emitido pela PROPE ou agência de fomento (bolsistas) ou pelo "
        "departamento responsável pelo projeto/programa (voluntários).",
        "90 horas por projeto por semestre.",
    ),
    HourRule(
        "MONITORIA",
        "Projetos e/ou programas de monitoria",
        90, "disciplina por semestre", None, 180,
        "Certificado emitido pela Coordenação do curso que ofertou a disciplina.",
        "90 horas por disciplina por semestre.",
    ),
    HourRule(
        "ESTAGIO_NAO_OBRIGATORIO_TRAINEE",
        "Estágio não obrigatório ou Trainee em Empresa Júnior",
        90, "semestre", None, 180,
        "Estágio: documentação conforme legislação vigente (certificado emitido pela "
        "Coordenação de Estágio do CCOMP após entrega dos relatórios, IN 04/2025). "
        "Empresa Jr.: certificado de participação emitido pela empresa, assinado pelo "
        "seu representante.",
        "90 horas por semestre, contados a partir do 3º período.",
    ),
    HourRule(
        "CERTIFICACAO_LINGUA_ESTRANGEIRA",
        "Certificação em língua estrangeira",
        45, "certificado", None, 45,
        "Certificado emitido por órgão reconhecido no país de origem, com nota mínima "
        "de 60% em todas as habilidades testadas.",
    ),
    HourRule(
        "CURSO_IDIOMAS",
        "Curso de idiomas",
        None, None, None, 30,
        "Certificado emitido por escola de idiomas com CNPJ em território nacional, "
        "com comprovação das horas cursadas.",
        "Carga horária indicada no certificado.",
    ),
    HourRule(
        "CURSOS_LIVRES_CC",
        "Cursos livres, presenciais ou online, na área de Ciência da Computação "
        "(linguagens de programação, tecnologias, metodologias etc.)",
        None, None, 15, 45,
        "Certificado de conclusão do curso, com comprovação das horas cursadas.",
        "Carga horária indicada no certificado.",
    ),
    HourRule(
        "CERTIFICACAO_TECNOLOGIA_CC",
        "Certificação oficial em linguagens de programação, tecnologias, "
        "metodologias etc. na área de Ciência da Computação",
        45, "certificado", None, 90,
        "Certificação pelas empresas detentoras da linguagem/tecnologia/metodologia, "
        "com aprovação nas provas exigidas.",
    ),
    HourRule(
        "GRUPO_ESTUDO_CC",
        "Participação em grupo de estudo na área de Ciência da Computação",
        None, None, None, 60,
        "Certificado emitido pela CCOMP, após apresentação da documentação pelo "
        "professor organizador do grupo.",
        "Carga horária indicada no certificado.",
    ),
    HourRule(
        "PARTICIPACAO_EVENTOS",
        "Participação em eventos (congresso, seminário, colóquio, simpósio, encontro, "
        "festival, palestra, exposição, oficina, teleconferência ou similar)",
        None, None, 15, 30,
        "Certificado emitido pela organização do evento, contendo a carga horária "
        "cumprida.",
        "Carga horária indicada no certificado.",
    ),
    HourRule(
        "ORGANIZACAO_EVENTOS",
        "Organização de eventos (congresso, seminário, colóquio, simpósio, encontro, "
        "festival, palestra, exposição, oficina, teleconferência ou similar, curso de "
        "curta duração)",
        None, None, None, 60,
        "Declaração do organizador do evento, certificando as atividades realizadas "
        "pelo discente.",
        "Carga horária indicada no certificado.",
    ),
    HourRule(
        "PUBLICACAO_ARTIGO_COMPLETO",
        "Publicação de artigo completo em congresso ou periódico com Qualis A ou B",
        60, "trabalho", None, None,
        "Carta de aceitação do artigo.",
    ),
    HourRule(
        "APRESENTACAO_ARTIGO_COMPLETO",
        "Apresentação de artigo completo em congresso ou simpósio científico em "
        "computação com Qualis A ou B",
        30, "trabalho", None, None,
        "Certificado emitido pelo órgão responsável pelo evento, com o nome do "
        "apresentador.",
    ),
    HourRule(
        "APRESENTACAO_CURSO_CURTA_DURACAO",
        "Apresentação (ministrante) de curso de curta duração",
        15, "curso", None, 30,
        "Certificado de ministrante emitido pela organização do evento, contendo a "
        "data e o título do curso.",
    ),
    HourRule(
        "EQUIPE_COMPETICAO_UFSJ",
        "Participação de equipe de competição da UFSJ",
        45, "semestre", None, 90,
        "Declaração do coordenador da equipe de competição da UFSJ com participação "
        "de, no mínimo, uma competição.",
    ),
    HourRule(
        "COMPETICAO_EQUIPE_REGISTRADA_UFSJ",
        "Participação em competição por equipe registrada na UFSJ",
        15, "competição", None, 60,
        "Declaração de participação emitida pelo coordenador da equipe.",
    ),
    HourRule(
        "REPRESENTACAO_ESTUDANTIL",
        "Representação estudantil",
        45, "semestre", None, 90,
        "CA: certificado emitido pela Coordenação após aprovação do Colegiado. "
        "Conselhos Superiores: portaria de nomeação e listagem das reuniões em que "
        "participou.",
    ),
    HourRule(
        "DIRETORIA_ATLETICA",
        "Participação na Diretoria de Atlética regulamentada pela UFSJ",
        45, "semestre", None, 90,
        "Certificado emitido pela Coordenação após aprovação do Colegiado.",
        "Contados a partir do 2º período.",
    ),
    HourRule(
        "PET_GET",
        "Programa / Grupo de Educação Tutorial (PET / GET)",
        90, "semestre", None, 180,
        "Certificado de participação emitido pelo coordenador PET/GET, com o período "
        "de participação do discente.",
    ),
    HourRule(
        "COMPETICAO_ATLETICA",
        "Participação em competição por Atlética regulamentada pela UFSJ",
        15, "modalidade", None, 30,
        "Certificado emitido pela organização do evento, contendo a modalidade em que "
        "o discente participou.",
    ),
    HourRule(
        "GESTAO_EMPRESA_JUNIOR",
        "Participação em cargos de gestão da Empresa Júnior",
        90, "semestre", None, 180,
        "Certificado assinado pelo tutor responsável, comprovando o período de "
        "exercício.",
        "Contados a partir do 3º período.",
    ),
    HourRule(
        "DOACAO_SANGUE",
        "Doação de sangue para Fundação pública",
        10, "doação", None, 30,
        "Comprovante de doação emitido pela Fundação responsável.",
    ),
)

RULES_BY_CODE: dict[str, HourRule] = {rule.code: rule for rule in HOUR_RULES}
HOUR_TYPE_CODES: list[str] = [rule.code for rule in HOUR_RULES]


def _optional_hours(value: Any, default: int | None) -> int | None:
    """Número inteiro positivo, None (sem limite) ou o padrão se inválido."""
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return default
    number = int(value)
    return number if number > 0 else default


def merge_hour_rules(setting: Any) -> dict[str, HourRule]:
    """
    Aplica a configuração "hours" (JSON de SystemSetting, editada pelo admin)
    sobre a tabela padrão. Campos ausentes ou inválidos mantêm o padrão; o texto
    (rótulo, documentação) continua vindo de HOUR_RULES.
    """
    types_setting = setting.get("types") if isinstance(setting, Mapping) else None
    if not isinstance(types_setting, Mapping):
        return dict(RULES_BY_CODE)

    merged: dict[str, HourRule] = {}
    for rule in HOUR_RULES:
        override = types_setting.get(rule.code)
        if not isinstance(override, Mapping):
            merged[rule.code] = rule
            continue
        changes: dict[str, Any] = {}
        if "totalCap" in override:
            changes["total_cap"] = _optional_hours(override["totalCap"], rule.total_cap)
        if "perCertificateCap" in override:
            changes["per_certificate_cap"] = _optional_hours(
                override["perCertificateCap"], rule.per_certificate_cap
            )
        if "hoursPerUnit" in override:
            changes["hours_per_unit"] = _optional_hours(
                override["hoursPerUnit"], rule.hours_per_unit
            )
        if isinstance(override.get("unit"), str):
            changes["unit"] = override["unit"].strip() or None
        merged[rule.code] = replace(rule, **changes)
    return merged


def render_hour_table(rules: Mapping[str, HourRule] | None = None) -> str:
    """Tabela do Anexo I em texto, para compor a instrução de sistema do Gemini."""
    lines = [
        "TABELA DE ATIVIDADES COMPLEMENTARES (Anexo I da IN 01/2024 CCOMP).",
        "Use exatamente um destes códigos em `complementar_hour_type`:",
    ]
    for rule in (rules or RULES_BY_CODE).values():
        if rule.hours_per_unit is not None:
            hours = f"{rule.hours_per_unit}h por {rule.unit or 'unidade'} (informe `units`)"
        else:
            hours = "carga horária indicada no documento (informe `hours_on_document`)"
        caps = []
        if rule.per_certificate_cap is not None:
            caps.append(f"máx. {rule.per_certificate_cap}h por certificado")
        if rule.total_cap is not None:
            caps.append(f"máx. {rule.total_cap}h no total do curso")
        cap_text = "; ".join(caps) if caps else "sem teto"
        notes = f" Obs.: {rule.notes}" if rule.notes else ""
        lines.append(
            f"- {rule.code}: {rule.label}. Horas: {hours}. Limite: {cap_text}."
            f"{notes} Comprovação exigida: {rule.documentation}"
        )
    return "\n".join(lines)


def _to_positive_number(value: Any) -> float | None:
    if isinstance(value, bool) or value is None:
        return None
    try:
        number = float(value)
    except (TypeError, ValueError):
        return None
    if not math.isfinite(number) or number <= 0:
        return None
    return number


def compute_suggested_hours(
    certificate_type: CertificateType,
    hour_type: str | None,
    hours_on_document: Any,
    units: Any,
    already_approved_hours: int = 0,
    rules: Mapping[str, HourRule] | None = None,
) -> tuple[int | None, list[str]]:
    """
    Calcula as horas aproveitáveis aplicando a tabela de forma determinística.

    Retorna (horas, notas). `horas` é None quando não há base para sugerir.
    As notas explicam cortes por teto e são anexadas aos motivos exibidos ao admin.
    Valores fracionados são arredondados para baixo (coluna é Int no Prisma).
    """
    notes: list[str] = []
    doc_hours = _to_positive_number(hours_on_document)

    # IN 03/2024, Art. 2º §2º: extensão conta exatamente as horas do certificado.
    if certificate_type == "EXTENSAO":
        if doc_hours is None:
            return None, ["Carga horária não identificada no certificado de extensão."]
        return math.floor(doc_hours), notes

    rule = (rules or RULES_BY_CODE).get(hour_type or "")
    if rule is None:
        return None, ["Tipo de atividade complementar não identificado."]

    if rule.hours_per_unit is not None:
        unit_count = _to_positive_number(units)
        if unit_count is None:
            unit_count = 1
            notes.append(
                f"Quantidade de {rule.unit or 'unidades'} não identificada; considerado 1."
            )
        hours = rule.hours_per_unit * math.floor(unit_count)
    else:
        if doc_hours is None:
            return None, ["Carga horária não identificada no documento."]
        hours = math.floor(doc_hours)

    if rule.per_certificate_cap is not None and hours > rule.per_certificate_cap:
        notes.append(
            f"Limitado a {rule.per_certificate_cap}h por certificado "
            f"(documento indica {hours}h)."
        )
        hours = rule.per_certificate_cap

    if rule.total_cap is not None:
        remaining = max(rule.total_cap - max(already_approved_hours, 0), 0)
        if hours > remaining:
            notes.append(
                f"Limite de {rule.total_cap}h do tipo; aluno já tem "
                f"{already_approved_hours}h aprovadas, restam {remaining}h."
            )
            hours = remaining

    return hours, notes


def decide(
    valid: bool | None,
    confidence: Any,
    suggested_hours: int | None,
    min_confidence: float,
) -> AiDecision:
    """
    Converte o parecer do modelo na sugestão `aiDecision` (enum Status do Prisma).

    É apenas uma sugestão pré-preenchida no painel; o admin sempre decide.
    Na dúvida (confiança baixa ou sem horas aproveitáveis) fica PENDING.
    """
    conf = _to_positive_number(confidence) or 0.0
    if valid is False and conf >= min_confidence:
        return "REJECTED"
    if valid is True and conf >= min_confidence and suggested_hours:
        return "APPROVED"
    return "PENDING"
