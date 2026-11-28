#!/usr/bin/env python3
"""Captures the review queue picker of the real CLI into picker.json.

  python3 .factory/marketing/demo/capture-terminal.py

Runs apps/cli/dist/cli.js (build it first with `bun run build`) in a pseudo-terminal.
fetch-mock.mjs answers its Azure DevOps calls with made-up pull requests, and the fake
Azure CLI of the e2e tests signs it in, so nothing reaches the network. The keys below
are sent at fixed times; record.ts replays the output with the same timing.

Three cosmetic changes are made to the captured text, so that it reads as a normal run:
the port (4747 is the default; the capture uses another one), the launch key (printed
only because the capture runs with --no-open), and the fake tenant name.
"""
import fcntl
import json
import os
import pty
import re
import select
import signal
import struct
import tempfile
import termios
import time
from pathlib import Path

KIT = Path(__file__).resolve().parent
ROOT = KIT.parents[2]
COLUMNS, ROWS = 96, 12
PORT = 4801
# Seconds after start, and the bytes to send: Down, then Enter.
KEYS = [(1.9, "\x1b[B"), (3.0, "\r")]

config = Path(tempfile.mkdtemp(prefix="azdiffs-demo-"))
(config / "azdiffs").mkdir(mode=0o700)
settings = config / "azdiffs" / "config.json"
settings.write_text(json.dumps({
    "version": 1,
    "defaultOrganization": "contoso",
    "organizations": {"contoso": {"project": "Payments", "auth": {"method": "azure-cli", "tenant": None}}},
}))
settings.chmod(0o600)
environment = {
    **os.environ,
    "XDG_CONFIG_HOME": str(config),
    "AZDIFFS_AZ_PATH": str(ROOT / "apps/web/e2e/support/fake-az"),
    "TERM": "xterm-256color",
}
command = ["node", "--import", str(KIT / "fetch-mock.mjs"), str(ROOT / "apps/cli/dist/cli.js"),
           "--no-open", "--port", str(PORT)]

pid, fd = pty.fork()
if pid == 0:
    os.chdir(config)  # not a clone, so the CLI shows the review queue
    os.execvpe(command[0], command, environment)
fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", ROWS, COLUMNS, 0, 0))
start, events, sent = time.time(), [], 0
while time.time() - start < KEYS[-1][0] + 1.5:
    if sent < len(KEYS) and time.time() - start >= KEYS[sent][0]:
        os.write(fd, KEYS[sent][1].encode())
        sent += 1
    if select.select([fd], [], [], 0.02)[0]:
        try:
            data = os.read(fd, 65536)
        except OSError:
            break
        if not data:
            break
        events.append([round(time.time() - start, 3), data.decode("utf-8", "replace")])
try:
    os.kill(pid, signal.SIGKILL)
except ProcessLookupError:
    pass

for event in events:
    text = re.sub(r"#key=\S+", "", event[1])
    text = text.replace(f"127.0.0.1:{PORT}", "127.0.0.1:4747")
    event[1] = text.replace("fake-e2e-tenant", "contoso.onmicrosoft.com")
(KIT / "picker.json").write_text(json.dumps(events))
print(f"picker.json: {len(events)} output events, {events[-1][0]} s")
