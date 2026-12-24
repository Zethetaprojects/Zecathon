import asyncio

from app.main import RequestLimit


def _run(limit, paths, wait=0.2, hold=0.5):
    """Send requests concurrently through RequestLimit around an app that takes `hold` seconds."""
    async def slow_app(scope, receive, send):
        await asyncio.sleep(hold)
        await send({"type": "http.response.start", "status": 200, "headers": []})
        await send({"type": "http.response.body", "body": b"ok"})

    mw = RequestLimit(slow_app, limit=limit)
    mw.WAIT_SECONDS = wait

    async def one(path):
        out = {}
        async def send(message):
            if message["type"] == "http.response.start":
                out["status"] = message["status"]
        async def receive():
            return {"type": "http.request", "body": b""}
        await mw(scope={"type": "http", "path": path, "method": "GET", "headers": [], "query_string": b""}, receive=receive, send=send)
        return out["status"]

    async def main():
        return await asyncio.gather(*(one(p) for p in paths))
    return asyncio.run(main())


def test_extra_requests_get_a_quick_busy_reply():
    # Two slots, four requests that each take 0.5 s, 0.2 s patience: two served, two told to retry.
    assert sorted(_run(2, ["/api/a"] * 4)) == [200, 200, 503, 503]


def test_waiting_requests_are_served_when_a_slot_frees():
    assert _run(1, ["/api/a", "/api/b"], wait=2, hold=0.1) == [200, 200]


def test_health_and_static_files_are_not_limited():
    assert _run(1, ["/api/health", "/api/health", "/uploads/x.png", "/uploads/y.png"]) == [200, 200, 200, 200]
