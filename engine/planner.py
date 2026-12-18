"""Question → plan, without a language model.

A small grammar reads time ("since yesterday", "nas últimas 6 horas") and distance ("within 120 km
of", "perto de"); the gazetteer reads places, regions and typos; word lists read the kinds of record
and the visual concepts in English, Portuguese and Spanish. With a real text encoder (multilingual
e5) the words no list knows are matched by meaning to the nearest listed word or concept, in any
language. Every span the planner understood comes back with its role, so the interface can show
its reading of the question.
"""
import json, math, re
from datetime import datetime, timedelta
from pathlib import Path
import numpy as np
from engine.encoders import fold
from engine.gazetteer import COMMON, DIRS, DIR_NAME, key, part

HERE = Path(__file__).resolve().parent
CONCEPTS = json.loads((HERE / "concepts.json").read_text(encoding="utf-8"))
KIND_SIM, CONCEPT_SIM = 0.82, 0.80  # cosine floors for the real encoder; it may carry calibrated ones


def _set(s):
    return set(key(s).split())


STOP = _set("""the a an of on in at to for from with by and or is are was were be been any some all what which where who
how show me my list find give tell there their this that these those it its as about into than then do does did can could
should would please just only also so if not no yes new latest recent current now right happening going
o os as um uma uns umas de do da dos das em no na nos nas ao aos à para por pelo pela com e ou que qual quais onde quem
como há existe existem algum alguma alguns algumas todos todas me mostra mostrar mostre ver lista diz sobre entre isto isso
este esta estes estas mais muito já agora houve
el la los las un una unos unas del al en y cual cuales donde quien hay muestra ver sobre estos ya ahora""")

# --------------------------------------------------------------------------- time words
TODAY, YEST, BEFORE_YEST = _set("today hoje hoy heute"), _set("yesterday ontem ayer"), _set("anteontem anteayer")
SINCE = _set("since desde from after após depois starting")
THIS = _set("this esta este current corrente")
LAST = _set("""last past previous prior último últimos última últimas passado passados passada passadas pasado pasados
pasada pasadas""")
AGO, HACE = _set("ago atrás"), _set("há hace")
FILL = _set("in the over during within for nas nos na no em durante en las los el la de do da dos das os as o since desde")
UNIT = {**dict.fromkeys(_set("h hr hrs hour hours hora horas"), "h"), **dict.fromkeys(_set("min mins minute minutes minuto minutos"), "min"),
        **dict.fromkeys(_set("d day days dia dias día días"), "d"), **dict.fromkeys(_set("w wk week weeks semana semanas"), "w"),
        **dict.fromkeys(_set("month months mes meses mês"), "mo"), **dict.fromkeys(_set("year years ano anos año años"), "y")}
SPAN = {"h": 1, "min": 1 / 60, "d": 24, "w": 168, "mo": 720, "y": 8760}
NUMW = {"one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "twelve": 12,
        "few": 3, "couple": 2, "um": 1, "uma": 1, "dois": 2, "duas": 2, "tres": 3, "quatro": 4, "cinco": 5, "seis": 6, "sete": 7,
        "oito": 8, "nove": 9, "dez": 10, "doze": 12, "poucos": 3, "poucas": 3, "uno": 1, "cuatro": 4, "siete": 7, "ocho": 8,
        "nueve": 9, "diez": 10, "doce": 12, "pocos": 3, "pocas": 3}
WEEKDAY = {"monday": 0, "tuesday": 1, "wednesday": 2, "thursday": 3, "friday": 4, "saturday": 5, "sunday": 6,
           "mon": 0, "tue": 1, "wed": 2, "thu": 3, "fri": 4, "sat": 5, "sun": 6,
           "segunda": 0, "terca": 1, "quarta": 2, "quinta": 3, "sexta": 4, "sabado": 5, "domingo": 6,
           "lunes": 0, "martes": 1, "miercoles": 2, "jueves": 3, "viernes": 4}
