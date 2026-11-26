import { connection } from "next/server"
import { Suspense } from "react"
import { isDemoLoginEnabled } from "@/lib/server/demo-login"
import LoginPage from "./LoginPage"

export default async function Page() {
  // Lê DEMO_LOGIN em tempo de execução (não no build da imagem).
  await connection()
  return (
    <Suspense fallback={null}>
      <LoginPage demoLogin={isDemoLoginEnabled()} />
    </Suspense>
  )
}
