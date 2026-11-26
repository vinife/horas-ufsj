import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { GENESIS_HASH, verifyChain, type ChainReader, type ChainRow } from "./verify";

// Cadeia de mentira: o "conteúdo" de cada registro é o próprio seq.
function chain(count: number, start = 1, prev = GENESIS_HASH): ChainRow[] {
  const rows: ChainRow[] = [];
  for (let i = 0; i < count; i++) {
    const seq = BigInt(start + i);
    const hash = createHash("sha256").update(`${prev}|${seq}`).digest("hex");
    rows.push({ seq, prevHash: prev, hash, expected: hash });
    prev = hash;
  }
  return rows;
}

function reader(rows: ChainRow[], anchors: Record<string, string> = {}): ChainReader {
  return {
    rows: async (after, limit) => rows.filter((row) => row.seq > after).slice(0, limit),
    purgeAnchor: async (seq) => anchors[seq.toString()] ?? null,
  };
}

describe("verifyChain", () => {
  test("cadeia íntegra, em vários lotes", async () => {
    const rows = chain(25);
    const result = await verifyChain(reader(rows), 10);
    expect(result).toMatchObject({ ok: true, checked: 25, firstSeq: "1", headSeq: "25", headHash: rows[24].hash });
  });

  test("conteúdo adulterado: aponta o registro", async () => {
    const rows = chain(10);
    rows[6] = { ...rows[6], expected: "outro-hash" };
    const result = await verifyChain(reader(rows));
    expect(result.ok).toBe(false);
    expect(result.problem).toMatchObject({ seq: "7", reason: "hash" });
    expect(result.checked).toBe(6);
  });

  test("registro apagado no meio: buraco na sequência", async () => {
    const rows = chain(10).filter((row) => row.seq !== BigInt(4));
    const result = await verifyChain(reader(rows));
    expect(result.problem).toMatchObject({ seq: "5", reason: "gap" });
  });

  test("hash recalculado só num registro quebra o elo do seguinte", async () => {
    const rows = chain(5);
    rows[2] = { ...rows[2], hash: "forjado", expected: "forjado" };
    const result = await verifyChain(reader(rows));
    expect(result.problem).toMatchObject({ seq: "4", reason: "prevHash" });
  });

  test("início depois de uma purga precisa da âncora certa", async () => {
    const all = chain(10);
    const remaining = all.slice(5); // purga apagou seq 1..5
    expect((await verifyChain(reader(remaining, { "5": all[4].hash }))).ok).toBe(true);
    expect((await verifyChain(reader(remaining))).problem?.reason).toBe("start");
    expect((await verifyChain(reader(remaining, { "5": "errada" }))).problem?.reason).toBe("start");
  });

  test("auditoria vazia é íntegra", async () => {
    expect(await verifyChain(reader([]))).toMatchObject({ ok: true, checked: 0, headSeq: null });
  });
});