BARE_WEEKDAY = _set("monday tuesday wednesday thursday friday saturday sunday lunes martes miércoles jueves viernes")
ON = _set("on na no el last passada passado pasado this esta este")
MONTH = {}
for i, names in enumerate(["january jan janeiro enero", "february feb fevereiro fev febrero", "march mar março marzo",
                           "april apr abril abr", "may maio mai mayo", "june jun junho junio", "july jul julho julio",
                           "august aug agosto ago", "september sep sept setembro set septiembre", "october oct outubro out octubre",
                           "november nov novembro noviembre", "december dec dezembro dez diciembre dic"], 1):
    for n in _set(names):
        MONTH[n] = i
DAYNUM = re.compile(r"^(\d{1,2})(st|nd|rd|th|o|º|ª)?$")
NUMUNIT = re.compile(r"^(\d+)(h|d|w|min|km|mi)$")

# --------------------------------------------------------------------------- place words
DUNIT = {**dict.fromkeys(_set("km kms kilometre kilometres kilometer kilometers quilómetro quilómetros quilômetro quilômetros kilómetro kilómetros"), 1.0),
         **dict.fromkeys(_set("mi mile miles milha milhas"), 1.609)}
DPRE = _set("within inside under up to less than dentro de num numa raio até a menos en un radio about around approximately cerca aprox roughly max")
CONN = _set("to of de do da dos das del al a the")
NEAR = _set("near nearby around close next outside perto próximo próxima junto arredores torno redor cerca alrededor alrededores vicinity surroundings")
NEED_TO = _set("close next")
NEAR_PRE = _set("em ao nos nas en los in the")
WEAK = _set("in at em no na nos nas en over across inside throughout de do da dos das from")
ARTICLE = _set("the o a os as el la los las")

# --------------------------------------------------------------------------- what and how
_FIRE = "fire|fires|wildfire|wildfires|forest fire|forest fires|incêndio|incêndios|incendio|incendios|fogo|fogos|incêndio florestal|incêndios florestais|incêndio rural|incêndios rurais|incendios forestales|blaze|blazes"
_FLOOD = "flood|floods|flooding|flash flood|flash floods|inundation|cheia|cheias|inundação|inundações|inundacion|inundaciones|alagamento|alagamentos|enchente|enchentes|riada|riadas"
KIND_WORDS = {
    "heat": _FIRE + "|hotspot|hotspots|hot spot|hot spots|thermal|thermal anomaly|thermal anomalies|frp|fire radiative power|firms|viirs|modis|heat|calor|foco de calor|focos de calor|focos de incêndio|lume|chamas|flames|burning|queimada|queimadas",
    "civil": _FIRE + "|" + _FLOOD + "|civil protection|proteção civil|protecção civil|protección civil|anepc|prociv|ocorrência|ocorrências|occurrence|occurrences|incident|incidents|incidente|incidentes|rescue|rescues|resgate|resgates|salvamento|accident|accidents|acidente|acidentes|road accident|acidente rodoviário|firefighters|bombeiros|bomberos|emergency|emergencies|emergência|emergências|emergencia|landslide|landslides|deslizamento|derrocada",
    "quake": "quake|quakes|earthquake|earthquakes|seismic|seismicity|tremor|tremors|aftershock|aftershocks|sismo|sismos|sísmico|sismicidade|abalo|abalos|abalo sísmico|terramoto|terramotos|terremoto|terremotos|réplica|réplicas|magnitude",
    "warning": _FLOOD + "|warning|warnings|alert|alerts|alerta|alertas|aviso|avisos|meteoalarm|storm|storms|tempestade|tempestades|temporal|tormenta|tormentas|heatwave|heatwaves|heat wave|heat waves|onda de calor|ola de calor|cold wave|vaga de frio|ola de frío|wind|winds|vento|ventos|viento|vientos|gale|gales|rain|rainfall|heavy rain|chuva|chuvas|chuva forte|lluvia|lluvias|precipitation|precipitação|snow|snowfall|neve|nieve|thunderstorm|thunderstorms|trovoada|trovoadas|tormenta eléctrica|fog|nevoeiro|niebla|ice|frost|gelo|geada|hielo|helada|avalanche|avalanches|coastal|waves|ondas|agitação marítima|swell|tsunami",
    "station": "station|stations|estação|estações|estación|estaciones|weather station|weather stations|metar|temperature|temperatures|temperatura|temperaturas|observation|observations|observação|observações|readings|wind speed|velocidade do vento|airport weather|wind|winds|vento|ventos",
}
IMAGERY = "satellite|satellites|satélite|satélites|imagery|image|images|imagem|imagens|imagen|imágenes|photo|photos|foto|fotos|picture|pictures|sentinel|sentinel 2|from space|do espaço|desde el espacio|from above|visto de cima|aerial|aérea|aéreas|aérea|landsat|looks like|look like|parece|parecem"


