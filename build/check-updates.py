#!/usr/bin/env python3
"""Busca versiones nuevas de Singular, GMP, MPFR y FLINT y actualiza versions.env.

Imprime los cambios (una línea por cada uno) y sale con 0 aunque no haya ninguno.
emsdk NO se actualiza solo: un cambio de compilador puede romper cosas sutiles,
mejor subirlo a mano.
"""
import json, os, re, sys, urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
VERSIONS = ROOT / "versions.env"


def get(url, accept=None):
    req = urllib.request.Request(url, headers={"User-Agent": "singular-web-updater"})
    if accept:
        req.add_header("Accept", accept)
    tok = os.environ.get("GITHUB_TOKEN")
    if tok and "api.github.com" in url:
        req.add_header("Authorization", f"Bearer {tok}")
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read().decode()


def vkey(v):
    return [int(x) for x in re.findall(r"\d+", v)]


def latest_github_release(repo, pattern):
    """Última release publicada (no borrador ni prerelease) cuyo tag case con pattern."""
    rels = json.loads(get(f"https://api.github.com/repos/{repo}/releases?per_page=30"))
    tags = [r["tag_name"] for r in rels
            if not r["draft"] and not r["prerelease"] and re.fullmatch(pattern, r["tag_name"])]
    return max(tags, key=vkey) if tags else None


def latest_gnu(pkg):
    html = get(f"https://ftp.gnu.org/gnu/{pkg}/")
    vs = set(re.findall(rf"{pkg}-(\d+\.\d+(?:\.\d+)?)\.tar\.xz\"", html))
    return max(vs, key=vkey) if vs else None


def main():
    text = VERSIONS.read_text()
    cur = dict(re.findall(r"^(\w+)=(\S+)$", text, re.M))
    new = {
        "SINGULAR_TAG": latest_github_release("Singular/Singular", r"Release-\d+-\d+-\d+(p\d+)?"),
        "GMP_V": latest_gnu("gmp"),
        "MPFR_V": latest_gnu("mpfr"),
        "FLINT_V": (latest_github_release("flintlib/flint", r"v\d+\.\d+\.\d+") or "").lstrip("v") or None,
    }
    changes = []
    for k, v in new.items():
        if v and v != cur.get(k) and vkey(v) > vkey(cur.get(k, "0")):
            text = re.sub(rf"^{k}=.*$", f"{k}={v}", text, flags=re.M)
            changes.append(f"{k}: {cur.get(k)} -> {v}")
    if changes:
        VERSIONS.write_text(text)
    print("\n".join(changes))


if __name__ == "__main__":
    sys.exit(main())
