import asyncio
import json

from src.heartbeat import HEARTBEAT_KEY, beat, run_heartbeat


class FakeRedis:
    def __init__(self, fail: bool = False):
        self.fail = fail
        self.calls: list[tuple[str, str, int | None]] = []

    async def set(self, name, value, ex=None):
        if self.fail:
            raise ConnectionError("redis fora do ar")
        self.calls.append((name, value, ex))


def test_beat_grava_chave_e_arquivo(tmp_path):
    redis = FakeRedis()
    alive = tmp_path / "alive"
    asyncio.run(beat(redis, {"queue": "certificados"}, alive))
    name, value, ex = redis.calls[0]
    assert name == HEARTBEAT_KEY and ex == 30
    payload = json.loads(value)
    assert payload["queue"] == "certificados" and payload["at"].endswith("Z")
    assert alive.read_text() == payload["at"]


def test_beat_ignora_falha_do_redis(tmp_path):
    alive = tmp_path / "alive"
    asyncio.run(beat(FakeRedis(fail=True), {}, alive))
    assert alive.exists()


def test_run_heartbeat_para_com_o_evento(tmp_path):
    redis = FakeRedis()

    async def scenario():
        stop = asyncio.Event()
        task = asyncio.create_task(run_heartbeat(redis, {}, stop, interval=0.01, alive_file=tmp_path / "a"))
        await asyncio.sleep(0.05)
        stop.set()
        await asyncio.wait_for(task, timeout=1)

    asyncio.run(scenario())
    assert len(redis.calls) >= 2
