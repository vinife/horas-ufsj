"""
Gerenciamento do modelo fine-tunado — DESATIVADO (Fase 3).

O treinamento/fine-tuning a partir dos dados do sistema ainda não está definido
e não deve rodar. O código original foi mantido comentado abaixo para ser
reativado no futuro (ver ARQUITETURA_3_FASES.md, seção "Reativando as Fases 2 e 3").

Antes de reativar:
- Descomente o bloco "Fases 2 e 3" em src/database.py.
- Revise o fluxo de tuning do provedor (Gemini API / Vertex AI), que muda com
  frequência; as chamadas abaixo podem estar desatualizadas.
"""

if __name__ == "__main__":
    raise SystemExit("manage_tuned_model.py: Fase 3 desativada. Veja o docstring do arquivo.")

# ---- Código original (desativado) ----
# #!/usr/bin/env python
# """
# Fase 3: Script para gerenciar e ativar o modelo fine-tunado.
#
# Uso:
#     # Verificar status do modelo tunado
#     python scripts/manage_tuned_model.py status
#
#     # Ativar modelo tunado
#     python scripts/manage_tuned_model.py activate --model-name tunedModels/gemini-ufsj-texto-v1
#
#     # Desativar modelo tunado
#     python scripts/manage_tuned_model.py deactivate
# """
#
# import argparse
# import logging
# from pathlib import Path
#
# logging.basicConfig(
#     level=logging.INFO,
#     format="%(asctime)s %(levelname)s %(message)s",
# )
# logger = logging.getLogger(__name__)
#
#
# def get_env_path() -> Path:
#     """Encontra o arquivo .env na raiz do projeto."""
#     project_root = Path(__file__).parent.parent
#     env_file = project_root / ".env"
#     return env_file
#
#
# def load_env() -> dict[str, str]:
#     """Carrega variáveis do .env."""
#     env_path = get_env_path()
#     env_vars = {}
#
#     if env_path.exists():
#         with open(env_path, "r") as f:
#             for line in f:
#                 line = line.strip()
#                 if line and not line.startswith("#"):
#                     if "=" in line:
#                         key, value = line.split("=", 1)
#                         env_vars[key.strip()] = value.strip()
#
#     return env_vars
#
#
# def save_env(env_vars: dict[str, str]) -> None:
#     """Salva variáveis no .env."""
#     env_path = get_env_path()
#
#     with open(env_path, "w") as f:
#         for key, value in sorted(env_vars.items()):
#             # Remove quotes se existirem
#             if isinstance(value, str):
#                 value = value.strip('"').strip("'")
#             f.write(f"{key}={value}\n")
#
#     logger.info("✓ Arquivo .env atualizado em %s", env_path)
#
#
# def status():
#     """Mostra status do modelo tunado."""
#     env_vars = load_env()
#
#     use_tuned = env_vars.get("USE_TUNED_MODEL", "false").lower() == "true"
#     tuned_model = env_vars.get("GEMINI_TUNED_TEXT_MODEL", "não configurado")
#     vision_model = env_vars.get("GEMINI_VISION_MODEL", "gemini-3.8-flash")
#     text_model = env_vars.get("GEMINI_TEXT_MODEL", vision_model)
#
#     logger.info(
#         "Status da Fase 3:"
#         "\n  - Modelo tunado ativo: %s"
#         "\n  - Modelo tunado: %s"
#         "\n  - Vision model: %s"
#         "\n  - Text model: %s",
#         "✓ SIM" if use_tuned else "✗ NÃO",
#         tuned_model,
#         vision_model,
#         text_model,
#     )
#
#
# def activate(model_name: str) -> None:
#     """Ativa o modelo fine-tunado."""
#     env_vars = load_env()
#
#     # Valida nome do modelo
#     if not model_name.startswith("tunedModels/"):
#         logger.error("❌ Nome do modelo inválido. Deve começar com 'tunedModels/'")
#         return
#
#     logger.info("Ativando modelo tunado: %s", model_name)
#
#     env_vars["USE_TUNED_MODEL"] = "true"
#     env_vars["GEMINI_TUNED_TEXT_MODEL"] = model_name
#
#     save_env(env_vars)
#
#     logger.info(
#         "✓ Fase 3 ativada!"
#         "\n  - Modelo tunado: %s"
#         "\n  - O microserviço agora usará modelo especializado para validação de texto",
#         model_name,
#     )
#
#
# def deactivate() -> None:
#     """Desativa o modelo fine-tunado."""
#     env_vars = load_env()
#
#     logger.info("Desativando modelo tunado...")
#
#     env_vars["USE_TUNED_MODEL"] = "false"
#     if "GEMINI_TUNED_TEXT_MODEL" in env_vars:
#         del env_vars["GEMINI_TUNED_TEXT_MODEL"]
#
#     save_env(env_vars)
#
#     logger.info("✓ Fase 3 desativada!\n  - Voltando ao modelo padrão para validação")
#
#
# def main():
#     parser = argparse.ArgumentParser(
#         description="Gerenciar modelo fine-tunado (Fase 3)"
#     )
#     subparsers = parser.add_subparsers(dest="command", help="Comando")
#
#     # Comando: status
#     subparsers.add_parser("status", help="Mostra status do modelo tunado")
#
#     # Comando: activate
#     activate_parser = subparsers.add_parser("activate", help="Ativa modelo tunado")
#     activate_parser.add_argument(
#         "--model-name",
#         type=str,
#         required=True,
#         help="Nome do modelo (ex: tunedModels/gemini-ufsj-texto-v1)",
#     )
#
#     # Comando: deactivate
#     subparsers.add_parser("deactivate", help="Desativa modelo tunado")
#
#     args = parser.parse_args()
#
#     if args.command == "status":
#         status()
#     elif args.command == "activate":
#         activate(args.model_name)
#     elif args.command == "deactivate":
#         deactivate()
#     else:
#         parser.print_help()
#
#
# if __name__ == "__main__":
#     main()
