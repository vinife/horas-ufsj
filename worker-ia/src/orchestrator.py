"""
Orquestrador de fine-tuning automático — DESATIVADO (Fase 2/3).

O treinamento/fine-tuning a partir dos dados do sistema ainda não está definido
e não deve rodar. O código original foi mantido comentado abaixo para ser
reativado no futuro (ver ARQUITETURA_3_FASES.md, seção "Reativando as Fases 2 e 3").

Antes de reativar:
- Descomente o bloco "Fases 2 e 3" em src/database.py.
- Revise o fluxo de tuning do provedor (Gemini API / Vertex AI), que muda com
  frequência; as chamadas abaixo podem estar desatualizadas.
"""

if __name__ == "__main__":
    raise SystemExit("orchestrator.py: Fase 2/3 desativada. Veja o docstring do arquivo.")

# ---- Código original (desativado) ----
# import asyncio
# import datetime
# import os
# from google import genai
# from google.genai import types
# from google.genai.errors import APIError
# import time
# from dotenv import load_dotenv
#
# # Importa a classe que você forneceu no arquivo database.py
# from database import Database
#
# load_dotenv()
#
#
# async def run_orchestrator():
#     db = Database()
#     await db.connect()
#
#     # Meta de segurança X para disparar o treinamento
#     TARGET_X = 500
#     OUTPUT_DATASET_PATH = "dataset_training.jsonl"
#
#     try:
#         # 1. Utiliza o seu método existente para verificar o volume auditado
#         validated_count = await db.count_validated_certificates()
#         print(
#             f"[{datetime.datetime.now()}] Certificados validados por humanos: {validated_count}/{TARGET_X}"
#         )
#
#         if validated_count < TARGET_X:
#             print(
#                 "Volume insuficiente para um novo Fine-Tuning. Encerrando orquestrador."
#             )
#             return
#
#         print(f"Meta atingida! Exportando os dados para o formato JSONL da Google...")
#
#         # 2. Utiliza o seu método para gerar o arquivo físico limpo em disco
#         # Definimos um teto saudável (Janela Móvel de 1500 registros) para manter a sustentabilidade
#         records_exported = await db.export_training_data_jsonl(
#             OUTPUT_DATASET_PATH, limit=1500
#         )
#         print(
#             f"Dataset gerado com sucesso! {records_exported} registros exportados em '{OUTPUT_DATASET_PATH}'."
#         )
#
#         # 3. Inicializa o cliente oficial da API do Gemini (AI Studio)
#         client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))
#
#         # Gera um ID de versão incremental único baseado na data atual
#         version_suffix = datetime.datetime.now().strftime("%Y%m%d")
#         new_model_id = f"gemini-ufsj-texto-{version_suffix}"
#
#         print(
#             f"Iniciando requisição de Fine-Tuning no AI Studio para o modelo: {new_model_id}..."
#         )
#
#         operation = await client.aio.models.create(
#             base_model="models/gemini-3.8-flash",
#             training_data=OUTPUT_DATASET_PATH,  # Caminho do seu JSONL balanceado
#             id=new_model_id,
#         )
#         is_ready = False
#         timeout_seconds = 7200  # Limite de 2 horas para o treino
#         start_time = time.time()
#
#         while time.time() - start_time < timeout_seconds:
#             # Busca o estado atual do modelo diretamente na API do Google
#             # The genai SDK expects the 'model' parameter (the model id), not 'name'
#             model_status = await client.aio.models.get(model=new_model_id)
#
#             state = model_status.state  # Pode ser CREATING, ACTIVE, FAILED, etc.
#
#             if state == "ACTIVE":
#                 is_ready = True
#                 print(
#                     f"[{datetime.datetime.now()}] Sucesso! O modelo está ACTIVE e pronto para uso."
#                 )
#                 break
#
#             elif state == "FAILED":
#                 print(
#                     f"[{datetime.datetime.now()}] Erro fatal: O treinamento do modelo falhou no Google AI Studio."
#                 )
#                 break
#
#             else:
#                 # Ainda está em 'CREATING'. Aguarda 1 minuto antes de checar de novo para não estourar cota de API
#                 print(
#                     f"[{datetime.datetime.now()}] Modelo ainda em processamento (Status: {state}). Aguardando 60s..."
#                 )
#                 await asyncio.sleep(60)
#
#         # 3. Salva no banco de dados APENAS se o modelo foi concluído com sucesso
#         if is_ready:
#             model_string_identifier = f"tunedModels/{new_model_id}"
#
#             # Executa o seu método da classe Database para atualizar o ponteiro global
#             await db.update_system_config(
#                 config_id="current_config", tuned_text_model=model_string_identifier
#             )
#             print(
#                 f"[{datetime.datetime.now()}] Banco de dados atualizado! A partir deste segundo, a segunda camada usará o novo modelo."
#             )
#         else:
#             print(
#                 f"[{datetime.datetime.now()}] Abortando atualização do banco. O modelo não ficou pronto ou falhou."
#             )
#
#         # O disparo assíncrono real para o Google AI Studio usando o arquivo gerado:
#         # (Dependendo da versão final da SDK, os dados podem ser enviados via lista ou upload prévio)
#         # client.models.create_tuned_model(
#         #     base_model="models/gemini-3.8-flash",
#         #     training_data_file=OUTPUT_DATASET_PATH,
#         #     id=new_model_id
#         # )
#
#         # 4. Atualiza a tabela global de configuração (SystemConfig) no Postgres
#         # Como a sua classe Database lida com funções focadas no Certificado, executamos a
#         # atualização da tabela de infraestrutura diretamente na conexão ativa da sua classe:
#         conn = db._connect()
#         with conn.cursor() as cursor:
#             cursor.execute(
#                 """
#                 INSERT INTO "SystemConfig" (id, "tunedTextModel", "updatedAt")
#                 VALUES ('current_config', %s, NOW())
#                 ON CONFLICT (id) DO UPDATE SET "tunedTextModel" = EXCLUDED."tunedTextModel";
#             """,
#                 (new_model_id,),
#             )
#             conn.commit()
#
#         print(
#             f"Sucesso absoluto! Tabela SystemConfig apontando para o novo modelo especialista da UFSJ."
#         )
#
#         # Opcional: Remove o arquivo temporário JSONL após o envio com sucesso
#         if os.path.exists(OUTPUT_DATASET_PATH):
#             os.remove(OUTPUT_DATASET_PATH)
#
#     except Exception as e:
#         print(f"Erro crítico durante a execução do orquestrador: {e}")
#     finally:
#         # Garante o encerramento limpo da sua conexão com o banco
#         await db.disconnect()
#
#
# if __name__ == "__main__":
#     # Roda o fluxo dentro do loop de eventos assíncronos do Python
#     asyncio.run(run_orchestrator())
