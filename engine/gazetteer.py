"""Places Vigia knows: its 1 582 cities (data.json), countries with ISO codes and local names,
seas and regions, plus English, Portuguese and local exonyms for the larger cities."""
import json, re
from pathlib import Path
from engine.encoders import fold

ROOT = Path(__file__).resolve().parent.parent

COUNTRIES = {  # name in data.json: (ISO code, other names)
    "Portugal": ("PT", []), "Spain": ("ES", ["Espanha", "España", "Spanien"]), "France": ("FR", ["França", "Francia", "Frankreich"]),
    "Italy": ("IT", ["Itália", "Italia", "Italien"]), "Germany": ("DE", ["Alemanha", "Alemania", "Deutschland", "Allemagne"]),
    "United Kingdom": ("GB", ["UK", "Reino Unido", "Britain", "Great Britain", "Grã-Bretanha", "Gran Bretaña"]),
    "Ireland": ("IE", ["Irlanda"]), "Netherlands": ("NL", ["Países Baixos", "Holanda", "Holland", "Nederland", "Paises Bajos"]),
    "Belgium": ("BE", ["Bélgica", "Belgique", "België"]), "Luxembourg": ("LU", ["Luxemburgo"]),
    "Switzerland": ("CH", ["Suíça", "Suiza", "Schweiz", "Suisse"]), "Austria": ("AT", ["Áustria", "Österreich"]),
    "Denmark": ("DK", ["Dinamarca", "Danmark"]), "Norway": ("NO", ["Noruega", "Norge"]), "Sweden": ("SE", ["Suécia", "Suecia", "Sverige"]),
    "Finland": ("FI", ["Finlândia", "Finlandia", "Suomi"]), "Iceland": ("IS", ["Islândia", "Islandia", "Ísland"]),
    "Poland": ("PL", ["Polónia", "Polônia", "Polonia", "Polska"]), "Czechia": ("CZ", ["Chéquia", "República Checa", "Czech Republic", "Česko"]),
    "Slovakia": ("SK", ["Eslováquia", "Eslovaquia", "Slovensko"]), "Hungary": ("HU", ["Hungria", "Magyarország"]),
    "Romania": ("RO", ["Roménia", "Rumania", "România"]), "Bulgaria": ("BG", ["Bulgária"]), "Greece": ("GR", ["Grécia", "Grecia", "Hellas", "Ελλάδα", "Griechenland"]),
    "Turkey": ("TR", ["Turquia", "Türkiye"]), "Cyprus": ("CY", ["Chipre"]), "Croatia": ("HR", ["Croácia", "Croacia", "Hrvatska"]),
    "Slovenia": ("SI", ["Eslovénia", "Eslovenia", "Slovenija"]), "Serbia": ("RS", ["Sérvia", "Srbija"]), "Albania": ("AL", ["Albânia", "Shqipëria"]),
    "Bosnia and Herzegovina": ("BA", ["Bosnia", "Bósnia"]), "Montenegro": ("ME", []), "North Macedonia": ("MK", ["Macedónia do Norte", "Macedonia"]),
    "Kosovo": ("XK", []), "Moldova": ("MD", ["Moldávia"]), "Ukraine": ("UA", ["Ucrânia", "Ucrania", "Україна"]),
    "Belarus": ("BY", ["Bielorrússia", "Bielorrusia"]), "Lithuania": ("LT", ["Lituânia", "Lituania", "Lietuva"]),
    "Latvia": ("LV", ["Letónia", "Letonia", "Latvija"]), "Estonia": ("EE", ["Estónia", "Eesti"]), "Russia": ("RU", ["Rússia", "Rusia"]),
    "Georgia": ("GE", ["Geórgia"]), "Armenia": ("AM", ["Arménia"]), "Azerbaijan": ("AZ", ["Azerbaijão"]),
    "Morocco": ("MA", ["Marrocos", "Marruecos", "Maroc"]), "Algeria": ("DZ", ["Argélia", "Argelia", "Algérie"]),
    "Tunisia": ("TN", ["Tunísia", "Túnez", "Tunisie"]), "Libya": ("LY", ["Líbia", "Libia"]), "Egypt": ("EG", ["Egito", "Egipto"]),
    "Israel": ("IL", []), "Lebanon": ("LB", ["Líbano"]), "Syria": ("SY", ["Síria", "Siria"]), "Jordan": ("JO", ["Jordânia", "Jordania"]),
    "Malta": ("MT", []), "Andorra": ("AD", []), "Monaco": ("MC", ["Mónaco"]), "San Marino": ("SM", []), "Liechtenstein": ("LI", []),
}
CITY_ALIASES = {
    "Lisbon": ["Lisboa"], "Porto": ["Oporto"], "Seville": ["Sevilha", "Sevilla"], "Athens": ["Atenas", "Athina", "Athína", "Athen"],
    "Rome": ["Roma", "Rom"], "Milan": ["Milão", "Milano", "Mailand"], "Naples": ["Nápoles", "Napoli", "Neapel"], "Florence": ["Florença", "Firenze", "Florenz"],
    "Venice": ["Veneza", "Venezia", "Venedig"], "Turin": ["Turim", "Torino"], "Genoa": ["Génova", "Genova"], "Munich": ["Munique", "München"],
    "Cologne": ["Colónia", "Köln"], "Vienna": ["Viena", "Wien"], "Prague": ["Praga", "Praha", "Prag"], "Warsaw": ["Varsóvia", "Varsovia", "Warszawa"],
    "Brussels": ["Bruxelas", "Bruxelles", "Brussel", "Bruselas"], "The Hague": ["Haia", "Den Haag"], "Copenhagen": ["Copenhaga", "København", "Copenhague"],
    "Stockholm": ["Estocolmo"], "Moscow": ["Moscovo", "Moscou", "Moskva", "Moscú"], "Kyiv": ["Kiev", "Kiiv", "Quieve"], "Bucharest": ["Bucareste", "București", "Bucarest"],
    "Belgrade": ["Belgrado", "Beograd"], "Istanbul": ["Istambul", "Estambul", "İstanbul"], "Geneva": ["Genebra", "Genève", "Ginebra"],
    "London": ["Londres"], "Edinburgh": ["Edimburgo"], "Dublin": ["Dublim"], "Paris": [], "Marseille": ["Marselha", "Marsella"],
    "Lyon": ["Lião", "Lyons"], "Barcelona": [], "Madrid": [], "Valencia": ["Valência"], "Saragossa": ["Zaragoza"], "Zaragoza": ["Saragoça"],
    "Thessaloniki": ["Salónica", "Tessalónica", "Salonica"], "Izmir": ["İzmir", "Esmirna"], "İzmir": ["Izmir", "Esmirna"], "Nicosia": ["Nicósia"],
    "Helsinki": ["Helsínquia"], "Oslo": [], "Reykjavík": ["Reiquiavique", "Reykjavik"], "Budapest": ["Budapeste"], "Sofia": ["Sófia"],
    "Zagreb": ["Zagrebe"], "Ljubljana": ["Liubliana"], "Kraków": ["Cracóvia", "Krakow", "Cracovia"], "Gdańsk": ["Gdansk", "Danzig"],
    "Saint Petersburg": ["São Petersburgo", "St. Petersburg", "St Petersburg"], "St. Petersburg": ["São Petersburgo", "Saint Petersburg"],
}
SEAS = {  # name: (west, south, east, north), other names
    "Aegean Sea": ((22.5, 35.0, 28.3, 41.0), ["Aegean", "Mar Egeu", "Egeu", "Mar Egeo"]),
    "Adriatic Sea": ((12.0, 39.8, 20.0, 45.8), ["Adriatic", "Mar Adriático", "Adriático"]),
    "Ionian Sea": ((15.5, 36.0, 22.0, 40.5), ["Mar Jónico", "Ionian"]),
    "Tyrrhenian Sea": ((9.0, 37.8, 16.2, 43.5), ["Mar Tirreno", "Tirreno"]),
    "Black Sea": ((27.3, 40.8, 41.8, 46.8), ["Mar Negro"]), "Baltic Sea": ((9.5, 53.5, 30.5, 66.0), ["Baltic", "Mar Báltico", "Báltico"]),
    "North Sea": ((-4.5, 51.0, 9.5, 61.0), ["Mar do Norte", "Mar del Norte"]),
    "Mediterranean": ((-6.0, 30.0, 36.5, 46.0), ["Mediterranean Sea", "Mediterrâneo", "Mar Mediterrâneo", "Mediterráneo"]),
    "Bay of Biscay": ((-10.0, 43.2, -1.0, 48.5), ["Biscay", "Golfo da Biscaia", "Golfo de Vizcaya"]),
    "Iberia": ((-9.8, 35.9, 3.4, 43.9), ["Iberian Peninsula", "Península Ibérica"]),
    "Balkans": ((13.3, 39.5, 29.7, 46.9), ["Bálcãs", "Balcanes"]), "Scandinavia": ((4.5, 54.5, 31.5, 71.2), ["Escandinávia", "Escandinavia"]),
    "Alps": ((5.5, 43.8, 16.5, 48.3), ["Alpes", "Alpen"]), "Sicily": ((12.3, 36.6, 15.7, 38.4), ["Sicília", "Sicilia"]),
    "Sardinia": ((8.1, 38.8, 9.9, 41.3), ["Sardenha", "Cerdeña", "Sardegna"]), "Corsica": ((8.5, 41.3, 9.6, 43.1), ["Córsega", "Córcega"]),
    "Crete": ((23.5, 34.8, 26.4, 35.7), ["Creta"]), "Canary Islands": ((-18.2, 27.6, -13.3, 29.5), ["Canárias", "Canarias"]),
    "Azores": ((-31.4, 36.9, -24.9, 39.8), ["Açores"]), "Madeira": ((-17.4, 32.5, -16.2, 33.2), []),
    "Balearic Islands": ((1.1, 38.6, 4.4, 40.1), ["Baleares", "Ilhas Baleares"]),
    "England": ((-5.8, 49.9, 1.8, 55.8), ["Inglaterra"]), "Scotland": ((-7.7, 54.6, -0.7, 60.9), ["Escócia", "Escocia"]),
    "Wales": ((-5.4, 51.3, -2.6, 53.5), ["País de Gales", "Gales"]), "Northern Ireland": ((-8.2, 54.0, -5.4, 55.4), ["Irlanda do Norte", "Irlanda del Norte"]),
    "Algarve": ((-9.0, 36.9, -7.4, 37.5), []), "Alentejo": ((-9.0, 37.3, -6.9, 39.7), []),
    "Galicia": ((-9.3, 41.8, -6.7, 43.8), ["Galiza"]), "Andalusia": ((-7.6, 36.0, -1.6, 38.8), ["Andaluzia", "Andalucía"]),
    "Catalonia": ((0.15, 40.5, 3.35, 42.9), ["Catalunha", "Cataluña", "Catalunya"]),
    "Tuscany": ((9.7, 42.2, 12.4, 44.5), ["Toscana"]), "Lombardy": ((8.5, 44.7, 11.4, 46.6), ["Lombardia"]),
    "Calabria": ((15.6, 37.9, 17.2, 40.15), ["Calábria"]), "Apulia": ((14.9, 39.8, 18.6, 42.0), ["Puglia"]),
    "Bavaria": ((8.97, 47.27, 13.84, 50.56), ["Baviera", "Bayern"]), "Provence": ((4.2, 43.0, 7.7, 45.1), ["Provença"]),
    "Brittany": ((-5.1, 47.3, -1.0, 48.9), ["Bretanha", "Bretagne"]), "Normandy": ((-1.95, 48.2, 1.8, 50.1), ["Normandia", "Normandie"]),
    "Attica": ((23.1, 37.6, 24.2, 38.4), ["Ática", "Attiki"]), "Peloponnese": ((21.1, 36.4, 23.5, 38.4), ["Peloponeso"]),
    "Evia": ((22.8, 37.9, 24.6, 39.05), ["Euboea", "Eubeia"]), "Rhodes": ((27.68, 35.87, 28.25, 36.47), ["Rodes", "Rodos"]),
    "Thessaly": ((21.0, 38.9, 23.4, 40.1), ["Tessália", "Tesalia"]), "Lapland": ((18.0, 66.0, 30.0, 70.1), ["Lapónia", "Laponia"]),
    "Transylvania": ((21.0, 45.2, 26.0, 48.0), ["Transilvânia", "Transilvania"]), "Dalmatia": ((14.9, 42.4, 18.6, 44.8), ["Dalmácia", "Dalmacia"]),
}
# the mainland, for "southern Spain" and the like; the full boxes keep the islands for "warnings in Portugal"
MAINLAND = {"Spain": (-9.4, 35.9, 3.4, 43.9), "Portugal": (-9.6, 36.9, -6.1, 42.2)}
# place names that are also everyday words (checked with wordfreq in six languages): they count
# only when written with a capital inside the sentence, or right after "near" / "N km from"
COMMON = set("""como fez van nice porto buy essen guarda alta reading gay zug potenza tanta mary seres castello split hof
tours fier oral gera bath douglas batman lida horta montana taza pec deva mons moss hail cork stoke engels molde bam leon
alexandria palma granada vitoria chester shannon dover perth sofia sale march lens gap bar born hall wells deal rugby mold
ely hull bury orange marine""".split())
DIRS = {  # folded direction word: bbox part
    "north": "n", "northern": "n", "n": "n", "norte": "n", "nord": "n", "norden": "n", "setentrional": "n",
    "south": "s", "southern": "s", "s": "s", "sul": "s", "sur": "s", "sud": "s", "meridional": "s",
    "east": "e", "eastern": "e", "e": "e", "leste": "e", "este": "e", "oriental": "e", "est": "e",
    "west": "w", "western": "w", "w": "w", "oeste": "w", "ocidental": "w", "ouest": "w",
    "central": "c", "centre": "c", "center": "c", "centro": "c",
}
DIR_NAME = {"n": "Northern", "s": "Southern", "e": "Eastern", "w": "Western", "c": "Central"}


