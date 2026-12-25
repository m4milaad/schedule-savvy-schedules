"""Fixed private target. Each cohort holds one real SSE connection per account."""
import asyncio
import collections
import json
import sys
from pathlib import Path
import run
import time

from run import people, visit

cohort, size, start = map(int, sys.argv[1:4])
roster = "--roster" in sys.argv
soak = "--soak" in sys.argv
if soak:
    run.mix = ["session"] * 10
owners = {}
assert 0 <= cohort < 8 and size in (250, 5000)
offset = cohort * 5000
opened = []
errors = collections.Counter()
live = {}
seen = set()
reads = []
stop = start + size / 25 + (7210 if soak else 280 if roster else 125 if size == 5000 else 20)


async def connect(i):
    writer = None
    try:
        before = time.monotonic()
        async with asyncio.timeout(10):
            reader, writer = await asyncio.open_connection("edge", 8000)
            writer.write(("GET /api/v1/portal/events/ HTTP/1.1\r\nHost: localhost\r\n"
                          "Cookie: acadex_v1_session=" + people[i][2] + "\r\n\r\n").encode())
            headers = await reader.readuntil(b"\r\n\r\n")
            if headers.split()[1] != b"200" or b"text/event-stream" not in headers:
                errors[headers.split()[1].decode()] += 1
                return
            await reader.readuntil(b"data: refresh\n\n")
        opened.append(round((time.monotonic() - before) * 1000, 1))
        previous = owners.get(i)
        owners[i] = asyncio.current_task()
        live[i] = time.time()
        if previous:
            previous.cancel()
        while True:
            async with asyncio.timeout(35):
                line = await reader.readline()
            if not line or line == b"0\r\n":
                errors["closed"] += 1
                return
            if line.startswith((b": heartbeat", b"data:")):
                live[i] = time.time()
            if line.startswith(b"data: Notice"):
                seen.add(i)
    except Exception as exc:
        errors[type(exc).__name__] += 1
    finally:
        if owners.get(i) is asyncio.current_task():
            del owners[i]
            live.pop(i, None)
        if writer:
            writer.close()


async def full_roster():
    # A single paced read from every account after the stream ramp.
    begin = start + size / 25 + 10
    semaphore = asyncio.Semaphore(8)

    async def read(i):
        async with semaphore:
            if i not in live:
                reads.append(("offline", "missing_stream", 0))
                return
            reads.append(await asyncio.to_thread(visit, i))

    async with asyncio.TaskGroup() as group:
        for i in range(size):
            await asyncio.sleep(max(.025, begin + i / 20 - time.time()))
            if len(reads) > 100 and i - len(reads) > 200:
                break
            group.create_task(read(offset + i))


async def rotate(tasks):
    # The test harness prepares fresh one-hour sessions. Verify all identities
    # before replacing streams, keeping the old stream until the new one opens.
    for epoch in (2500, 5000):
        await asyncio.sleep(max(0,start + epoch - time.time()))
        for attempt in range(45):
            fresh = [line.split() for line in Path("/clients/ready").read_text().splitlines()]
            if len(fresh) == len(people) and all(a[:2]==b[:2] and a[2]!=b[2] for a,b in zip(people,fresh)):
                break
            await asyncio.sleep(2)
        else:
            errors["session_renewal_failed"] += size
            return
        for i in range(offset,offset+size):
            people[i] = fresh[i]
            tasks.append(asyncio.create_task(connect(i)))
            await asyncio.sleep(.05)


async def activity():
    i = 0
    while time.time() < stop:
        if live:
            account = offset + i % len(live)
            if account in live:
                reads.append(await asyncio.to_thread(visit, account))
            i += 1
        await asyncio.sleep(.28 if soak else .08)


def report(final=False):
    record = dict(t=int(time.time()), live=len(live), fresh=sum(time.time()-t < 30 for t in live.values()),
                  received=len(seen), errors=dict(errors), reads=len(reads), opened=len(opened))
    if final:
        record.update(latency=opened, samples=reads)
    print(json.dumps(record), flush=True)


async def main():
    await asyncio.sleep(max(0, start-time.time()))
    tasks = [asyncio.create_task(full_roster() if roster else activity())]
    if soak:
        tasks.append(asyncio.create_task(rotate(tasks)))
    for i in range(size):
        if sum(errors.values()) > max(5, i*.02):
            break
        tasks.append(asyncio.create_task(connect(offset+i)))
        if i % 125 == 0:
            report()
        await asyncio.sleep(max(0.01, start+(i+1)/25-time.time()))
    while time.time() < stop and sum(errors.values()) <= size*.02:
        report()
        await asyncio.sleep(min(5, max(0, stop-time.time())))
    report(True)
    for task in tasks:
        task.cancel()
    await asyncio.gather(*tasks, return_exceptions=True)


asyncio.run(main())
