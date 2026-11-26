// Carrega o .env (fora do Docker) com o mesmo carregador do Next, que expande
// ${VAR} dentro dos valores. Precisa ser o PRIMEIRO import do worker: vários
// módulos (db, filas) leem process.env ao serem importados.
import { loadEnvConfig } from "@next/env";

loadEnvConfig(process.cwd());