def part(bbox, d):
    w, s, e, n = bbox
    mx, my = (w + e) / 2, (s + n) / 2
    return {"n": (w, my, e, n), "s": (w, s, e, my), "e": (mx, s, e, n), "w": (w, s, mx, n),
            "c": (w + (e - w) / 4, s + (n - s) / 4, e - (e - w) / 4, n - (n - s) / 4)}[d]


def key(text):
    """The form names and question spans are compared in: folded words joined by single spaces."""
    return " ".join(re.findall(r"[^\W_]+", fold(text)))


class Gazetteer:
    def __init__(self, places):
        self.places, self.index, self.countries = places, {}, {}
        ext = {}
        for p in places:
            b = ext.setdefault(p["country"], [180, 90, -180, -90])
            b[0], b[1], b[2], b[3] = min(b[0], p["lon"]), min(b[1], p["lat"]), max(b[2], p["lon"]), max(b[3], p["lat"])
        for name, (code, others) in COUNTRIES.items():
            if name not in ext:
                continue
            w, s, e, n = ext[name]
            c = {"type": "country", "name": name, "code": code, "country": name, "aliases": others,
                 "bbox": (round(w - 0.6, 3), round(s - 0.6, 3), round(e + 0.6, 3), round(n + 0.6, 3)), "pop": 10 ** 9}
            if name in MAINLAND:
                c["mainland"] = MAINLAND[name]
            self.countries[name] = c
            for n_ in [name] + others:
                self._add(n_, c)
        for name, (bbox, others) in SEAS.items():
            r = {"type": "region", "name": name, "bbox": bbox, "aliases": others, "pop": 10 ** 8}
            for n_ in [name] + others:
                self._add(n_, r)
        for p in places:
            al = CITY_ALIASES.get(p["name"], [])
            c = {"type": "city", "name": p["name"], "country": p["country"], "lon": p["lon"], "lat": p["lat"], "pop": p["pop"],
                 "code": COUNTRIES.get(p["country"], ("",))[0], "aliases": al}
            for n_ in [p["name"]] + al:
                self._add(n_, c)

    def _add(self, name, entry):
        k = key(name)
        if k and entry not in self.index.setdefault(k, []):
            self.index[k].append(entry)

    def country(self, name):
        return self.countries[name]

    def lookup(self, k):
        """The best-known place for a key (see key()); None when nothing has that name."""
        hits = self.index.get(k)
        return max(hits, key=lambda e: e["pop"]) if hits else None

    def near_miss(self, k):
        """A big place one edit away from an unknown name of 6+ letters (a typo), else None."""
        if len(k) < 6:
            return None
        best = None
        for name, hits in self.index.items():
            if abs(len(name) - len(k)) <= 1 and _one_edit(name, k):
                e = max(hits, key=lambda e: e["pop"])
                if e["pop"] >= 100000 and (best is None or e["pop"] > best["pop"]):
                    best = e
        return best

    @classmethod
    def from_data(cls, path=ROOT / "data.json"):
        d = json.loads(Path(path).read_text(encoding="utf-8"))
        return cls([{"name": p[3], "country": p[4], "pop": p[2], "lon": p[5], "lat": p[6]} for p in d["places"]])


def _one_edit(a, b):
    """True when a and b differ by exactly one insertion, deletion, substitution or swap."""
    if a == b:
        return False
    if len(a) == len(b):
        d = [i for i in range(len(a)) if a[i] != b[i]]
        return len(d) == 1 or (len(d) == 2 and d[1] == d[0] + 1 and a[d[0]] == b[d[1]] and a[d[1]] == b[d[0]])
    if len(a) > len(b):
        a, b = b, a
    i = 0
    while i < len(a) and a[i] == b[i]:
        i += 1
    return a[i:] == b[i + 1:]
