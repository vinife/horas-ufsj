import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { getSession } from "@/lib/session"
import { db } from "@/lib/db"

export default async function Home() {
  const sessionId = (await cookies()).get("session")?.value
  if (!sessionId) redirect("/login")

  const session = await getSession(sessionId)
  if (!session) redirect("/api/auth/session/clear")

  const user = await db.user.findUnique({
    where: { id: session.sub },
    select: { role: true },
  });
  if (!user) redirect("/api/auth/session/clear")

  redirect(user.role === "ADMIN" ? "/admin" : "/student")
}
