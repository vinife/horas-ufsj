import type { z } from "zod";

type Env = Record<string, string | undefined>;

/**
 * Uma seção de configuração. Para criar uma nova: escreva a definição em
 * `lib/settings/definitions/`, registre em `registry.ts` e crie o formulário
 * em `components/features/configuracoes/` (veja o README).
 *
 * Este módulo e as definições não importam nada do servidor: os mesmos
 * schemas validam o formulário no navegador e a gravação no servidor.
 */
export type SettingDefinition<T extends Record<string, unknown>> = {
  key: string;
  label: string;
  /** Valida o valor completo (também usado pelo formulário com zodResolver). */
  schema: z.ZodType<T>;
  /** Valor usado quando nada foi salvo nem veio do .env. */
  defaults: () => T;
  /**
   * Valores lidos do .env, usados enquanto a configuração não foi salva pela
   * tela (e para segredos vazios no banco). Pode devolver só parte dos campos.
   */
  envFallback?: (env: Env) => DeepPartial<T>;
  /** Caminhos (com ".") dos campos secretos: gravados criptografados e nunca enviados ao navegador. */
  secretFields: readonly string[];
};

export type DeepPartial<T> = {
  [K in keyof T]?: T[K] extends Record<string, unknown> ? DeepPartial<T[K]> : T[K];
};

/** Configuração como chega ao navegador: segredos vazios + quais têm valor salvo. */
export type SettingClientView<T> = {
  value: T;
  secrets: Record<string, boolean>;
  version: number;
  /** false = ainda não foi salva pela tela (valores vêm do .env/padrão) */
  saved: boolean;
  updatedAt: string | null;
};
