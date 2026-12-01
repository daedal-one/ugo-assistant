import asyncio

from ..autoselect.router import AutoSelect


class Engines:
    def __init__(self, engines):
        self.all = {engine.id: engine for engine in engines}
        self.autoselect = AutoSelect(self)

    async def start(self):
        await asyncio.gather(*(engine.start() for engine in self.all.values()))

    async def close(self):
        await asyncio.gather(*(engine.close() for engine in self.all.values()))

    def get(self, engine_id):
        engine = self.all.get(engine_id)
        if engine is None:
            raise ValueError(f"Motore sconosciuto: {engine_id}")
        if not engine.status.available:
            raise ValueError(f"{engine.title} non è disponibile: {engine.status.reason}")
        return engine

    def available(self):
        return [engine for engine in self.all.values() if engine.status.available]

    def describe(self):
        return [
            {"id": e.id, "title": e.title, "available": e.status.available,
             "reason": e.status.reason, "account": e.status.account}
            for e in self.all.values()
        ]