def _phrases(text):
    return {tuple(key(p).split()) for p in text.split("|") if key(p)}


KIND_PHRASES = {}
for _kind, _words in KIND_WORDS.items():
    for _p in _phrases(_words):
        KIND_PHRASES.setdefault(_p, set()).add(_kind)
CONCEPT_PHRASES = {}
for _c in CONCEPTS:
    for _p in _phrases("|".join([_c["label"]] + _c["aliases"])):
        CONCEPT_PHRASES.setdefault(_p, _c["label"])
CONCEPT_BY_LABEL = {c["label"]: c for c in CONCEPTS}
IMAGERY_TABLE = {p: "imagery" for p in _phrases(IMAGERY)}
TOKEN = re.compile(r"\d{4}-\d{2}-\d{2}|[^\W_]+")


class Tok:
    __slots__ = ("orig", "f", "start", "end")

    def __init__(self, m):
        self.orig, self.start, self.end = m.group(), m.start(), m.end()
        self.f = key(self.orig) if not self.orig[:4].isdigit() or "-" not in self.orig else self.orig

    @property
    def cap(self):
        return self.orig[:1].isupper()


# =========================================================================== entry point
def plan(question, now, gazetteer, text_encoder):
    """Read a question into filters and meanings. `now` must carry a time zone: 'today' starts at its midnight."""
    q = str(question or "").strip()
    T = [Tok(m) for m in TOKEN.finditer(q)]
    role = [None] * len(T)
    spans = []
    time = _read_time(T, role, now, spans)
    dist = _read_distance(T, role, spans)
    kinds = _read_phrases(T, role, KIND_PHRASES, "kind", spans)
    concept_hits = _read_phrases(T, role, CONCEPT_PHRASES, "concept", spans)
    imagery_words = bool(_read_phrases(T, role, IMAGERY_TABLE, "imagery", spans, consume=True))
    place, radius, others, unknown = _read_places(T, role, gazetteer, dist, spans)
    scores = {c: 1.0 for c in concept_hits}
    content = [i for i, t in enumerate(T) if role[i] in (None, "kind", "concept", "unknown") and t.f not in STOP]
    text = " ".join(T[i].orig.lower() for i in content)
    if getattr(text_encoder, "semantic", True):
        _by_meaning(T, role, content, text, text_encoder, kinds, scores, spans)
    concepts = sorted(({"label": c, "score": round(s, 3), "strong": CONCEPT_BY_LABEL[c]["strong"]} for c, s in scores.items()),
                      key=lambda c: (-c["score"], c["label"]))[:3]
    kinds = sorted(set().union(*kinds.values()) if kinds else set())
    imagery = imagery_words or any(c["strong"] for c in concepts) or bool(concepts and not kinds)
    spans.sort(key=lambda s: s["start"])
    return {"question": q, "text": text, "place": place, "radius_km": radius, "time": time, "kinds": kinds,
            "concepts": concepts, "imagery": imagery, "unknown": unknown, "others": others, "spans": spans}


def empty_plan(text):
    return {"question": text, "text": text, "place": None, "radius_km": None, "time": None, "kinds": [], "concepts": [],
            "imagery": False, "unknown": [], "others": [], "spans": []}


def km_between(lon1, lat1, lon2, lat2):
    p1, p2 = math.radians(lat1), math.radians(lat2)
    a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(lon2 - lon1) / 2) ** 2
    return 12742 * math.asin(math.sqrt(min(1, a)))


# =========================================================================== helpers
def _mark(T, role, spans, i, j, name, value=None):
    for x in range(i, j):
        role[x] = name
    s = {"start": T[i].start, "end": T[j - 1].end, "role": name}
    if value is not None:
        s["value"] = value
    spans.append(s)


