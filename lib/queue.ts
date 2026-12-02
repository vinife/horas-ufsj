import { Queue } from "bullmq";
import { redisConnection } from "@/lib/redis-connection";
import { createLogger } from "@/lib/logger";

const log = createLogger("Queue");

// Nome da fila principal (deve bater exatamente com o que o Python escuta)
const QUEUE_NAME = "certificados";
const AI_EVALUATION_QUEUE_NAME = "avaliacao-ia";

// Instancia a Fila do BullMQ globalmente para não recriar conexões em Serverless/Fastify
export const certificadoQueue = new Queue(QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3, // Se falhar no Python (Ex: timeout do Gemini), tenta mais 2 vezes automaticamente
    backoff: {
      type: "exponential",
      delay: 5000, // Aguarda 5s antes da primeira retentativa, dobrando o tempo nas próximas
    },
    removeOnComplete: true, // Limpa o job do Redis após o sucesso para não encher a RAM
    removeOnFail: false, // Mantém logs de falha no Redis para você conseguir debugar
  },
});

export const aiEvaluationQueue = new Queue(AI_EVALUATION_QUEUE_NAME, {
  connection: redisConnection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: true,
    removeOnFail: false,
  },
});

export async function enqueueAiEvaluation(evaluationId: string): Promise<boolean> {
  try {
    const job = await aiEvaluationQueue.add("analisar-amostra", { evaluation_id: evaluationId });
    log.info("Amostra enviada para análise de avaliação", { jobId: job.id, evaluationId });
    return true;
  } catch (error) {
    log.error("Falha ao enviar amostra para análise", { evaluationId, error });
    return false;
  }
}

/**
 * Adiciona o certificado à esteira do BullMQ. Retorna `false` (sem lançar)
 * quando o Redis não aceita o job — quem chama decide como registrar a falha.
 */
export async function enqueueCertificate(
  certificadoId: string,
): Promise<boolean> {
  try {
    // Nome da ação ('validar-ia') + payload esperado pelo worker-ia
    const job = await certificadoQueue.add("validar-ia", {
      certificate_id: certificadoId,
    });

    log.info("Certificado enfileirado para a pré-análise", { jobId: job.id, certificateId: certificadoId });
    return true;
  } catch (error) {
    log.error("Falha ao enfileirar certificado", { certificateId: certificadoId, error });
    return false;
  }
}

/// // src/lib/queue.ts
// import { getRedis } from "@/lib/redis";

// // Padronização do nome da chave da fila no Redis
// const CERTIFICATE_QUEUE_KEY = "fila:certificados";

// /**
//  * Adiciona o ID de um certificado na fila para processamento da IA (Gemini).
//  * Implementa uma estrutura FIFO usando LPUSH.
//  * * @param certificateId O ID do certificado gerado pelo Prisma
//  */
// export async function enqueueCertificate(
//   certificateId: string,
// ): Promise<boolean> {
//   try {
//     const redis = await getRedis();

//     // Insere o ID no início da lista do Redis
//     await redis.lPush(CERTIFICATE_QUEUE_KEY, certificateId);

//     console.log(`[Queue] Certificado ${certificateId} adicionado com sucesso.`);
//     return true;
//   } catch (error) {
//     console.error(
//       `[Queue Error] Falha ao enfileirar o certificado ${certificateId}:`,
//       error,
//     );
//     // Retornamos false para que o Next.js saiba que a inserção na fila falhou
//     return false;
//   }
// }

// /**
//  * Retorna a quantidade atual de certificados aguardando na fila.
//  * Muito útil para monitoramento ou dashboards do Administrador.
//  */
// export async function getQueueLength(): Promise<number> {
//   try {
//     const redis = await getRedis();
//     return await redis.lLen(CERTIFICATE_QUEUE_KEY);
//   } catch (error) {
//     console.error("[Queue Error] Erro ao obter tamanho da fila:", error);
//     return 0;
//   }
// }
