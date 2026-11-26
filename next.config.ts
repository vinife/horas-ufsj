import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Gera .next/standalone (servidor mínimo) usado pela imagem Docker.
  output: "standalone",
  // pino usa worker threads opcionais: fica fora do bundle do servidor.
  serverExternalPackages: ["pino"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "drive.google.com",
        port: "",
      },
    ],
  },
  experimental: {
    serverActions: {
      // Server Actions com arquivo (termo de estágio do aluno e termo
      // assinado pela coordenação): MAX_UPLOAD_SIZE_BYTES (25 MB) + campos.
      bodySizeLimit: "26mb",
    },
  },
};

export default nextConfig;
