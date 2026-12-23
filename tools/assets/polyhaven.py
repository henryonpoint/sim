"""Downloads CC0 assets from Poly Haven into a cache folder outside the game.
usage: python3 polyhaven.py CACHE model:id[:res] tex:id[:res] ...
"""
import concurrent.futures as cf, hashlib, json, os, sys, urllib.request

UA = {"User-Agent": "sim-asset-fetch"}

def get(url):
    with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
        return r.read()

def save(url, path, md5=None):
    if os.path.exists(path) and (not md5 or hashlib.md5(open(path, "rb").read()).hexdigest() == md5):
        return
    os.makedirs(os.path.dirname(path), exist_ok=True)
    data = get(url)
    if md5 and hashlib.md5(data).hexdigest() != md5:
        raise RuntimeError(f"bad download: {url}")
    open(path, "wb").write(data)

def main(cache, wants):
    jobs = []
    for want in wants:
        kind, name, *res = want.split(":")
        res = res[0] if res else "2k"
        files = json.loads(get(f"https://api.polyhaven.com/files/{name}"))
        root = os.path.join(cache, name)
        if kind == "model":
            if "gltf" not in files:
                print("skipped, no glTF version:", name)
                continue
            g = files["gltf"].get(res) or files["gltf"][sorted(files["gltf"])[0]]
            g = g["gltf"]
            jobs.append((g["url"], os.path.join(root, f"{name}.gltf"), g["md5"]))
            for rel, f in g["include"].items():
                p = os.path.normpath(os.path.join(root, rel))
                assert p.startswith(os.path.normpath(root))
                jobs.append((f["url"], p, f["md5"]))
        else:
            for m in ("Diffuse", "nor_gl", "Rough", "AO", "Displacement"):
                if m in files:
                    f = files[m][res].get("jpg") or files[m][res]["png"]
                    jobs.append((f["url"], os.path.join(root, m + os.path.splitext(f["url"])[1]), f["md5"]))
    with cf.ThreadPoolExecutor(8) as ex:
        for r in [ex.submit(save, *j) for j in jobs]:
            r.result()
    print(len(jobs), "files ready")

if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
