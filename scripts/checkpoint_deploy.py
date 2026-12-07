import argparse
import base64
import json
import os
import subprocess
import sys

SOURCES_FILE = "sources.json"


def run_step(cmd, check=True, env=None, input_text=None):
    res = subprocess.run(cmd, capture_output=True, text=True, env=env, input=input_text)
    if res.stdout.strip():
        print(res.stdout.strip())
    if res.stderr.strip():
        print(res.stderr.strip(), file=sys.stderr)
    if check and res.returncode != 0:
        raise SystemExit(res.returncode)
    return res


def mark_sources_done(slugs):
    if not slugs:
        return
    with open(SOURCES_FILE, "r", encoding="utf-8") as f:
        reg = json.load(f)
    slug_set = set(slugs)
    updated = []
    for entry in reg.get("sources", []):
        if entry["id"] in slug_set:
            entry["status"] = "done"
            updated.append(entry["id"])
    with open(SOURCES_FILE, "w", encoding="utf-8") as f:
        json.dump(reg, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print(f"Marked done in sources.json: {updated}")


def git_push_main():
    env = dict(os.environ)
    env["GCM_INTERACTIVE"] = "never"
    cred = subprocess.run(
        ["git", "credential-manager", "get"],
        input="protocol=https\nhost=github.com\nusername=TheHilichurl\n\n",
        capture_output=True,
        text=True,
        env=env,
        timeout=15,
    )
    creds = {}
    for line in cred.stdout.splitlines():
        if "=" in line:
            k, v = line.split("=", 1)
            creds[k.strip()] = v.strip()
    user = creds.get("username", "")
    pwd = creds.get("password", "")
    if not user or not pwd:
        raise SystemExit("ERROR: Git Credential Manager did not return credentials for TheHilichurl")

    basic = base64.b64encode(f"{user}:{pwd}".encode("utf-8")).decode("ascii")
    res = subprocess.run(
        ["git", "-c", f"http.https://github.com/.extraheader=AUTHORIZATION: Basic {basic}", "push", "origin", "main"],
        capture_output=True,
        text=True,
        env=env,
        timeout=180,
    )
    if res.stdout.strip():
        print(res.stdout.strip())
    if res.stderr.strip():
        print(res.stderr.strip())
    if res.returncode != 0:
        raise SystemExit(res.returncode)
    sha = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], text=True).strip()
    print(f"CHECKPOINT PUSHED OK -> origin/main ({sha})")


def main():
    parser = argparse.ArgumentParser(description="Rolling build -> verify -> commit -> push checkpoint")
    parser.add_argument("--message", "-m", required=True, help="Git commit message")
    parser.add_argument("--mark-done", nargs="*", default=[], help="Source IDs in sources.json to set status=done")
    parser.add_argument("--no-push", action="store_true", help="Skip git push (commit only)")
    args = parser.parse_args()

    mark_sources_done(args.mark_done)

    print("\n--- [1/4] Building site ---")
    run_step([sys.executable, "scripts/build_site.py"])

    print("\n--- [2/4] Verifying strict quality gates ---")
    run_step([sys.executable, "scripts/verify_site.py"])

    print("\n--- [3/4] Staging & auditing Git index ---")
    run_step(["git", "add", "-A"])
    for pat in ("*.png", "*.pdf", "raw_extract/*"):
        chk_lines = subprocess.check_output(["git", "ls-files", pat], text=True).splitlines()
        bad_lines = [
            ln for ln in chk_lines
            if ln.strip() and not (ln.strip().startswith("src/icons/") or ln.strip().startswith("docs/icons/"))
        ]
        if bad_lines:
            print(f"ERROR: Forbidden tracked files matching {pat}:\n" + "\n".join(bad_lines))
            raise SystemExit(1)

    diff_chk = subprocess.run(["git", "diff", "--cached", "--quiet"])
    if diff_chk.returncode == 0:
        print("No staged changes to commit.")
    else:
        run_step(["git", "commit", "-m", args.message])

    if not args.no_push:
        print("\n--- [4/4] Pushing to origin/main ---")
        git_push_main()


if __name__ == "__main__":
    main()
