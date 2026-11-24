"""
Exportação do dataset de treino — DESATIVADO (Fase 2).

O treinamento/fine-tuning a partir dos dados do sistema ainda não está definido
e não deve rodar. O código original foi mantido comentado abaixo para ser
reativado no futuro (ver ARQUITETURA_3_FASES.md, seção "Reativando as Fases 2 e 3").

Antes de reativar:
- Descomente o bloco "Fases 2 e 3" em src/database.py.
- Revise o fluxo de tuning do provedor (Gemini API / Vertex AI), que muda com
  frequência; as chamadas abaixo podem estar desatualizadas.
"""

if __name__ == "__main__":
    raise SystemExit("export_training_dataset.py: Fase 2 desativada. Veja o docstring do arquivo.")

# ---- Código original (desativado) ----
# #!/usr/bin/env python
# """
# Fase 2: Script para exportar dados de treino do PostgreSQL.
#
# Uso:
#     python scripts/export_training_dataset.py --format jsonl --output dataset.jsonl
#     python scripts/export_training_dataset.py --format csv --output dataset.csv
#
# Formatos suportados:
#     - jsonl: Um JSON por linha (recomendado para fine-tuning)
#     - csv: Formato tabular (bom para análise)
# """
#
# import argparse
# import asyncio
# import logging
# from pathlib import Path
#
# from src.config import Config
# from src.database import Database
#
# logging.basicConfig(
#     level=logging.INFO,
#     format="%(asctime)s %(levelname)s %(message)s",
# )
# logger = logging.getLogger(__name__)
#
#
# async def export_dataset(
#     output_path: str,
#     format_type: str = "jsonl",
#     limit: int = 1000,
# ) -> None:
#     """
#     Exporta dados de treino do banco de dados.
#
#     Args:
#         output_path: Caminho onde salvar o arquivo
#         format_type: 'jsonl' ou 'csv'
#         limit: Número máximo de registros a exportar
#     """
#     config = Config()
#     database = Database(config.prisma_db_url)
#
#     await database.connect()
#     try:
#         # Conta certificados disponíveis
#         validated_count = await database.count_validated_certificates()
#         logger.info(
#             "Total de certificados validados: %d (alvo: 500-1000 para treino)",
#             validated_count,
#         )
#
#         if validated_count < 50:
#             logger.warning(
#                 "AVISO: Apenas %d certificados validados. "
#                 "Recomenda-se aguardar ~500+ para treino de qualidade.",
#                 validated_count,
#             )
#
#         # Exporta dados
#         logger.info("Iniciando exportação em formato %s...", format_type)
#
#         if format_type == "jsonl":
#             count = await database.export_training_data_jsonl(output_path, limit)
#         elif format_type == "csv":
#             count = await database.export_training_data_csv(output_path, limit)
#         else:
#             raise ValueError(f"Formato desconhecido: {format_type}")
#
#         # Verifica arquivo criado
#         output_file = Path(output_path)
#         if output_file.exists():
#             size_mb = output_file.stat().st_size / (1024 * 1024)
#             logger.info(
#                 "✓ Dataset exportado com sucesso!"
#                 "\n  - Arquivo: %s"
#                 "\n  - Registros: %d"
#                 "\n  - Tamanho: %.2f MB",
#                 output_path,
#                 count,
#                 size_mb,
#             )
#         else:
#             logger.error("Erro: Arquivo não foi criado em %s", output_path)
#
#     finally:
#         await database.disconnect()
#
#
# def main():
#     parser = argparse.ArgumentParser(
#         description="Exporta dados de treino para fine-tuning"
#     )
#     parser.add_argument(
#         "--format",
#         type=str,
#         choices=["jsonl", "csv"],
#         default="jsonl",
#         help="Formato de saída (padrão: jsonl)",
#     )
#     parser.add_argument(
#         "--output",
#         type=str,
#         required=True,
#         help="Caminho do arquivo de saída",
#     )
#     parser.add_argument(
#         "--limit",
#         type=int,
#         default=1000,
#         help="Número máximo de registros a exportar (padrão: 1000)",
#     )
#
#     args = parser.parse_args()
#
#     logger.info(
#         "Exportando dataset de treino (Fase 2)..."
#         "\n  - Formato: %s"
#         "\n  - Saída: %s"
#         "\n  - Limite: %d",
#         args.format,
#         args.output,
#         args.limit,
#     )
#
#     asyncio.run(export_dataset(args.output, args.format, args.limit))
#
#
# if __name__ == "__main__":
#     main()