def _free(role, i, j):
    return 0 <= i and j <= len(role) and all(role[x] is None for x in range(i, j))


def _num(t):
    if t.f.isdigit():
        return float(t.f)
    return NUMW.get(t.f)


# --------------------------------------------------------------------------- time
def _read_time(T, role, now, spans):
    day0 = now.replace(hour=0, minute=0, second=0, microsecond=0)
    iso = lambda d: d.isoformat()
    for i in range(len(T)):
        if role[i] is not None:
            continue
        got = _time_at(T, i, now, day0)
        if not got:
            continue
        j, start, end = got
        if start > now:  # a date later this year means last year's
            start, end = start.replace(year=start.year - 1), end and end.replace(year=end.year - 1)
        b = i
        while b > 0 and role[b - 1] is None and T[b - 1].f in FILL | LAST:
            b -= 1
        label = " ".join(t.orig for t in T[b:j])
        t = {"from": iso(start), "to": iso(end) if end else None, "label": label}
        _mark(T, role, spans, b, j, "time", label)
        return t
    return None


def _since(T, i):
    return i > 0 and T[i - 1].f in SINCE


def _time_at(T, i, now, day0):
    f, n = T[i].f, len(T)
    nxt = lambda k: T[i + k].f if i + k < n else ""
    # last 6 hours · últimas 6 horas · past day · last 24h
    if f in LAST:
        m = NUMUNIT.match(nxt(1))
        if m and m.group(2) in SPAN:
            return i + 2, now - timedelta(hours=float(m.group(1)) * SPAN[m.group(2)]), None
        v = _num(T[i + 1]) if i + 1 < n else None
        if v is not None and nxt(2) in UNIT:
            return i + 3, now - timedelta(hours=v * SPAN[UNIT[nxt(2)]]), None
        if nxt(1) in UNIT:
            plural = T[i + 1].f.endswith("s") and UNIT[nxt(1)] != "mo" or nxt(1) == "meses"
            return i + 2, now - timedelta(hours=(3 if plural else 1) * SPAN[UNIT[nxt(1)]]), None
        if nxt(1) == "night":
            return i + 2, day0 - timedelta(hours=6), None
        if nxt(1) in WEEKDAY:
            return _weekday(T, i + 1, day0, closed=True)
    # semana passada · mês passado
    if f in UNIT and nxt(1) in LAST:
        return i + 2, now - timedelta(hours=SPAN[UNIT[f]]), None
    # 3 days ago · há 3 dias · 48h
    if f in HACE:
        v = _num(T[i + 1]) if i + 1 < n else None
        if v is not None and nxt(2) in UNIT:
            return i + 3, now - timedelta(hours=v * SPAN[UNIT[nxt(2)]]), None
    v = _num(T[i])
    if v is not None and nxt(1) in UNIT and nxt(2) in AGO:
        return i + 3, now - timedelta(hours=v * SPAN[UNIT[nxt(1)]]), None
    m = NUMUNIT.match(f)
    if m and m.group(2) in SPAN:
        return i + 1, now - timedelta(hours=float(m.group(1)) * SPAN[m.group(2)]), None
    if f in TODAY:
        return i + 1, day0, None
    if f in YEST:
        return (i + 1, day0 - timedelta(days=1), None) if _since(T, i) else (i + 1, day0 - timedelta(days=1), day0)
    if f in BEFORE_YEST:
        return i + 1, day0 - timedelta(days=2), (None if _since(T, i) else day0 - timedelta(days=1))
    if f == "overnight" or (f == "anoche"):
        return i + 1, day0 - timedelta(hours=6), None
    if f in THIS:
        u = nxt(1)
        if UNIT.get(u) == "w":
            return i + 2, day0 - timedelta(days=now.weekday()), None
        if UNIT.get(u) == "mo":
            return i + 2, day0.replace(day=1), None
        if UNIT.get(u) == "y":
            return i + 2, day0.replace(month=1, day=1), None
        if u in ("morning", "manha", "manana"):
            return i + 2, day0, None
    if f in WEEKDAY and (f in BARE_WEEKDAY or _since(T, i) or (i > 0 and T[i - 1].f in ON)):
        return _weekday(T, i, day0, closed=not _since(T, i))
    if re.match(r"^\d{4}-\d{2}-\d{2}$", T[i].orig):
        try:
            d = datetime.strptime(T[i].orig, "%Y-%m-%d").replace(tzinfo=now.tzinfo)
        except ValueError:
            return None
        return i + 1, d, (None if _since(T, i) else d + timedelta(days=1))
    return _date_at(T, i, now)


