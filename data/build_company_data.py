#!/usr/bin/env python3
"""
Builds LeetHint's company data from liquidslr/leetcode-company-wise-problems
(https://github.com/liquidslr/leetcode-company-wise-problems — lists updated
2026-10; no licence file: used with credit, removed if the author objects),
merged with the older hxu296/leetcode-company-wise-problems-2022 lists (MIT)
already in this repo.

  python3 -I data/build_company_data.py            # clones the repo (data only) into a temp dir
  python3 -I data/build_company_data.py <clone>    # or use an existing clone

Writes
  data/company-problems.json  — the Companies tab:
    { source, builtAt, problems: [[slug, title, diff, premium], ...],
      companies: { "Amazon": [[problemIndex, freq, recency, oldCount], ...] } }
      freq     frequency score 0-100 from the new lists (null: only in the 2022 list)
      diff     "E" | "M" | "H" | ""        premium 0/1 (LeetCode's own flag)
      recency  0 last 30 days · 1 last 3 months · 2 last 6 months · 3 older · 4 only in the 2022 list
      oldCount times reported in the 2022 list (0: not in it)
    Rows: new-list problems by frequency; a company with fewer than MERGE_BELOW
    new problems gets its 2022 problems appended (recency 4).
  data/companies.json — "Asked by" (top 4 companies per problem): { slug: [company, ...] },
    by frequency in the new lists, topped up from the old tags.
Nothing in the clone is executed: only its CSV files are read.
"""
import csv, json, os, re, ssl, subprocess, sys, tempfile, datetime, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
REPO = "https://github.com/liquidslr/leetcode-company-wise-problems.git"
MERGE_BELOW = 30     # a company with fewer new problems also gets its 2022 list
MIN_PROBLEMS = 5     # smaller lists aren't worth a dropdown entry
PERIODS = [("1. Thirty Days.csv", 0), ("2. Three Months.csv", 1), ("3. Six Months.csv", 2)]
ALIASES = {"facebook": "Meta", "tiktok": "TikTok"}   # old (2022) spelling → new name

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

    # The 2022 lists, kept beside the data (not shipped): copied once from the old files
    legacy, legacy_tags = os.path.join(HERE, "company-problems-2022.json"), os.path.join(HERE, "companies-2022.json")
    if not os.path.exists(legacy):
        with open(os.path.join(HERE, "company-problems.json")) as f, open(legacy, "w") as g: g.write(f.read())
    if not os.path.exists(legacy_tags):
        with open(os.path.join(HERE, "companies.json")) as f, open(legacy_tags, "w") as g: g.write(f.read())
    old = json.load(open(legacy))["companies"]
    old_tags = json.load(open(legacy_tags))
    by_norm = {norm(c): c for c in new}
    rename = lambda c: ALIASES.get(norm(c)) or by_norm.get(norm(c)) or c

    companies = {}
    names = set(new) | {rename(c) for c in old}
    for company in sorted(names, key=str.lower):
        rows = []
        fresh = new.get(company, {})
        for slug, (title, freq, diff, rec) in sorted(fresh.items(), key=lambda kv: (-kv[1][1], kv[1][3], kv[1][0])):
            d, paid = meta.get(slug, (diff, 0))
            rows.append([slug, title, freq, d or diff, paid, rec, 0])
        old_rows = next((v for k, v in old.items() if rename(k) == company), [])
        old_count = {r[0]: r[2] for r in old_rows}
        for r in rows:
            r[6] = old_count.get(r[0], 0)
        if len(fresh) < MERGE_BELOW:
            have = {r[0] for r in rows}
            for slug, title, count, diff, paid, *_ in old_rows:
                if slug not in have:
                    d, p = meta.get(slug, (diff, paid))
                    rows.append([slug, title, None, d or diff, p, 4, count])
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
        "source": f"github.com/liquidslr/leetcode-company-wise-problems ({commit}), with older lists from github.com/hxu296/leetcode-company-wise-problems-2022 (MIT)",
        "builtAt": datetime.date.today().isoformat(),
        "problems": problems,
        "companies": companies,
    }
    with open(os.path.join(HERE, "company-problems.json"), "w") as f:
        json.dump(doc, f, separators=(",", ":"), ensure_ascii=False)

    # "Asked by": top 4 companies per problem by frequency, topped up with the old tags
    seen = {}
    for company, rows in new.items():
        for slug, (title, freq, diff, rec) in rows.items():
            seen.setdefault(slug, []).append((-freq, rec, company))
    tags = {}
    for slug in set(seen) | set(old_tags):
        top = [c for _, _, c in sorted(seen.get(slug, []))][:4]
        for c in old_tags.get(slug, []):
            c = rename(c)
            if len(top) < 4 and c not in top:
                top.append(c)
        if top:
            tags[slug] = top
    with open(os.path.join(HERE, "companies.json"), "w") as f:
        json.dump(tags, f, separators=(",", ":"), ensure_ascii=False)

    total = sum(len(v) for v in companies.values())
    merged = sum(1 for c, v in companies.items() if any(r[2] == 4 for r in v))
    print(f"\ncompany-problems.json: {len(companies)} companies, {total} rows ({merged} topped up with 2022 data), "
          f"{os.path.getsize(os.path.join(HERE, 'company-problems.json')) // 1024} KB")
    print(f"companies.json: {len(tags)} problems, {os.path.getsize(os.path.join(HERE, 'companies.json')) // 1024} KB")
    for c in ("Amazon", "Google", "Meta", "Microsoft"):
        v = companies.get(c, [])
        print(f"  {c}: {len(v)} problems, top 3: {[problems[r[0]][1] for r in v[:3]]}, last 30 days: {sum(1 for r in v if r[2] == 0)}")


if __name__ == "__main__":
    main()
