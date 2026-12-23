#!/usr/bin/env python3
"""Copy dist/PPSA96284 to a console whose ELF loader is running.
usage: install.py <console ip> [file names]   (build first with: make package)"""
import socket, struct, subprocess, sys, tempfile, os, time
from pathlib import Path
here = Path(__file__).resolve().parent
src = Path(os.environ.get("SRC", here.parent / "dist/PPSA96284"))
ip = sys.argv[1]
only = sys.argv[2:]
fnv_c = r'''#include <stdio.h>
int main(int c,char**v){unsigned long long h=1469598103934665603ull;FILE*f=fopen(v[1],"rb");int b;
while((b=getc(f))!=EOF)h=(h^b)*1099511628211ull;printf("%016llx",h);}'''
with tempfile.TemporaryDirectory() as t:
    elf, fnv = t + "/r.elf", t + "/fnv"
    subprocess.run([os.environ["PS5_PAYLOAD_SDK"] + "/bin/prospero-clang", "-O2", "-o", elf, here / "receiver.c"], check=True)
    subprocess.run(["cc", "-O2", "-x", "c", "-", "-o", fnv], input=fnv_c, text=True, check=True, env={k: v for k, v in os.environ.items() if k != "LD_LIBRARY_PATH"})
    ldr = socket.create_connection((ip, 9021), 10)
    ldr.sendall(open(elf, "rb").read())
    ldr.shutdown(socket.SHUT_WR)
    for _ in range(40):
        time.sleep(0.25)
        try: s = socket.create_connection((ip, 9555), 2); break
        except OSError: pass
    else:
        ldr.settimeout(1)
        sys.exit(f"the receiver did not start: {ldr.recv(4000)!r}")
    s.settimeout(120)
    r = s.makefile("r")
    bad = 0
    for f in sorted(p for p in src.rglob("*") if p.is_file()):
        name = f.relative_to(src).as_posix()
        if only and name not in only: continue
        t0 = time.time()
        s.sendall(struct.pack("<120sQ", name.encode(), f.stat().st_size))
        with open(f, "rb") as h: s.sendfile(h)
        want = f"{name} {f.stat().st_size} {subprocess.check_output([fnv, f], text=True)}"
        got = r.readline().strip()
        bad += got != want
        print("ok  " if got == want else "FAIL", got, f"{time.time() - t0:.1f}s", flush=True)
    s.sendall(bytes(128))
sys.exit(bad > 0)