def _weekday(T, i, day0, closed):
    d = day0 - timedelta(days=(day0.weekday() - WEEKDAY[T[i].f]) % 7)
    j = i + 1 + (i + 1 < len(T) and T[i + 1].f == "feira")
    return j, d, (d + timedelta(days=1) if closed else None)


def _date_at(T, i, now):
    """12 de dezembro · 12 December 2026 · December 12th · Dec 12"""
    n, f = len(T), T[i].f
    day = mon = None
    j = i
    m = DAYNUM.match(f)
    if m:
        k = i + 1 + (i + 1 < n and T[i + 1].f in ("de", "of", "the"))
        if k < n and T[k].f in MONTH:
            day, mon, j = int(m.group(1)), MONTH[T[k].f], k + 1
    elif f in MONTH and i + 1 < n:
        m = DAYNUM.match(T[i + 1].f)
        if m:
            day, mon, j = int(m.group(1)), MONTH[f], i + 2
    if not day:
        return None
    year = now.year
    k = j + (j < n and T[j].f in ("de", "of"))
    if k < n and re.match(r"^(19|20)\d\d$", T[k].f):
        year, j = int(T[k].f), k + 1
    try:
        d = datetime(year, mon, day, tzinfo=now.tzinfo)
    except ValueError:
        return None
    return j, d, (None if _since(T, i) else d + timedelta(days=1))


# --------------------------------------------------------------------------- distance
def _read_distance(T, role, spans):
    """'within 120 km of' · 'a 30 km de' · '50 miles from' → (km, index where the place should start)."""
    for i, t in enumerate(T):
        if role[i] is not None:
            continue
        m = NUMUNIT.match(t.f)
        if m and m.group(2) in ("km", "mi"):
            km, j = float(m.group(1)) * DUNIT[m.group(2)], i + 1
        elif t.f.replace(".", "", 1).isdigit() and i + 1 < len(T) and T[i + 1].f in DUNIT:
            km, j = float(t.f) * DUNIT[T[i + 1].f], i + 2
        else:
            continue
        b = i
        while b > 0 and role[b - 1] is None and T[b - 1].f in DPRE and i - b < 4:
            b -= 1
        while j < len(T) and role[j] is None and T[j].f in CONN | _set("from around em torno ao redor") and j - i < 5:
            j += 1
        _mark(T, role, spans, b, j, "distance", round(km, 1))
        return {"km": round(km, 1), "at": j}
    return None


# --------------------------------------------------------------------------- places
def _context(T, role, s, dist):
    """What leads into a place that starts at token s: ('distance'|'near'|'in'|None, first index of the lead-in)."""
    if dist and dist["at"] == s:
        return "distance", s
    k = s
    while k > 0 and role[k - 1] is None and T[k - 1].f in CONN and s - k < 2:
        k -= 1
    if k > 0 and role[k - 1] is None and T[k - 1].f in NEAR and (T[k - 1].f not in NEED_TO or (k < s and T[k].f == "to")):
        b = k - 1
        while b > 0 and role[b - 1] is None and T[b - 1].f in NEAR_PRE and k - b < 3:
            b -= 1
        return "near", b
    k = s
    if k > 0 and role[k - 1] is None and T[k - 1].f in ARTICLE:
        k -= 1
    if k > 0 and role[k - 1] is None and T[k - 1].f in WEAK:
        return "in", k - 1
    return None, s


def _entry_out(e, said, typed=None):
    out = {"type": e["type"], "name": e["name"], "aliases": list(e.get("aliases", [])), "said": said}
    for k in ("code", "country", "lon", "lat"):
        if e.get(k) is not None:
            out[k] = e[k]
    if e.get("bbox"):
        out["bbox"] = list(e["bbox"])
    if typed:
        out["typed"] = typed
    return out


