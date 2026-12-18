"""Build the supplementary national directory. Run with the French gzip JSON, CQC CSV and GeoNames archive in a local input folder."""

import csv, json, collections, zipfile, sys, io
from pathlib import Path

src = Path(sys.argv[1])
groups = collections.defaultdict(list)


def add(y, x, *row):
    groups[f"{int(y)}_{int(x)}"].append([y, x, *row])


import ijson, gzip, collections, json

c = collections.defaultdict(list)
for a in ijson.items(gzip.open(src / "france.gz"), "pmej.item.ege.item"):
    i = a["informationsGeneralesEGE"]
    if (
        i["dateFermeture"]
        or not i["dateOuverture"]
        or i["dateOuverture"] > "2026-12-01"
    ):
        continue
    for b in a["adresse"]:
        p = b.get("coordonneesGeographique") or {}
        try:
            y, x = float(p["directionLatitude"]), float(p["directionLongitude"])
        except:
            continue
        if 41 < y < 52 and -6 < x < 10:
            c[a["categorieentiteGeographiqueExercice"]].append(
                [
                    y,
                    x,
                    i["numFinessEge"],
                    i["nomEgeLong"] or i["nomEgeCourt"],
                    ", ".join(filter(None, [b["ligneQuatre"], b["ligneAcheminement"]])),
                ]
            )
            break
fr = c
for label, codes in {
    "Hospital": "101 106 355",
    "Clinic": "365",
    "Health centre": "603 124",
    "Medical practice": "617",
    "Mental health": "156 292 425",
    "Nursing home": "500",
    "Pharmacy": "620",
    "Laboratory": "611",
    "Rehabilitation": "109",
    "Dialysis": "146",
    "Long-term care": "362",
}.items():
    for code in codes.split():
        for y, x, id, name, addr in fr.get(code, []):
            if name:
                add(
                    y,
                    x,
                    "finess/" + id,
                    name,
                    label,
                    addr,
                    "FINESS",
                    "2026-12-01",
                    "https://www.data.gouv.fr/datasets/finess-structures-1",
                )
print("France", sum(map(len, groups.values())))
uk = list(csv.reader((src / "cqc.csv").open(encoding="cp1252", errors="replace")))[5:]
codes = {r[3].replace(" ", "") for r in uk if len(r) > 13}
lookup = {}
with zipfile.ZipFile(src / "gb.zip") as archive:
    for r in io.TextIOWrapper(archive.open("GB_full.txt")):
        t = r.split("\t")
        if t[1].replace(" ", "") in codes:
            lookup[t[1].replace(" ", "")] = float(t[9]), float(t[10])
for r in uk:
    if len(r) < 14 or not r[12].startswith("https://www.cqc.org.uk/location/"):
        continue
    pos = lookup.get(r[3].replace(" ", ""))
    if not pos:
        continue
    for kind, label in {
        "Hospital": "Hospital",
        "Urgent care centres": "Urgent care",
        "Hospitals - Mental health/capacity": "Mental health",
        "Clinic": "Clinic",
        "Hospice": "Hospice",
        "Nursing homes": "Nursing home",
        "Residential homes": "Residential care",
        "Rehabilitation (illness/injury)": "Rehabilitation",
        "Doctors/GPs": "Medical practice",
        "Dentist": "Dental care",
        "Diagnosis/screening": "Diagnostics",
        "Community services - Healthcare": "Community care",
    }.items():
        if kind in r[6].split("|"):
            add(
                *pos,
                "cqc/" + r[13],
                r[0],
                label,
                r[2] + " " + r[3] + " · Approximate postcode location",
                "CQC England",
                "2026-12-16",
                r[12],
            )
            break
print("Total", sum(map(len, groups.values())))
with zipfile.ZipFile("registers.zip", "w", zipfile.ZIP_DEFLATED) as z:
    for k, v in groups.items():
        z.writestr(k, json.dumps(v, ensure_ascii=False, separators=(",", ":")))
