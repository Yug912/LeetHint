#!/usr/bin/env python3
"""
Builds LeetHint's company data from liquidslr/leetcode-company-wise-problems
(https://github.com/liquidslr/leetcode-company-wise-problems — lists updated
2026-10; no licence file: used with credit, removed if the author objects).
Only this data is used (the older 2022 lists were dropped on 2026-11-30).

  python3 -I data/build_company_data.py            # clones the repo (data only) into a temp dir
  python3 -I data/build_company_data.py <clone>    # or use an existing clone

Writes
  data/company-problems.json  — the Companies tab:
    { source, builtAt, problems: [[slug, title, diff, premium], ...],
      companies: { "Amazon": [[problemIndex, freq, recency, oldCount], ...] } }
      freq     frequency score 0-100
      diff     "E" | "M" | "H" | ""        premium 0/1 (LeetCode's own flag)
      recency  0 last 30 days · 1 last 3 months · 2 last 6 months · 3 older
      oldCount always 0 (kept for the format)
    Rows: by frequency; companies with fewer than MIN_PROBLEMS problems are left out.
  data/companies.json — "Asked by" (top 4 companies per problem by frequency): { slug: [company, ...] }.
Nothing in the clone is executed: only its CSV files are read.
"""
import csv, json, os, re, ssl, subprocess, sys, tempfile, datetime, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = "https://github.com/liquidslr/leetcode-company-wise-problems.git"
MIN_PROBLEMS = 5     # smaller lists aren't worth a dropdown entry
PERIODS = [("1. Thirty Days.csv", 0), ("2. Three Months.csv", 1), ("3. Six Months.csv", 2)]

ctx = ssl.create_default_context(cafile="/etc/ssl/cert.pem" if os.path.exists("/etc/ssl/cert.pem") else None)
norm = lambda s: re.sub(r"[^a-z0-9]", "", (s or "").lower())


def slug_of(link):
    m = re.search(r"/problems/([a-z0-9-]+)", str(link or ""))
    return m.group(1) if m else ""


def read_csv(path):
    if not os.path.isfile(path):
        return []
    with open(path, newline="", encoding="utf-8") as f:
        return list(csv.DictReader(f))


def leetcode_meta():
    """slug → (difficulty letter, premium 0/1) for every LeetCode problem."""
    query = """query q($skip: Int!, $limit: Int!) { questionList(categorySlug: "", limit: $limit, skip: $skip, filters: {})
      { totalNum data { titleSlug difficulty isPaidOnly } } }"""
    meta, skip = {}, 0
    while True:
        body = json.dumps({"query": query, "variables": {"skip": skip, "limit": 100}}).encode()
        req = urllib.request.Request("https://leetcode.com/graphql", data=body, headers={
            "Content-Type": "application/json", "Referer": "https://leetcode.com/problemset/", "User-Agent": "LeetHint/1.0"})
        with urllib.request.urlopen(req, context=ctx, timeout=30) as r:
            page = json.loads(r.read())["data"]["questionList"]
        for q in page["data"]:
            meta[q["titleSlug"]] = ((q["difficulty"] or " ")[0].upper().strip(), 1 if q["isPaidOnly"] else 0)
        skip += len(page["data"])
        if skip >= page["totalNum"] or not page["data"]:
            return meta


def new_lists(root):
    """company → { slug: [title, freq, diff, recency] } from the new repo"""
    out = {}
    for company in sorted(os.listdir(root)):
        d = os.path.join(root, company)
        if not os.path.isdir(d) or company.startswith("."):
            continue
        rows = {}
        for r in read_csv(os.path.join(d, "5. All.csv")):
            slug = slug_of(r.get("Link"))
            if not slug:
                continue
            try:
                freq = round(float(r.get("Frequency") or 0), 1)
            except ValueError:
                freq = 0.0
            diff = (r.get("Difficulty") or " ")[0].upper().strip()
            rows[slug] = [(r.get("Title") or slug).strip(), freq, diff, 3]
        for name, rec in PERIODS:
            for r in read_csv(os.path.join(d, name)):
                slug = slug_of(r.get("Link"))
                if slug in rows:
                    rows[slug][3] = min(rows[slug][3], rec)
        if rows:
            out[company] = rows
    return out


def main():
    root = sys.argv[1] if len(sys.argv) > 1 else None
    tmp = None
    if not root:
        tmp = tempfile.mkdtemp(prefix="liquidslr-")
        subprocess.run(["git", "clone", "-q", "--depth", "1", REPO, tmp], check=True)
        root = tmp
    commit = subprocess.run(["git", "-C", root, "log", "-1", "--format=%cs"], capture_output=True, text=True).stdout.strip()

    print("LeetCode problem list (difficulty, Premium)…")
    meta = leetcode_meta()
    new = new_lists(root)
    print(f"{len(new)} companies in the new lists")

    companies = {}
    for company in sorted(new, key=str.lower):
        rows = []
        for slug, (title, freq, diff, rec) in sorted(new[company].items(), key=lambda kv: (-kv[1][1], kv[1][3], kv[1][0])):
            d, paid = meta.get(slug, (diff, 0))
            rows.append([slug, title, freq, d or diff, paid, rec, 0])
        if len(rows) >= MIN_PROBLEMS:
            companies[company] = rows

    # Compact: each problem once (slug, title, difficulty, Premium); company rows keep only
    # [index into problems, freq, recency, oldCount] — one problem is in up to 400 lists
    index, problems = {}, []
    for rows in companies.values():
        for slug, title, freq, diff, paid, rec, oc in rows:
            if slug not in index:
                index[slug] = len(problems)
                problems.append([slug, title, diff, paid])
    companies = {c: [[index[r[0]], r[2], r[5], r[6]] for r in rows] for c, rows in companies.items()}
    doc = {
        "source": f"github.com/liquidslr/leetcode-company-wise-problems ({commit})",
        "builtAt": datetime.date.today().isoformat(),
        "problems": problems,
        "companies": companies,
    }
    with open(os.path.join(HERE, "company-problems.json"), "w") as f:
        json.dump(doc, f, separators=(",", ":"), ensure_ascii=False)

    # "Asked by": the top 4 companies per problem, by frequency
    seen = {}
    for company, rows in new.items():
        for slug, (title, freq, diff, rec) in rows.items():
            seen.setdefault(slug, []).append((-freq, rec, company))
    tags = {slug: [c for _, _, c in sorted(v)][:4] for slug, v in seen.items()}
    with open(os.path.join(HERE, "companies.json"), "w") as f:
        json.dump(tags, f, separators=(",", ":"), ensure_ascii=False)

    total = sum(len(v) for v in companies.values())
    print(f"\ncompany-problems.json: {len(companies)} companies, {total} rows, "
          f"{os.path.getsize(os.path.join(HERE, 'company-problems.json')) // 1024} KB")
    print(f"companies.json: {len(tags)} problems, {os.path.getsize(os.path.join(HERE, 'companies.json')) // 1024} KB")
    for c in ("Amazon", "Google", "Meta", "Microsoft"):
        v = companies.get(c, [])
        print(f"  {c}: {len(v)} problems, top 3: {[problems[r[0]][1] for r in v[:3]]}, last 30 days: {sum(1 for r in v if r[2] == 0)}")


if __name__ == "__main__":
    main()