def _region(T, role, i, e):
    """'northern Italy' · 'N Italy' · 'norte de Itália' → (start index, region entry or None)."""
    j = i - 1
    if j >= 0 and role[j] is None and T[j].f in ("of", "de", "do", "da", "del"):
        j -= 1
    if j < 0 or role[j] is not None or T[j].f not in DIRS:
        return i, None
    t = T[j]
    if len(t.f) == 1 and not t.orig.isupper():
        return i, None
    if t.f in ("este", "est") and j == i - 1:  # 'este' is also 'this'
        return i, None
    if not e.get("bbox"):
        return j, None  # 'centro de Lisboa' is still Lisbon
    d = DIRS[t.f]
    return j, {"type": "region", "name": f"{DIR_NAME[d]} {e['name']}", "code": e.get("code"), "country": e.get("country"),
               "aliases": [], "bbox": tuple(round(v, 3) for v in part(e.get("mainland") or e["bbox"], d))}


def _read_places(T, role, G, dist, spans):
    found = []
    i = 0
    while i < len(T):
        hit = None
        for n in (4, 3, 2, 1):
            j = i + n
            if not _free(role, i, j):
                continue
            k = " ".join(t.f for t in T[i:j])
            e = G.lookup(k)
            if not e:
                continue
            if n == 1 and (k in COMMON or k in STOP or len(k) < 3 or k.isdigit()):
                ctx, _ = _context(T, role, i, dist)
                topic_next = j < len(T) and role[j] in ("kind", "concept")  # "Porto fires"
                if not ((T[i].cap and (i > 0 or topic_next)) or ctx in ("distance", "near")):
                    continue
            hit = (i, j, e)
            break
        if not hit:
            i += 1
            continue
        s, j, e = hit
        s, region = _region(T, role, s, e)
        said = " ".join(t.orig for t in T[s:j])
        ctx, b = _context(T, role, s, dist)
        if b < s:
            _mark(T, role, spans, b, s, ctx)
        entry = region or e
        _mark(T, role, spans, s, j, "place", entry["name"])
        found.append((ctx, _entry_out(entry, said)))
        i = j
    unknown = []
    for i, t in enumerate(T):  # lead-ins with no known place after them
        if role[i] is not None or not (t.f in NEAR or t.f in WEAK or (dist and dist["at"] == i)):
            continue
        ctx, s = ("distance", i) if dist and dist["at"] == i else (None, None)
        if not ctx:
            k = i + 1
            while k < len(T) and role[k] is None and T[k].f in CONN and k - i < 3:
                k += 1
            ctx, s = ("near" if t.f in NEAR else "in"), k
        run = []
        while s + len(run) < len(T) and role[s + len(run)] is None and len(run) < 3:
            u = T[s + len(run)]
            if u.f in STOP or u.f in MONTH or u.f in WEEKDAY or (u.f,) in KIND_PHRASES or (u.f,) in CONCEPT_PHRASES or u.f.isdigit():
                break
            if not u.cap and (run or ctx == "in"):
                break
            run.append(u)
        if not run:
            continue
        said = " ".join(u.orig for u in run)
        guess = G.near_miss(key(said))
        a, z = s, s + len(run)
        if guess and not any(f[0] for f in found):
            if ctx != "distance":
                _mark(T, role, spans, i, a, ctx)
            _mark(T, role, spans, a, z, "place", guess["name"])
            found.append((ctx, _entry_out(guess, said, typed=said)))
        else:
            unknown.append(said)
            if ctx != "distance" and _free(role, i, a):
                _mark(T, role, spans, i, a, ctx)
            _mark(T, role, spans, a, z, "unknown", said)
    if dist and not any(c == "distance" for c, _ in found):
        dist = None
    rank = {"distance": 0, "near": 1, "in": 2, None: 3}
    found.sort(key=lambda f: rank[f[0]])
    if not found:
        return None, None, [], unknown
    ctx, place = found[0]
    radius = None
    if place["type"] == "city":
        radius = dist["km"] if ctx == "distance" else 50.0 if ctx == "near" else 25.0
    elif ctx == "distance":
        radius = None  # a distance from a whole country reads as the country
    return place, radius, [p for _, p in found[1:]], unknown


