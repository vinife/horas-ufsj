// Usa o mesmo carregador de env do Next.js, que expande variáveis
// como ${POSTGRES_USER} dentro do DATABASE_URL (o dotenv puro não expande).
import { loadEnvConfig } from "@next/env";
import { defineConfig } from "prisma/config";

loadEnvConfig(process.cwd());

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "bun prisma/seed.ts",
  },
  datasource: {
    url: process.env["DATABASE_URL"],
  },
});