# --------------------------------------------------------------------------- kinds, concepts, imagery
def _read_phrases(T, role, table, name, spans, consume=False):
    """Longest known phrases among tokens no filter claimed. Returns {phrase: target}."""
    hits, i = {}, 0
    longest = max((len(p) for p in table), default=1)
    while i < len(T):
        for n in range(min(longest, len(T) - i), 0, -1):
            if any(role[x] not in (None, "kind", "concept") for x in range(i, i + n)):
                continue
            p = tuple(t.f for t in T[i:i + n])
            if p in table:
                hits[p] = table[p]
                spans.append({"start": T[i].start, "end": T[i + n - 1].end, "role": name,
                              "value": sorted(table[p]) if isinstance(table[p], set) else table[p]})
                if consume:
                    for x in range(i, i + n):
                        role[x] = name
                elif all(role[x] is None for x in range(i, i + n)):
                    for x in range(i, i + n):
                        role[x] = name
                i += n - 1
                break
        i += 1
    if name == "concept":
        return set(hits.values())
    return hits


_VOCAB = {}


def _vocab(enc):
    """The listed words and concepts, embedded once per encoder."""
    k = id(enc)
    if k not in _VOCAB:
        items = [(" ".join(p), "kind", kinds) for p, kinds in KIND_PHRASES.items()]
        items += [(" ".join(p), "concept", label) for p, label in CONCEPT_PHRASES.items()]
        items += [(c["label"], "concept", c["label"]) for c in CONCEPTS]
        concept_at = np.array([x for x, it in enumerate(items) if it[1] == "concept"])
        _VOCAB[k] = (items, np.asarray(enc.embed([t for t, _, _ in items], "query"), np.float32), concept_at)
    return _VOCAB[k]


def _by_meaning(T, role, content, text, enc, kinds, scores, spans):
    """Words no list knows ('Waldbrand', 'shaking', 'cinzas') → the nearest listed word or concept by e5 meaning."""
    th = getattr(enc, "thresholds", {})
    kind_th, concept_th = th.get("kind", KIND_SIM), th.get("concept", CONCEPT_SIM)
    free = [i for i in content if role[i] is None and len(T[i].f) >= 3 and not T[i].f.isdigit()]
    runs, cur = [], []
    for i in free:
        if cur and i != cur[-1] + 1:
            runs.append(cur)
            cur = []
        cur.append(i)
    if cur:
        runs.append(cur)
    cands = [(r[a], r[b - 1] + 1) for r in runs for a in range(len(r)) for b in range(a + 1, min(len(r), a + 3) + 1)]
    items, V, concept_at = _vocab(enc)
    queries = [" ".join(T[x].orig for x in range(a, b)) for a, b in cands]
    if text:
        queries.append(text)
    if not queries:
        return
    S = np.asarray(enc.embed(queries, "query"), np.float32) @ V.T
    for qi, row in enumerate(S):
        best = int(np.argmax(row))
        sim, (_, what, target) = float(row[best]), items[best]
        whole = qi == len(cands)
        floor = kind_th
        if what == "kind" and target == {"quake"}:
            floor = th.get("quake", floor)
        elif what == "kind" and target == {"civil","heat"}:
            floor = th.get("wildfire", floor)
        if what == "kind" and not whole and sim >= floor:
            a, b = cands[qi]
            kinds[("~",) + tuple(T[x].f for x in range(a, b))] = target
            spans.append({"start": T[a].start, "end": T[b - 1].end, "role": "kind", "value": sorted(target), "score": round(sim, 3)})
        # concepts: best concept for each span and for the whole question
        c = int(concept_at[int(np.argmax(row[concept_at]))])
        s, label = float(row[c]), items[c][2]
        if s >= concept_th and s > scores.get(label, 0):
            scores[label] = s
            if not whole:
                a, b = cands[qi]
                spans.append({"start": T[a].start, "end": T[b - 1].end, "role": "concept", "value": label, "score": round(s, 3)})
