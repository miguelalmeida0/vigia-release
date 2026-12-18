/* Cyber intelligence · public evidence and private local decisions */
window.VigiaCyber = (() => {
  "use strict";
  const providers = {
    CISA: [
      "CISA KEV",
      "Catalog of vulnerabilities with evidence of exploitation. Dates indicate addition to the catalog.",
    ],
    Baseline: [
      "CISA archive",
      "Last published snapshot at or before the 30-day cutoff. Changes are bounded by the two releases.",
    ],
    FIRST: [
      "FIRST EPSS",
      "Probability of observed exploitation in the next 30 days. Scores by Empirical Security.",
    ],
    Microsoft: [
      "Microsoft MSRC",
      "Latest monthly product and remediation document. Coverage varies by product and release.",
    ],
    WA: [
      "Washington Attorney General",
      "Cyberattack notifications affecting Washington residents. Submission dates and regional counts.",
    ],
    HIBP: [
      "Have I Been Pwned",
      "Verified domain breaches. Sensitive, retired, spam, fabricated, malware and stealer records excluded.",
    ],
    SEC: [
      "SEC EDGAR",
      "Recent Form 8-K Item 1.05 filings and amendments for monitored issuers only.",
    ],
    "CERT-EU": [
      "CERT-EU",
      "Latest security advisories. Applicability requires product verification.",
    ],
    "EU brief": [
      "CERT-EU briefs",
      "European sections of public monthly assessments. Topics may overlap.",
    ],
    "Earlier EPSS": [
      "FIRST archive",
      "Daily EPSS snapshot from approximately a week ago.",
    ],
    ISC: [
      "SANS Internet Storm Center",
      "Aggregate packet and IP address counts reported to the network. The current day is partial.",
    ],
    Radar: [
      "Cloudflare Radar",
      "Global layer 7 activity on Cloudflare’s network. Coverage excludes other providers.",
    ],
  };
  const views = [
    "Overview",
    "Incidents",
    "Exploitation",
    "Ransomware",
    "Portugal & Europe",
    "Changes",
    "Activity",
    "Watchlist",
    "Review queue",
    "Reports",
    "Advisories",
    "Cases",
    "Sources",
  ];
  const clocks = {
    CISA: "Added to KEV",
    HIBP: "Added to HIBP",
    WA: "Submitted",
    SEC: "Last filing",
    "CERT-EU": "Published",
    "EU brief": "Brief published",
  };
  const isIncident = (r) => ["WA", "SEC", "HIBP"].includes(r.source);
  const isPT = (r) => r.portugal || r.domain?.toLowerCase().endsWith(".pt");
  const isEU = (r) =>
    isPT(r) ||
    ["EU brief", "CERT-EU"].includes(r.source) ||
    /\.(eu|es|fr|de|it|be|pl|nl|at|bg|hr|cy|cz|dk|ee|fi|gr|hu|ie|lv|lt|lu|mt|ro|sk|si|se|uk|ch|is|no|ua|md|rs|li|ba|al|ad|by|va|mc|mk|me|sm|gg|je|im|fo|tr|ge|am|az|ru)$/i.test(
      r.domain || "",
    );
  const isRansom = (r) => r.ransomware === "Known" || r.label === "Ransomware";
  const difference = (r) =>
    r.addition ||
    r.baseline?.length ||
    r.history.length ||
    Math.abs(
      r.score != null && r.previous != null ? r.score - r.previous : 0,
    ) >= 0.1;
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const since = (r, n, now = Date.now()) =>
    r.date >= iso(now - 86400000 * (n - 1)) && r.date <= iso(now);
  function status(f, now = Date.now()) {
    if (f.disabled) return "Not connected";
    if (!f.received) return f.error ? "Unavailable" : "Collecting";
    if (f.error) return "Last saved";
    return now - Date.parse(f.received) > f.interval * 90000 + 120000
      ? "Stale"
      : "Checked";
  }
  const textKey = (s) => s?.normalize("NFKC").trim().toLowerCase();
  function matches(r, watch) {
    return watch.filter((x) =>
      x.type === "Record"
        ? x.value === r.id
        : x.type === "Domain"
          ? textKey(r.domain) === textKey(x.value)
          : x.type === "Organization"
            ? isIncident(r) && textKey(r.title) === textKey(x.value)
            : x.type === "Vendor"
              ? textKey(r.vendor) === textKey(x.value)
              : [r.product, ...(r.ms?.products || [])].some(
                  (p) => textKey(p) === textKey(x.value),
                ),
    );
  }
  function select(rows, view, state) {
    const selected =
      {
        Incidents: isIncident,
        Exploitation: (r) => r.source === "CISA",
        Ransomware: isRansom,
        "Portugal & Europe": isEU,
        Changes: difference,
        Watchlist: (r) => r.matches.length,
        Advisories: (r) => ["CISA", "CERT-EU"].includes(r.source),
        Cases: (r) => state.cases[r.id],
        Overview: (r) => r.kind !== "Assessment" || isPT(r),
      }[view] || (() => true);
    return rows
      .filter(
        (r) =>
          selected(r) &&
          (!state.source || r.source === state.source) &&
          (!state.revised || r.baseline?.length) &&
          (!state.rising ||
            (r.score != null &&
              r.previous != null &&
              r.score - r.previous >= 0.1)) &&
          (!state.newUse ||
            r.baseline?.some(
              (c) => c.field === "Ransomware use" && c.after === "Known",
            )) &&
          (!state.sector || r.sector === state.sector) &&
          (!state.pt || isPT(r)) &&
          (!state.days || since(r, state.days)) &&
          (!state.date || r.date === state.date) &&
          (!state.q || r.search.includes(textKey(state.q))),
      )
      .sort((a, b) => {
        if (state.sort === "EPSS") return (b.score ?? -1) - (a.score ?? -1);
        if (state.sort === "Event date")
          return (b.occurred || "").localeCompare(a.occurred || "");
        if (
          state.sort === "Watched first" &&
          !!a.matches.length !== !!b.matches.length
        )
          return b.matches.length ? 1 : -1;
        if (view === "Changes" && state.sort === "Latest")
          return (
            (b.history.at(-1)?.at || "").localeCompare(
              a.history.at(-1)?.at || "",
            ) || Number(isRansom(b)) - Number(isRansom(a))
          );
        return b.date.localeCompare(a.date) || a.title.localeCompare(b.title);
      });
  }
  const escapeHTML = (value) =>
    String(value ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const e = escapeHTML;
  const key = "vigia.cyber.desk.1";
  const link = (url, label) =>
    /^https:\/\//.test(url)
      ? `<a href="${e(url)}" target="_blank" rel="noopener noreferrer">${e(label)} ↗︎</a>`
      : e(label);

  const paths = {
    Overview: "M3 3h7v10H3z M14 3h7v6h-7z M3 17h7v4H3z M14 13h7v8h-7z",
    Incidents: "M12 3 2 20h20z M12 9v4m0 3v.5",
    Exploitation: "M12 2 3 6v5q1 7 9 11 8-4 9-11V6Z M8 12l3 3 5-6",
    Ransomware: "M5 10h14v11H5z M8 10V7a4 4 0 0 1 8 0v3 M12 14v3",
    "Portugal & Europe":
      "M2 12a10 10 0 1 0 20 0a10 10 0 1 0-20 0M2 12h20M12 2q-9 10 0 20q9-10 0-20",
    Changes: "M3 7h17l-4-4M21 17H4l4 4",
    Activity: "M2 12h5L10 3l4 18 3-9h5",
    Watchlist: "M5 3h14v18l-7-5-7 5z",
    Cases: "M2 5h8l2 3h10v12H2z",
    Sources: "M3 7l9-4 9 4-9 4z M3 12l9 4 9-4M3 17l9 4 9-4",
    "Review queue": "M3 6l2 2 4-5M12 6h9M3 16l2 2 4-5M12 16h9",
    Reports: "M3 4h15v16H3z M18 8h3v11l-2 1 M7 9h7M7 13h7M7 16h4",
    Advisories: "M5 3h10l4 4v14H5Z M9 10h6M9 14h6M9 17h3",
    arrow: "M4 12h16m-6-6 6 6-6 6",
    more: "M9 5l7 7-7 7",
    refresh: "M20 10a8 8 0 1 0-1 7M20 4v6h-6",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5",
    close: "M5 5l14 14m0-14L5 19",
    search: "M3 10a7 7 0 1 0 14 0 7 7 0 1 0-14 0M15 15l6 6",
  };
  const icon = (k) =>
    `<svg width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[k]}"/></svg>`;
  const translations = {
    Overview: "Visão geral",
    Unclear: "Por esclarecer",
    Related: "Relacionados",
    Separate: "Distintos",
    Incidents: "Incidentes",
    Exploitation: "Exploração",
    Ransomware: "Ransomware",
    "Portugal & Europe": "Portugal e Europa",
    Changes: "Alterações",
    Activity: "Atividade",
    Watchlist: "Vigilância",
    Cases: "Investigações",
    Sources: "Fontes",
    "Review queue": "Para revisão",
    Reports: "Notícias",
    Advisories: "Avisos",
    "Added to KEV": "Inclusão no KEV",
    "Added to HIBP": "Inclusão no HIBP",
    Submitted: "Comunicação",
    "Last filing": "Última declaração",
    Published: "Publicação",
    "Brief published": "Publicação do boletim",
    Record: "Registo",
    Domain: "Domínio",
    Vendor: "Fornecedor",
    Product: "Produto",
    Organization: "Organização",
    Keyword: "Palavra-chave",
    "Needs review": "Por analisar",
    "In review": "Em análise",
    "Action taken": "Medidas tomadas",
    Closed: "Encerrada",
    Review: "Por analisar",
    "In progress": "Em curso",
    Resolved: "Resolvida",
    Latest: "Mais recentes",
    "Watched first": "Em vigilância primeiro",
    "Event date": "Data do incidente",
    "Not connected": "Sem ligação",
    Unavailable: "Indisponível",
    Collecting: "A recolher",
    "Last saved": "Última cópia",
    Stale: "Desatualizada",
    Checked: "Verificada",
    Known: "Confirmada",
    Unknown: "Desconhecido",
    Received: "Recebida",
    Name: "Nome",
    "Ransomware use": "Uso de ransomware",
    Guidance: "Orientação",
    "Federal deadline": "Prazo federal",
    "Reported impact": "Impacto comunicado",
    Classification: "Classificação",
    "Source date": "Data da fonte",
    "Data categories": "Categorias de dados",
    "Detection date": "Data de deteção",
    Sector: "Setor",
    partial: "parcial",
    Assessment: "Avaliação",
    Filing: "Declaração",
    Notification: "Notificação",
    Breach: "Fuga de dados",
    Advisory: "Aviso",
    "EU brief": "Boletim europeu",
    "Earlier EPSS": "EPSS anterior",
    Baseline: "Referência",
  };
  const descriptions = {
    CISA: "Vulnerabilidades com exploração comprovada. A data indica a inclusão no catálogo.",
    Baseline:
      "Última edição disponível até à data de referência de há 30 dias.",
    FIRST:
      "Probabilidade global de exploração observada nos próximos 30 dias. Cálculo da Empirical Security.",
    Microsoft:
      "Produtos e medidas do relatório mensal mais recente. A cobertura depende da versão.",
    WA: "Notificações ao procurador-geral de Washington. Os números referem-se aos residentes desse estado.",
    HIBP: "Fugas de dados verificadas. Exclui registos sensíveis, retirados ou falsos, spam e dados de programas maliciosos.",
    SEC: "Declarações 8-K, secção 1.05 e alterações das empresas acompanhadas.",
    "CERT-EU":
      "Avisos de segurança recentes. Confirme se o produto está abrangido.",
    "EU brief":
      "Secções europeias das avaliações mensais públicas. Pode haver sobreposição.",
    "Earlier EPSS": "Dados diários do EPSS de há cerca de uma semana.",
    ISC: "Pacotes e endereços IP comunicados à rede. O dia em curso está incompleto.",
    Radar:
      "Atividade global de camada 7 na rede Cloudflare. Exclui outras redes.",
  };
  const newUse = (r) =>
    !!r.baseline?.some(
      (c) => c.field === "Ransomware use" && c.after === "Known",
    );
  const delta = (r) =>
    r.score != null && r.previous != null ? r.score - r.previous : null;
  const unique = (a) => [...new Set(a.filter(Boolean))];
  const btn = (a, label, v = "", cls = "") =>
    `<button type="button" class="${cls}" data-cmd="${a}" data-value="${e(v)}">${label}</button>`;
  const blank = () => ({
    q: "",
    sort: "Latest",
    days: "",
    source: "",
    date: "",
    sector: "",
    only: "",
    pt: false,
  });
  const types = [
    "Record",
    "Vendor",
    "Product",
    "Domain",
    "Organization",
    "Keyword",
  ];
  const states = ["Needs review", "In review", "Action taken", "Closed"];
  const pageSize = 25;
  return function mountCyber(root, host) {
    let desk = { watch: [], cases: {} },
      snapshot,
      rows = [],
      byId,
      page = 0,
      etag,
      busy = false,
      dead = false,
      failed = false,
      storageError = false,
      fallback = false,
      pt = document.documentElement.lang.startsWith("pt"),
      view = "Overview",
      state = blank(),
      metric = "records",
      day = "",
      selected = "",
      timer,
      originButton,
      newsStamp = "",
      pendingPath = host.path(),
      pendingData;
    try {
      const old = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(old?.watch) && old.cases) desk = old;
      pt = localStorage.getItem("vigia.cyber.language")
        ? localStorage.getItem("vigia.cyber.language") === "pt"
        : pt;
    } catch {
      storageError = true;
    }
    const save = () => {
      try {
        localStorage.setItem(key, JSON.stringify(desk));
        storageError = false;
      } catch {
        storageError = true;
        host.toast(t("Saved in memory only", "Guardado apenas em memória"));
      }
    };
    const t = (a, b) => (pt ? b : a),
      l = (k) => (pt ? translations[k] || k : k);
    const num = (n) =>
        n == null ? "—" : n.toLocaleString(pt ? "pt-PT" : "en-US"),
      pct = (n) =>
        n == null
          ? "—"
          : n > 0 && n < 0.0001
            ? "<0.01%"
            : (100 * n).toFixed(2) + "%";
    const date = (d, short = false) =>
      d && Number.isFinite(Date.parse(d))
        ? new Date(d).toLocaleDateString(pt ? "pt-PT" : "en-GB", {
            day: "numeric",
            month: "short",
            year: short ? undefined : "numeric",
            timeZone: "UTC",
          })
        : "—";
    const stamp = (d) =>
      d
        ? date(d) +
          (String(d).length > 10
            ? " · " + new Date(d).toISOString().slice(11, 16) + " UTC"
            : "")
        : "—";
    const fact = (name, val) => `<dt>${e(name)}</dt><dd>${e(val ?? "—")}</dd>`;
    const opts = (a, v) =>
      a
        .map((x) => {
          const [val, name] = Array.isArray(x) ? x : [x, l(x)];
          return `<option value="${e(val)}" ${v === val ? "selected" : ""}>${e(name)}</option>`;
        })
        .join("");
    const choose = (k, name, a, v = state[k]) =>
      `<select aria-label="${e(name)}" name="${k}" data-cy="${k}">${opts(a, v)}</select>`;
    const goBtn = (k, txt, cls = "cyLink") => btn("go", txt || e(l(k)), k, cls);
    const section = (name, action = "") =>
      `<div class="ciHeading"><h2>${name}</h2>${action}</div>`;
    const board = root.parentElement,
      $ = (x) => root.querySelector(x),
      api = "/backend/api/cyber",
      abort = new AbortController();
    const dialog = document.createElement("dialog");
    dialog.id = "cyDossier";
    dialog.setAttribute("aria-labelledby", "cyTitle");
    dialog.className = "cy";
    const news = board.querySelector("#newsPane"),
      refreshBtn = board.querySelector("#refreshNow"),
      feedLine = board.querySelector("#feedLine");
    board.classList.add("cy-pending");
    root.innerHTML = `<div class="cySkeleton" role="status" aria-label="${t("Checking evidence", "A verificar dados")}"><i></i><div><i></i><i></i><i></i><i></i><i></i><i></i></div></div>`;
    function index() {
      rows = snapshot.rows.map((r) => {
        const search = textKey(
          [
            r.id,
            r.title,
            r.label,
            r.sector,
            r.domain,
            r.kind,
            r.vendor,
            r.product,
            r.source,
            ...(r.ms?.products || []),
          ].join(" "),
        );
        const m = matches(r, desk.watch);
        for (const term of host.terms)
          if (term && search.includes(textKey(term)))
            m.push({ type: "Keyword", value: term });
        return { ...r, search, matches: m };
      });
      byId = new Map(rows.map((r) => [r.id, r]));
      const f = snapshot.feeds.CISA;
      if (f?.received)
        host.catalogue(
          rows
            .filter((r) => r.source === "CISA")
            .map((r) => ({
              cveID: r.id,
              requiredAction: r.action,
              product: r.product,
              vendorProject: r.vendor,
              dateAdded: r.date,
              vulnerabilityName: r.label,
              knownRansomwareCampaignUse: r.ransomware,
              dueDate: r.due,
            })),
          f,
        );
    }
    const service = (r) =>
      unique(
        r.matches.map((x) =>
          x.service ? x.service + (x.region ? " · " + x.region : "") : "",
        ),
      ).join(" / ");
    const order = (r) =>
      (service(r) ? 256 : r.matches.length ? 128 : 0) +
      (newUse(r)
        ? 64
        : r.baseline?.length
          ? 32
          : r.history.length
            ? 28
            : r.addition
              ? 16
              : delta(r) >= 0.1
                ? 8
                : 0);
    const reason = (r) =>
      newUse(r)
        ? t("Ransomware link added", "Nova associação a ransomware")
        : r.baseline?.length
          ? l(r.baseline[0].field) + t(" revised", " · revisão")
          : r.history.length
            ? t("Source revised", "Fonte revista")
            : r.addition
              ? t("Added to KEV", "Inclusão no KEV")
              : Math.abs(delta(r)) >= 0.1
                ? "EPSS " +
                  (delta(r) > 0 ? "+" : "") +
                  (100 * delta(r)).toFixed(1) +
                  " pp"
                : r.matches.length
                  ? l("Watchlist")
                  : l(r.kind);
    const impact = (r) =>
      r.count != null
        ? num(r.count) +
          (r.source === "HIBP"
            ? t(" accounts", " contas")
            : t(" WA residents", " residentes de Washington"))
        : r.impact || "";
    const display = (r) =>
      r.vendor && r.vendor === r.product ? r.vendor : r.title;
    function summary(r) {
      return r.source === "CISA"
        ? r.id + " · " + r.label
        : [r.domain, r.label, impact(r)].filter(Boolean).join(" · ");
    }
    function record(r, compact = false) {
      const name = service(r) || display(r);
      const flag = r.matches.length
        ? l("Watchlist")
        : isPT(r)
          ? "Portugal"
          : r.sector || l(r.kind);
      return btn(
        "open",
        `<span class="cyDescription"><b>${e(name)}</b><small>${e((service(r) ? r.title + " · " : "") + summary(r))}</small></span>${compact ? "" : `<span class="cySignal ${newUse(r) ? "warn" : ""}">${e(view === "Review queue" ? l(host.tasks[r.id]?.state) : view === "Cases" ? l(desk.cases[r.id]?.status) : view === "Changes" || view === "Overview" ? reason(r) : flag)}<small>${e(view === "Changes" && delta(r) != null ? (delta(r) > 0 ? "+" : "") + (100 * delta(r)).toFixed(1) + " pp EPSS" : r.score != null ? "EPSS " + pct(r.score) : r.occurred ? l("Event date") + " · " + date(r.occurred) : "")}</small></span>`}<span class="cyDate">${e(l(r.source))}<small>${date(r.date, compact)}</small></span>${icon("more")}`,
        r.id,
        "cyRecord" + (compact ? " compact" : ""),
      );
    }
    function attribution() {
      return `<p class="cyCredit">${link("https://haveibeenpwned.com/", "Have I Been Pwned · CC BY 4.0")} &nbsp; / &nbsp; ${link("https://isc.sans.edu/", "SANS ISC · CC BY-NC-SA")} &nbsp; / &nbsp; ${link("https://www.first.org/epss/", "FIRST EPSS · Empirical Security")}</p>`;
    }
    function init() {
      board.classList.remove("cy-pending");
      board.classList.add("cy-ready");
      refreshBtn.disabled = false;
      root.innerHTML = `<aside class="cyRail"></aside><div class="cyDesk"><div class="cyBar"><div><h1></h1><div id="cyTime"></div></div><div class="cyActions"></div></div><div id="cyAlert"></div><div id="cyBody"></div><div id="cyNews"></div><footer class="cyFoot"></footer></div>`;
      root.append(dialog);
      $("#cyNews").append(feedLine, news);
      news.hidden = false;
      $(".cyFoot").innerHTML = attribution();
    }
    function health() {
      const all = Object.values(snapshot.feeds).filter((f) => !f.disabled),
        bad = all.filter((f) => status(f) !== "Checked");
      const pub = host
        .reports()
        .filter((x) =>
          ["Unavailable", "Last good", "Stale", "Partial"].includes(x.status),
        );
      host.status(
        failed
          ? t("Saved", "Guardado")
          : bad.length || pub.length
            ? t("Partial", "Parcial")
            : t("Current", "Atual"),
      );
      $("#cyTime").innerHTML = btn(
        "go",
        `${all.length - bad.length}/${all.length} ${t("feeds checked", "fontes verificadas")} · ${t("Snapshot", "Dados de")} ${stamp(snapshot.generated)}`,
        "Sources",
        "cyLink",
      );
      $("#cyAlert").innerHTML =
        (storageError
          ? "<p>" +
            t(
              "Local storage unavailable. Export before leaving.",
              "Armazenamento indisponível. Exporte antes de sair.",
            ) +
            "</p>"
          : "") +
        (failed
          ? btn(
              "retry",
              t(
                "Connection lost. Showing saved evidence. Retry",
                "Sem ligação. A mostrar dados guardados. Tentar de novo",
              ),
              "",
              "cyWarn",
            )
          : bad.length || pub.length
            ? goBtn(
                "Sources",
                e(
                  [
                    ...bad.map((f) => l(status(f))),
                    ...(pub.length
                      ? [t("Publisher gaps", "Falhas nas notícias")]
                      : []),
                  ]
                    .filter((x, i, a) => a.indexOf(x) === i)
                    .join(" · "),
                ) + " →",
                "cyWarn",
              )
            : "");
    }
    function frame() {
      root.lang = pt ? "pt" : "en";
      $(".cyRail").innerHTML =
        [
          [
            "Intelligence",
            "Informação",
            [
              "Overview",
              "Changes",
              "Incidents",
              "Exploitation",
              "Ransomware",
              "Portugal & Europe",
              "Activity",
            ],
          ],
          ["Research", "Pesquisa", ["Advisories", "Reports", "Sources"]],
          ["Workspace", "Área pessoal", ["Watchlist", "Review queue", "Cases"]],
        ]
          .map(
            ([a, b, ks]) =>
              `<div class="cyGroup"><span>${t(a, b)}</span>${ks
                .map((k) => {
                  const count =
                    k === "Watchlist"
                      ? desk.watch.length + host.terms.length
                      : k === "Cases"
                        ? Object.keys(desk.cases).length
                        : k === "Review queue"
                          ? Object.values(host.tasks).filter(
                              (x) => x.state !== "Resolved",
                            ).length
                          : 0;
                  return `<button type="button" data-cmd="go" data-value="${e(k)}" ${view === k ? 'aria-current="page"' : ""}>${icon(k)}${e(l(k))}${count ? "<small>" + num(count) + "</small>" : ""}</button>`;
                })
                .join("")}</div>`,
          )
          .join("") +
        `<div class="cyMobile">${choose(
          "view",
          t("Cyber section", "Secção"),
          [
            "Overview",
            "Changes",
            "Incidents",
            "Exploitation",
            "Ransomware",
            "Portugal & Europe",
            "Activity",
            "Advisories",
            "Reports",
            "Sources",
            "Watchlist",
            "Review queue",
            "Cases",
          ],
          view,
        )}</div>`;
      $(".cyBar h1").textContent =
        view === "Overview"
          ? t("Cyber intelligence", "Cibersegurança")
          : l(view);
      $(".cyActions").innerHTML =
        btn("language", pt ? "EN" : "PT") +
        (view !== "Reports"
          ? btn("export", icon("download") + " " + t("Export", "Exportar"))
          : "");
      refreshBtn.innerHTML = icon("refresh") + " " + t("Refresh", "Atualizar");
      $(".cyActions").prepend(refreshBtn);
      health();
    }

    function chart(full) {
      const radar = metric === "radar",
        s = snapshot,
        network = Object.entries(s.network).sort(([a], [b]) =>
          a.localeCompare(b),
        );
      const data = radar
        ? (s.radar.times || []).map((d, i) => [d, s.radar.values[i]])
        : network.map(([d, row]) => [d, row[metric]]);
      const metricLabel = {
        records: t("Reported packets", "Pacotes comunicados"),
        sources: t("Source IPs", "IPs de origem"),
        targets: t("Destination IPs", "IPs de destino"),
        radar: "Cloudflare L7",
      };
      const label = metricLabel[metric],
        f = s.feeds[radar ? "Radar" : "ISC"];
      const metrics = full
        ? `<div class="cyChips">${Object.keys(metricLabel)
            .filter((k) => k !== "radar" || s.radar.values?.length)
            .map((k) =>
              btn("metric", metricLabel[k], k, k === metric ? "active" : ""),
            )
            .join("")}</div>`
        : "";
      const top = section(
        full
          ? t("Observed traffic", "Tráfego observado")
          : t("Network activity", "Atividade de rede"),
        full
          ? ""
          : goBtn("Activity", t("Explore", "Explorar") + " " + icon("arrow")),
      );
      if (!data.length)
        return (
          top +
          metrics +
          "<p>" +
          t("No observations available.", "Sem observações disponíveis.") +
          "</p>" +
          goBtn("Sources")
        );
      const complete = data.filter(([d]) => radar || d < iso(Date.now()));
      const focus =
        data.find(([d]) => d === day) || complete.at(-1) || data.at(-1);
      const max = Math.max(1, ...data.map((x) => x[1])),
        y = (n) => 140 - (126 * n) / max,
        step = 640 / data.length,
        x = (i) => (i + 0.5) * step;
      const series = complete
        .map(([d, n], i) => `${i ? "L" : "M"}${x(i)},${y(n)}`)
        .join("");
      const caption = radar
        ? t(
            "Cloudflare · normalized layer 7 activity",
            "Cloudflare · atividade normalizada da camada 7",
          )
        : "SANS ISC · UTC";
      const marks = data
        .map(
          ([d, n], i) =>
            `<rect class="cyBarMark" x="${step * i + step * 0.16}" y="${y(n)}" width="${step * 0.68}" height="${140 - y(n)}" fill="${!radar && d === iso(Date.now()) ? "url(#draftDay)" : "#5299d4"}" opacity="${d === focus[0] ? 1 : 0.27}"/>`,
        )
        .join("");
      return (
        top +
        metrics +
        `<div class="cyMetric">${e(label)} <span>${e(caption)}</span></div>
 <div class="cyValue"><strong id="cyN"></strong><span id="cyCompare"></span><span id="cyWhen"></span></div>
 <div class="cyPlot"><svg aria-hidden="true" viewBox="0 0 640 142" preserveAspectRatio="none">
 <defs><linearGradient id="activityFade" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#54b0ff" stop-opacity=".3"/><stop offset="1" stop-color="#54b0ff" stop-opacity="0"/></linearGradient><pattern id="draftDay" width="6" height="6" patternUnits="userSpaceOnUse"><path d="M-1 1L1 -1M0 6L6 0M5 7L7 5" stroke="#ffd296" stroke-width="2"/></pattern></defs>
 <path d="M0 14H640 M0 77H640 M0 140H640" fill="none" stroke="#26333e"/>
 ${series ? `<path d="${series}L${x(complete.length - 1)} 140H${x(0)}Z" fill="url(#activityFade)"/>` : ""}
 ${marks}${series ? `<path d="${series}" fill="none" stroke="#8ccfff" stroke-width="2" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>` : ""}</svg>
 <div class="cyHits">${data.map(([d, n], i) => `<button data-cmd="day" data-value="${e(d)}" data-index="${i}" data-n="${n}" data-prev="${data[i - 1]?.[1] ?? ""}" aria-label="${stamp(d)} · ${num(n)} ${label}" tabindex="${d === focus[0] ? 0 : -1}"></button>`).join("")}</div></div>
 <div class="ciAxis">${[0, 0.34, 0.68, 1].map((a) => "<span>" + date(data[Math.round(a * (data.length - 1))][0], true) + "</span>").join("")}</div>
 <p class="cyExplain">${radar ? e(JSON.stringify(f?.published) + " · " + JSON.stringify(s.radar.units) + " · " + JSON.stringify(s.radar.normalization)) : t("Daily sensor totals. Stripes indicate an incomplete day. These counts cannot establish a successful attack.", "Totais diários dos sensores. As riscas indicam um dia incompleto. Estes dados não comprovam intrusões.")}</p>
 ${full ? '<div id="cyDaily"></div>' + link(f.url, t("Inspect source", "Ver fonte")) : ""}`
      );
    }
    function highlight(b) {
      if (!b) return;
      const d = b.dataset.value,
        n = +b.dataset.n,
        p = +b.dataset.prev,
        rad = metric === "radar",
        partial = !rad && d === iso(Date.now());
      $("#cyN").textContent = num(n);
      $("#cyWhen").textContent =
        stamp(d) + (partial ? " · " + l("partial") : "");
      $("#cyCompare").textContent =
        p && !partial && !rad
          ? (n > p ? "+" : "") +
            ((n / p - 1) * 100).toFixed(1) +
            "% " +
            t("vs prior day", "face ao dia anterior")
          : "";
      root
        .querySelectorAll(".cyBarMark")
        .forEach((m, i) =>
          m.setAttribute("opacity", i === +b.dataset.index ? 1 : 0.27),
        );
      if ($("#cyDaily")) {
        const r = snapshot.network[d];
        $("#cyDaily").innerHTML =
          section(stamp(d) + (partial ? " · " + l("partial") : "")) +
          (rad
            ? `<p>${num(n)} · Cloudflare Radar</p>`
            : `<dl>${fact(t("Reported packets", "Pacotes comunicados"), num(r.records))}${fact(t("Source IP addresses", "IPs de origem"), num(r.sources))}${fact(t("Destination IP addresses", "IPs de destino"), num(r.targets))}</dl>`);
      }
    }
    function home() {
      const f = snapshot.feeds,
        ranked = rows
          .filter((r) => r.matches.length || difference(r))
          .sort(
            (a, b) =>
              order(b) - order(a) ||
              b.date.localeCompare(a.date) ||
              (b.score ?? -1) - (a.score ?? -1),
          );
      const europe = select(rows, "Portugal & Europe", blank()),
        disclosures = select(rows, "Incidents", blank());
      const compared =
        f.Baseline.received &&
        f.CISA.received &&
        f.Baseline.published < f.CISA.published;
      const strip = (k, n, title, desc) =>
        btn(
          "jump",
          `<strong>${num(n)}</strong><span><b>${title}</b><small>${desc}</small></span>${icon("more")}`,
          k,
          "cyStat",
        );
      const changes =
        strip(
          "newUse",
          compared ? rows.filter(newUse).length : null,
          t("New ransomware links", "Novas associações a ransomware"),
          t(
            "Existing entries now marked as known use",
            "Registos que passaram a ter utilização confirmada",
          ),
        ) +
        strip(
          "revised",
          compared ? rows.filter((r) => r.baseline?.length).length : null,
          t("Revised entries", "Registos revistos"),
          t(
            "Includes changes to ransomware use",
            "Inclui alterações na utilização de ransomware",
          ),
        ) +
        strip(
          "addition",
          compared ? rows.filter((r) => r.addition).length : null,
          t(
            "Newly listed vulnerabilities",
            "Novas vulnerabilidades no catálogo",
          ),
          t(
            "Added to the exploited catalog",
            "Adicionadas ao catálogo de exploração confirmada",
          ),
        );
      const brief = (k, label, a) =>
        `<section class="cyBrief">${section(label, goBtn(k, t("View all", "Ver tudo") + " " + icon("arrow")))}${
          a.length
            ? a
                .slice(0, 3)
                .map((r) => record(r, true))
                .join("")
            : goBtn("Sources")
        }</section>`;
      return `<div class="cyOverview"><section class="cyPriorities">${section(t("What changed", "O que mudou"), goBtn("Changes", t("Compare", "Comparar") + " " + icon("arrow")))}<div class="cyMetric">CISA KEV &nbsp; ${compared ? date(f.Baseline.published) + " → " + date(f.CISA.published) : t("Comparison unavailable", "Comparação indisponível")}</div>${changes}</section><section class="cyActivity">${chart(false)}</section></div>
 <div class="cyFocus">${section(t("Review first", "Prioridades de revisão"), goBtn("Watchlist", icon("Watchlist") + " " + t("Manage watchlist", "Gerir vigilância")))}
 <p>${t("Your service matches come first, followed by new ransomware links and revised guidance. Dates show when the source listed each record.", "Primeiro as correspondências com serviços, depois as novas associações a ransomware e as revisões. Datas de inclusão na fonte.")}</p>
 <div class="cyRows">${
   ranked
     .slice(0, 5)
     .map((r) => record(r))
     .join("") || goBtn("Sources")
 }</div></div>
 <div class="cyOverview cyBottom">${brief("Incidents", t("Latest disclosures", "Divulgações recentes"), disclosures)}${brief("Portugal & Europe", l("Portugal & Europe"), europe)}</div>`;
    }
    function sources() {
      const rows = Object.entries(snapshot.feeds)
        .map(
          ([
            k,
            f,
          ]) => `<div class="cyFeed"><div><b>${e(providers[k][0])}</b><p>${e(pt ? descriptions[k] : providers[k][1])}</p>
 ${f.disabled ? t("Requires a server token", "Requer uma chave no servidor") : `<small>${t("Last attempt", "Última tentativa")} · ${stamp(f.checked)} &nbsp; / &nbsp; ${t("Every", "A cada")} ${f.interval} min ${f.error ? " · " + t("Automatic retry", "Nova tentativa automática") : ""}</small>`}
 ${f.departed ? `<p>${num(f.departed)} ${t("records left this feed in 90 days. Removal can reflect a rolling window.", "registos saíram da fonte em 90 dias. O período de publicação pode ter mudado.")}</p>` : ""}
 </div><div><b class="${status(f) === "Checked" ? "ok" : "warn"}">${e(l(status(f)))}</b><small>${t("Received", "Recebido")} · ${stamp(f.received)}</small><small>${t("Source date", "Data da fonte")} · ${date(f.published)}</small>
 ${f.received ? num(f.count) + " " + t("entries", "entradas") + " · " + link(f.url, t("Source", "Fonte")) : ""}</div></div>`,
        )
        .join("");
      return `<p>${t("Refresh checks the latest server snapshot. Each collector has its own schedule. Source dates refer to releases or the latest listed record.", "A atualização consulta a última cópia do servidor. Cada fonte tem o seu calendário. A data da fonte indica a edição ou o último registo.")}</p>${rows}${section(l("Reports"))}${host
        .reports()
        .map(
          (x) =>
            `<div class="cyFeed"><b>${e(x.name)}</b><span>${e(l(x.status))} · ${stamp(x.checked)}</span></div>`,
        )
        .join("")}`;
    }

    function watch() {
      return `<form id="cyWatch" class="cyFilters">${choose("type", t("Match by", "Comparar por"), ["Vendor", "Domain", "Product", "Organization", "Record", "Keyword"], "Vendor")}
 <input name="value" required maxlength="250" placeholder="${t("Exact name or identifier", "Nome exato ou identificador")}" aria-label="${t("Watch value", "Valor a vigiar")}">
 <input name="region" maxlength="80" aria-label="${t("Service region", "Região do serviço")}" placeholder="${t("Service region (optional)", "Região (opcional)")}">
 <input name="service" maxlength="120" placeholder="${t("Dependent service (optional)", "Serviço dependente (opcional)")}" aria-label="${t("Dependent service", "Serviço dependente")}">
 <button class="cyPrimary">${t("Follow", "Seguir")}</button></form>
 <div id="cyWatches">${[...desk.watch, ...host.terms.map((value) => ({ value, type: "Keyword" }))].map((w, i) => `<div class="cyWatchRow">${btn("filterWatch", e(l(w.type) + " · " + w.value + (w.service ? " → " + w.service + (w.region ? " · " + w.region : "") : "")), i, "cyLink")}<span>${num(rows.filter((r) => r.matches.some((m) => m === w || (w.type === "Keyword" && m.value === w.value && m.type === w.type))).length)} ${t("matches", "resultados")}</span>${btn("removeWatch", t("Remove", "Remover"), i)}</div>`).join("")}</div>
 ${desk.watch.length || host.terms.length ? "" : goBtn("Exploitation", t("Browse vendors and products →", "Ver fornecedores e produtos →"))}`;
    }
    function baseRows() {
      let a = select(rows, view, { ...blank(), cases: desk.cases });
      if (view === "Review queue") a = a.filter((r) => host.tasks[r.id]);
      return a;
    }
    function list() {
      const a = select(rows, view, { ...state, cases: desk.cases }).filter(
        (r) => {
          if (
            view === "Review queue" &&
            (!host.tasks[r.id] ||
              (state.only && host.tasks[r.id].state !== state.only))
          )
            return false;
          if (
            view === "Cases" &&
            state.only &&
            desk.cases[r.id].status !== state.only
          )
            return false;
          if (
            view === "Changes" &&
            state.only &&
            !{
              revised: r.baseline?.length,
              addition: r.addition,
              newUse: newUse(r),
              rising: delta(r) >= 0.1,
              history: r.history.length,
            }[state.only]
          )
            return false;
          if (view === "Watchlist" && state.only !== "") {
            const i = +state.only;
            return r.matches.some((m) =>
              i < desk.watch.length
                ? m === desk.watch[i]
                : m.type === "Keyword" &&
                  m.value === host.terms[i - desk.watch.length],
            );
          }
          return true;
        },
      );
      return view === "Changes" && state.sort === "Latest"
        ? a.sort((a, b) => order(b) - order(a))
        : a;
    }
    const hints = () =>
      ({
        "Review queue": t(
          "Track your checks across releases. Review states and notes stay in this browser.",
          "Acompanhe as verificações entre edições. Estados e notas ficam neste navegador.",
        ),
        Cases: t(
          "Each investigation preserves the source and your decision in this browser. Attach a record to the active Vigia case to include it in a briefing.",
          "Cada investigação guarda a fonte e a decisão neste navegador. Anexe um registo ao caso ativo para o incluir no resumo.",
        ),
        Changes: t(
          "Compare KEV releases and observed revisions. EPSS changes use a threshold of 10 percentage points. Date filters use the original listing date.",
          "Compare edições do KEV e revisões observadas. O limiar do EPSS é 10 pontos percentuais. Os filtros usam a data de inclusão.",
        ),
        Watchlist: t(
          "Names match exactly. Keywords also match text in reports. Optional service labels describe your dependencies and stay on this device.",
          "Os nomes têm de coincidir. Palavras-chave também pesquisam notícias. Indique serviços dependentes apenas neste dispositivo.",
        ),
        Incidents: t(
          "Compare disclosure dates and reported consequences. Multiple records may concern the same incident. Account and resident counts overlap.",
          "Compare as datas de comunicação e as consequências declaradas. Pode haver vários registos de um incidente e sobreposição nas contagens.",
        ),
        Ransomware: t(
          "Washington reports describe incidents. CISA identifies vulnerabilities used in ransomware campaigns. Neither establishes local impact.",
          "Washington comunica incidentes. A CISA identifica vulnerabilidades usadas em campanhas de ransomware. O impacto local requer confirmação.",
        ),
        Exploitation: t(
          "CISA has evidence of exploitation. Verify the affected product, version and mitigation with the vendor.",
          "A CISA confirmou exploração. Verifique o produto, a versão e as medidas com o fornecedor.",
        ),
        Advisories: t(
          "Search CISA and CERT-EU guidance. Check applicability with your service owner.",
          "Consulte orientações da CISA e do CERT-EU. Confirme se são aplicáveis com o responsável pelo serviço.",
        ),
        "Portugal & Europe": t(
          "European domains and CERT-EU publications. The Portugal filter uses .pt domains and explicit mentions in briefs. This sample cannot establish local disruption.",
          "Domínios europeus e publicações do CERT-EU. O filtro de Portugal usa domínios .pt e referências expressas nos boletins. Esta amostra não permite confirmar interrupções locais.",
        ),
      })[view];
    // Match related records only by explicit analyst assessment. Never collapse the originals.
    function decisions(id) {
      const other = Object.entries(desk.cases).filter(
        ([k]) => k !== id && byId.has(k),
      );
      const links = Object.entries(desk.cases[id]?.links || {});
      const incoming = Object.entries(desk.cases)
        .filter(([k, c]) => k !== id && c.links?.[id])
        .map(([k, c]) => [k, c.links[id]]);
      return `<section class="cyAssess"><h3>${t("Compare evidence", "Comparar provas")}</h3>
      <p>${t("Save two investigations, then record your assessment. Records stay separate.", "Guarde duas investigações e registe a sua avaliação. Os registos permanecem separados.")}</p>
      ${[...links, ...incoming].map(([k, link]) => `<div>${byId.has(k) ? btn("open", e(byId.get(k).title), k, "cyLink") : e(k)}<p>${e(l(link.status))} · ${date(link.at)}<br>${e(link.basis)}</p></div>`).join("")}
      ${
        desk.cases[id] && other.length
          ? `<form id="cyAssess">${choose("related", t("Compare with", "Comparar com"), [["", t("Choose investigation", "Escolha uma investigação")], ...other.map(([k, o]) => [k, byId.get(k).source + " · " + o.title + " · " + date(byId.get(k).date)])], "")}
      <div id="cyCompareRecord"></div>
      ${choose("decision", t("Relationship", "Relação"), ["Unclear", "Related", "Separate"], "Unclear")}
      <textarea required maxlength="1200" aria-label="${t("Basis for assessment", "Fundamentação")}" name="basis" placeholder="${t("Evidence for your assessment", "Provas em que se baseia")}"></textarea>
      <button>${t("Save assessment", "Guardar avaliação")}</button> <span role="status"></span></form>`
          : ""
      }</section>`;
    }
    function disclosureChart(data) {
      const bins = new Map(
        Array.from({ length: 30 }, (_, i) => [
          iso(Date.now() - (29 - i) * 86400000),
          0,
        ]),
      );
      for (const row of data)
        if (bins.has(row.date)) bins.set(row.date, bins.get(row.date) + 1);
      const max = Math.max(1, ...bins.values());
      const head = t(
        "Records by source date · 30 days",
        "Registos por data da fonte · 30 dias",
      );
      return `<div class="cyDisclosure"><div class="ciHeading"><b>${head}</b>${state.date ? btn("dayFilter", date(state.date) + " ×", state.date, "cyLink") : ""}</div>
      <div>${[...bins].map(([d, n]) => `<button type="button" data-cmd="dayFilter" data-value="${d}" title="${date(d)} · ${n}" aria-label="${date(d)} · ${n}" aria-pressed="${state.date === d}" ${n ? "" : "disabled"}><span style="height:${n ? Math.max(4, (n / max) * 100) : 0}%"></span></button>`).join("")}</div>
      <div class="ciAxis"><span>${date([...bins.keys()][0])}</span><span>${date(iso(Date.now()))} · UTC</span></div></div>`;
    }
    function controls() {
      const base = baseRows(),
        sources = unique(base.map((r) => r.source)),
        sectors = unique(base.map((r) => r.sector)).sort();
      const choices = {
        Changes: [
          ["newUse", t("New ransomware links", "Novas associações")],
          ["revised", t("Revised KEV", "KEV revisto")],
          ["addition", t("Added to KEV", "Novidades no KEV")],
          ["rising", "EPSS +10 pp"],
          ["history", t("Observed revisions", "Revisões observadas")],
        ],
        Cases: states,
        "Review queue": ["Review", "In progress", "Resolved"],
      }[view];
      const orphan =
        view === "Cases"
          ? desk.cases
          : view === "Review queue"
            ? host.tasks
            : {};
      return `<p>${hints()}</p>${view === "Watchlist" ? watch() : ""}
 ${Object.entries(orphan)
   .filter(([id]) => !byId.has(id))
   .map(
     ([id, c]) =>
       `<details><summary>${e(c.title || id)} · ${t("No longer in source", "Já não consta na fonte")}</summary><p>${e(c.note)}</p>${e(l(c.status || c.state))} · ${stamp(c.updated)}</details>`,
   )
   .join("")}
 ${view === "Changes" ? `<p>CISA · ${date(snapshot.feeds.Baseline.published)} → ${date(snapshot.feeds.CISA.published)} &nbsp; / &nbsp; EPSS · ${date(snapshot.feeds["Earlier EPSS"].published)} → ${date(snapshot.feeds.FIRST.published)}</p>` : ""}
 <div class="cyFilters"><label class="cySearch">${icon("search")}<input type="search" id="cyQ" maxlength="160" placeholder="${t("Search names, domains or CVEs", "Pesquisar nomes, domínios ou CVEs")}" aria-label="${t("Search evidence", "Pesquisar registos")}" value="${e(state.q)}"></label>
 ${sources.length > 1 ? choose("source", t("Source", "Fonte"), [["", t("All sources", "Todas as fontes")], ...sources]) : ""}
 ${sectors.length ? choose("sector", l("Sector"), [["", t("All sectors", "Todos os setores")], ...sectors]) : ""}
 ${choose("days", l("Source date"), [["", t("All dates", "Todas as datas")], ...["7", "30", "90", "365"].map((n) => [n, n + t(" days", " dias")])])}
 ${choose("sort", t("Sort by", "Ordenar por"), [view === "Changes" ? ["Latest", t("Priority", "Prioridade")] : "Latest", "Watched first", ...(base.some((r) => r.score != null) ? ["EPSS"] : []), ...(base.some((r) => r.occurred) ? ["Event date"] : [])])}
 ${btn("reset", t("Reset", "Limpar"), "", "cyLink")}</div>
 <div class="cyChips">${
   choices
     ? [["", t("All", "Tudo")], ...choices]
         .map((x) => {
           const [v, txt] = Array.isArray(x) ? x : [x, l(x)];
           return btn("only", txt, v, state.only === v ? "active" : "");
         })
         .join("")
     : view === "Portugal & Europe"
       ? btn(
           "pt",
           t("Portugal only", "Só Portugal"),
           "",
           "" + (state.pt ? "active" : ""),
         )
       : ""
 }</div>
 <div id="cyVolume"></div><div id="cyResults"></div>${view === "Cases" || view === "Review queue" ? btn("private", icon("download") + " " + t("Export local notes", "Exportar notas locais")) : ""}`;
    }
    function results() {
      if (!$("#cyResults")) return;
      if (
        [
          "Incidents",
          "Exploitation",
          "Ransomware",
          "Advisories",
          "Portugal & Europe",
        ].includes(view)
      ) {
        const d = state.date;
        state.date = "";
        const source = list();
        state.date = d;
        $("#cyVolume").innerHTML = disclosureChart(source);
      }
      const a = list();
      page = Math.min(page, Math.max(0, Math.ceil(a.length / pageSize) - 1));
      const start = page * pageSize;
      const news = host
        .articles()
        .filter(
          (r) =>
            view === "Watchlist" &&
            host.terms.some(
              (term, i) =>
                (state.only === "" || +state.only === desk.watch.length + i) &&
                textKey(r.title + " " + r.description).includes(textKey(term)),
            ) &&
            textKey(r.title).includes(textKey(state.q)),
        );
      $("#cyResults").innerHTML =
        `<div class="ciHeading"><span aria-live="polite">${num(a.length)} ${t("records", "registos")}${a.length ? " · " + num(start + 1) + "–" + num(Math.min(a.length, start + pageSize)) : ""}</span><div>${page ? btn("page", "← " + t("Previous", "Anterior"), -1) : ""} ${a.length > start + pageSize ? btn("page", t("Next", "Seguinte") + " →", 1) : ""}</div></div>
 <div class="cyRows">${
   a
     .slice(start, start + pageSize)
     .map((r) => record(r))
     .join("") ||
   "<p>" +
     t(
       "No matching records in the available sources.",
       "Sem correspondências nas fontes disponíveis.",
     ) +
     "</p>" +
     (view === "Cases" || view === "Review queue"
       ? goBtn("Changes", t("Review a change →", "Analisar uma alteração →"))
       : "")
 }</div>
 ${news.length ? section(l("Reports")) + news.map((r) => btn("article", e(r.title), r.id, "cyArticle")).join("") : ""}`;
    }
    function render() {
      if (!snapshot || dead) return;
      frame();
      $("#cyNews").hidden = view !== "Reports";
      $("#cyBody").innerHTML =
        view === "Overview"
          ? home()
          : view === "Activity"
            ? chart(true)
            : view === "Sources"
              ? sources()
              : view === "Reports"
                ? ""
                : controls();
      results();
      highlight($('.cyHits [tabindex="0"]'));
    }
    function changeTable(r, f) {
      const fields = (a) =>
        a
          .map(
            (c) =>
              `<p><b>${e(l(c.field))}</b><br>${e(l(c.before ?? "Unknown"))} → ${e(l(c.after ?? "Unknown"))}</p>`,
          )
          .join("");
      return (
        (r.baseline?.length || r.addition
          ? `<section class="cyChange"><h3>${r.addition ? l("Added to KEV") : t("What changed", "O que mudou")}</h3>${link(f.Baseline.url, date(f.Baseline.published))} → ${date(f.CISA.published)}${fields(r.baseline || [])}</section>`
          : "") +
        [...r.history]
          .reverse()
          .map(
            (x) =>
              `<h3>${t("Observed", "Observado")} · ${stamp(x.at)}</h3>${fields(x.changes)}`,
          )
          .join("")
      );
    }
    function dossier(id) {
      const r = byId.get(id);
      if (!r) {
        dialog.innerHTML =
          btn("close", t("Close", "Fechar")) +
          '<h2 id="cyTitle">' +
          t("Record unavailable", "Registo indisponível") +
          "</h2><p>" +
          e(id) +
          "</p>";
      } else {
        const f = snapshot.feeds,
          c = desk.cases[id],
          task = host.tasks[id],
          feed = f[r.source];
        const related = rows
          .filter(
            (x) =>
              x.id !== id &&
              ((r.product && r.title === x.title) ||
                (isIncident(r) &&
                  isIncident(x) &&
                  textKey(r.title) === textKey(x.title))),
          )
          .slice(0, 6);
        const choices = [
          ["Record", r.id],
          ["Vendor", r.vendor],
          ["Product", r.product],
          ["Domain", r.domain],
          ["Organization", isIncident(r) && r.title],
        ].filter((x) => x[1]);
        const articles = host
          .articles()
          .filter(
            (a) =>
              r.source === "CISA" &&
              [
                ...(a.title + " " + a.description)
                  .toUpperCase()
                  .matchAll(/CVE-\d{4}-\d+/g),
              ].some((m) => m[0] === id),
          );
        dialog.innerHTML = `<div class="cySticky"><b>${e(providers[r.source][0])} &nbsp; / &nbsp; ${e(l(r.kind))}</b>${btn("close", t("Close", "Fechar") + icon("close"), "", "cyLink")}</div>
 <div class="cyPaper"><h2 id="cyTitle">${e(display(r))}</h2><p>${e(r.label)}</p>
 <div class="ciHeading">${link(r.url, t("Inspect original", "Consultar original"))}${btn("copy", t("Copy link", "Copiar ligação"), "", "cyLink")}</div>
 <div class="cyChips">${btn("review", task ? l(task.state) + " ↓" : t("Queue for review", "Adicionar à revisão"), id, "cyPrimary")}
 ${btn("attach", host.attached(id) ? t("Open Vigia case", "Abrir caso Vigia") : t("Add to Vigia case", "Anexar ao caso Vigia"), id)}
 ${btn("toCase", c ? l(c.status) : t("Investigate", "Investigar"))}</div>
 <div id="cySaved" role="status"></div>
 ${status(feed) !== "Checked" ? '<p class="warn">' + e(l(status(feed))) + " · " + stamp(feed.received) + "</p>" : ""}
 ${r.matches.length ? `<section class="cyChange"><h3>${l("Watchlist")}</h3>${r.matches.map((w) => "<p>" + e(l(w.type) + " · " + w.value + (w.service ? " → " + w.service + (w.region ? " · " + w.region : "") : "")) + "</p>").join("")}${t("Check relevance with the service owner. Local impact remains unverified.", "Confirme com o responsável. O impacto local está por verificar.")}</section>` : ""}
 ${changeTable(r, f)}
 ${
   r.source === "CISA"
     ? `<h3>${e(r.id)} · ${t("Exploitation confirmed", "Exploração confirmada")}</h3><p>${e(r.action)}</p>
 <dl>${fact(t("Ransomware use", "Uso de ransomware"), l(r.ransomware))}${fact(t("US federal deadline", "Prazo federal dos EUA"), date(r.due))}</dl>
 <h3>EPSS · ${t("Next 30 days", "Próximos 30 dias")}</h3><dl>${fact(date(r.scoreDate), pct(r.score))}${r.previous != null ? fact(date(r.previousDate), pct(r.previous)) : ""}${delta(r) != null ? fact(t("Change", "Variação"), (delta(r) > 0 ? "+" : "") + (100 * delta(r)).toFixed(2) + " pp") : ""}</dl>
 <p>${t("Global probability of observed exploitation. Verify your installed version and controls before assessing exposure.", "Probabilidade global de exploração observada. Confirme a versão instalada e as proteções para avaliar a exposição.")}</p>
 ${r.ms ? `<details><summary>Microsoft · ${r.ms.products.length} ${t("products", "produtos")} · ${r.ms.guidance} ${t("remediations", "correções")}</summary><p>${link(f.Microsoft.url, t("Monthly guidance", "Orientações mensais"))}</p>${r.ms.products.map((p) => "<p>" + e(p) + "</p>").join("")}</details>` : ""}`
     : ""
 }
 ${
   isIncident(r)
     ? `<h3>${t("Reported consequences", "Consequências comunicadas")}</h3><p>${e(impact(r) || t("See disclosure for scope.", "Consulte o aviso para confirmar o âmbito."))}</p>
 <p>${e([r.domain, r.sector, ...(r.classes || [])].filter(Boolean).join(" · "))}</p><p>${t("Service interruption and recovery remain unverified.", "Interrupção e recuperação do serviço por confirmar.")}</p>`
     : ""
 }
 ${isEU(r) ? "<p>" + t("Regional match", "Correspondência regional") + " · " + (r.domain ? e(r.domain) : isPT(r) ? t("Portugal mentioned in the brief", "Menção a Portugal no boletim") : "CERT-EU") + "</p>" : ""}
 <h3>${t("Evidence timeline", "Cronologia")}</h3><dl>
 ${r.occurred ? fact(r.domain ? t("Approximate breach date", "Data aproximada da fuga") : l("Event date"), date(r.occurred)) : ""}
 ${r.detected ? fact(l("Detection date"), date(r.detected)) : ""}
 ${r.reported ? fact(t("Reporting period", "Período de referência"), date(r.reported)) : ""}
 ${fact(l(clocks[r.source]), date(r.date))}${fact(t("Retrieved", "Recolhido"), stamp(feed.received))}</dl>
 ${(r.filings || []).map((x) => "<p>" + link(x.url, x.form + " · " + date(x.date)) + "</p>").join("")}
 <p>${e(pt ? descriptions[r.source] : providers[r.source][1])}</p>
 <details><summary>${t("Evidence identity", "Identificação da fonte")}</summary><p>${e(id)}</p><p>${t("Normalized source", "Fonte normalizada")} · SHA-256<br>${e(feed.digest)}</p></details>
 <form id="cyFollow"><h3>${t("Follow evidence", "Seguir registo")}</h3>
 ${choose(
   "follow",
   t("Exact match", "Correspondência exata"),
   choices.map(([type, val], i) => [String(i), l(type) + " · " + val]),
   "0",
 )}
 <input name="region" maxlength="80" aria-label="${t("Service region", "Região do serviço")}" placeholder="${t("Service region (optional)", "Região (opcional)")}">
 <input name="service" maxlength="120" placeholder="${t("Dependent service (optional)", "Serviço dependente (opcional)")}" aria-label="${t("Dependent service", "Serviço dependente")}"><button>${t("Add to watchlist", "Adicionar à vigilância")}</button> <span role="status"></span></form>
 <form id="cyReview"><h3>${l("Review queue")}</h3>${choose("review", t("Review status", "Estado da revisão"), ["Review", "In progress", "Resolved"], task?.state || "Review")}<textarea name="note" aria-label="${t("Review notes", "Notas da revisão")}" maxlength="3000" placeholder="${t("What did you verify?", "O que verificou?")}">${e(task?.note)}</textarea><button>${t("Save review", "Guardar revisão")}</button> <span role="status"></span></form>
 <form id="cyCase"><h3>${t("Local investigation", "Investigação local")}</h3>${choose("status", t("Case status", "Estado da investigação"), states, c?.status || states[0])}
 <textarea name="note" maxlength="3000" aria-label="${t("Case notes", "Notas da investigação")}" placeholder="${t("Decision, owner and next step", "Decisão, responsável e próximo passo")}">${e(c?.note)}</textarea>
 <button class="cyPrimary">${t("Save investigation", "Guardar investigação")}</button> <span role="status"></span></form>
 ${decisions(id)}
 <p>${t("Watchlists and notes stay in this browser.", "A vigilância e as notas ficam neste navegador.")}</p>
 ${articles.map((a) => btn("article", e(a.title), a.id, "cyArticle")).join("")}
 ${related.length ? "<h3>" + t("Same name or product", "Mesmo nome ou produto") + "</h3><p>" + t("Shared wording alone cannot establish a common incident.", "A semelhança do nome não prova que se trata do mesmo incidente.") + "</p>" + related.map((x) => record(x, true)).join("") : ""}
 ${attribution()}</div>`;
        dialog.followList = choices;
      }
      selected = id;
      if (!dialog.open) dialog.showModal();
      dialog.scrollTop = 0;
      dialog.querySelector("[data-cmd=close]").focus({ preventScroll: true });
    }

    function sync(replace = false) {
      const params = new URLSearchParams();
      if (view !== "Overview") params.set("view", view);
      if (selected) params.set("id", selected);
      if (state.date) params.set("listed", state.date);
      if (view === "Activity") {
        params.set("metric", metric);
        if (day) params.set("day", day);
      }
      if (view === "Changes" && state.only) params.set("change", state.only);
      if (view === "Portugal & Europe" && state.pt) params.set("pt", "1");
      pendingPath = params.size ? "?" + params : "";
      host.navigate(pendingPath, replace);
    }
    function close() {
      if (!dialog.open) return;
      dialog.close();
      selected = "";
      if (pendingData) {
        const apply = pendingData;
        pendingData = null;
        apply();
      }
      if (!originButton?.isConnected)
        originButton = Array.from(
          root.querySelectorAll("#cyBody [data-cmd=open]"),
        ).find((b) => b.dataset.value === originButton?.dataset.value);
      originButton?.focus({ preventScroll: true });
    }
    function restore(path) {
      pendingPath = path;
      if (!snapshot) return;
      const p = new URLSearchParams(path),
        next = host.news()
          ? "Reports"
          : views.includes(p.get("view"))
            ? p.get("view")
            : "Overview";
      if (next !== view) {
        state = blank();
        page = 0;
        board.scrollTop = 0;
      }
      view = next;
      metric =
        ["sources", "targets", "records"].includes(p.get("metric")) ||
        (p.get("metric") === "radar" && snapshot.radar.values?.length)
          ? p.get("metric")
          : "records";
      day = p.get("day") || "";
      state.date = /^\d{4}-\d{2}-\d{2}$/.test(p.get("listed"))
        ? p.get("listed")
        : "";
      if (view === "Changes")
        state.only = [
          "newUse",
          "revised",
          "rising",
          "history",
          "addition",
        ].includes(p.get("change"))
          ? p.get("change")
          : "";
      if (view === "Portugal & Europe") state.pt = p.has("pt");
      if (dialog.open) close();
      render();
      if (p.get("id")) dossier(p.get("id"));
    }
    function go(next, id = "", change = "") {
      if (!views.includes(next)) return;
      if (next !== "Reports") host.closeArticle();
      close();
      view = next;
      selected = id;
      page = 0;
      state = blank();
      state.only = change;
      if (next !== "Activity") {
        day = "";
        metric = "records";
      }
      sync();
      if (!snapshot) return;
      board.scrollTop = 0;
      render();
      if (id) dossier(id);
    }
    function writeFile(data, suffix) {
      const a = document.createElement("a"),
        url = URL.createObjectURL(
          new Blob([JSON.stringify(data, null, 2)], {
            type: "application/json",
          }),
        );
      a.href = url;
      a.download = "Vigia-Cyber-" + suffix + "-" + iso(Date.now()) + ".json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    }
    function exportView() {
      const meta = {
        generated: snapshot.generated,
        exported: new Date().toISOString(),
        view,
        attribution: [
          "Have I Been Pwned CC BY 4.0",
          "SANS ISC CC BY-NC-SA",
          "FIRST EPSS · Empirical Security",
        ],
        feeds: snapshot.feeds,
      };
      if (view === "Activity" || view === "Overview")
        Object.assign(meta, {
          network: snapshot.network,
          radar: snapshot.radar,
          partialDayUTC: iso(Date.now()),
        });
      if (!["Activity", "Sources"].includes(view)) {
        const scope =
          view === "Overview"
            ? rows.filter((r) => r.matches.length || difference(r))
            : list();
        meta.scope =
          view === "Overview"
            ? "Changes and watched evidence"
            : "Filtered records, all pages";
        meta.records = scope.map(({ matches, search, ...r }) => r);
      }
      writeFile(meta, view.replace(/\W+/g, "-"));
    }
    function follow(type, value, service, region = "") {
      if (type === "Keyword") {
        if (!host.terms.some((term) => textKey(term) === textKey(value)))
          host.terms.push(value);
        host.save();
      } else if (
        !desk.watch.some(
          (w) =>
            w.type === type &&
            textKey(w.value) === textKey(value) &&
            w.service === service &&
            (w.region || "") === region,
        )
      ) {
        desk.watch.push({ type, value, service, region });
        save();
      }
      index();
    }
    function submit(event) {
      const form = event.target;
      if (
        !["cyAssess", "cyFollow", "cyCase", "cyReview", "cyWatch"].includes(
          form.id,
        )
      )
        return;
      event.preventDefault();
      const d = Object.fromEntries(new FormData(form)),
        r = byId.get(selected),
        updated = new Date().toISOString();
      if (form.id === "cyWatch") {
        if (!d.value.trim()) return;
        follow(
          d.type,
          d.value.trim(),
          d.service.trim(),
          (d.region || "").trim(),
        );
        state = blank();
        page = 0;
        render();
        return;
      }
      if (form.id === "cyFollow")
        follow(
          ...dialog.followList[+d.follow],
          d.service.trim(),
          (d.region || "").trim(),
        );
      if (form.id === "cyReview") {
        host.tasks[selected] = {
          ...host.tasks[selected],
          state: d.review,
          note: d.note,
          updated,
        };
        host.save();
        dialog.querySelector("[data-cmd=review]").textContent =
          l(d.review) + " ↓";
      }
      if (form.id === "cyAssess") {
        if (
          !d.related ||
          !d.basis.trim() ||
          !desk.cases[d.related] ||
          d.related === selected
        ) {
          form.querySelector("span[role=status]").textContent = t(
            "Choose evidence and add a reason.",
            "Escolha um registo e justifique.",
          );
          return;
        }
        const c = desk.cases[selected];
        c.links ||= {};
        c.links[d.related] = {
          basis: d.basis.trim(),
          status: d.decision,
          at: updated,
          source: r.url,
          other: byId.get(d.related).url,
        };
        if (desk.cases[d.related].links)
          delete desk.cases[d.related].links[selected];
        c.updated = updated;
        save();
        form.closest(".cyAssess").outerHTML = decisions(selected);
        render();
        return;
      }
      if (form.id === "cyCase") {
        desk.cases[selected] = {
          ...desk.cases[selected],
          status: d.status,
          note: d.note,
          title: r.title,
          url: r.url,
          updated,
        };
        save();
        $(".cyAssess").outerHTML = decisions(selected);
        dialog.querySelector("[data-cmd=toCase]").textContent = l(d.status);
      }
      form.querySelector("[role=status]").textContent = storageError
        ? t("Memory only", "Só em memória")
        : t("Saved on this device", "Guardado neste dispositivo");
      render();
    }
    function click(event) {
      const b = event.target.closest("button[data-cmd]");
      if (!b) return;
      const v = b.dataset.value,
        r = byId.get(selected);
      switch (b.dataset.cmd) {
        case "go":
          go(v);
          break;
        case "jump":
          go("Changes", "", v);
          break;
        case "article":
          go("Reports");
          host.openArticle(v);
          break;
        case "open":
          if (!dialog.open) originButton = b;
          dossier(v);
          sync();
          break;
        case "close":
          close();
          sync(true);
          break;
        case "language":
          pt = !pt;
          try {
            localStorage.setItem("vigia.cyber.language", pt ? "pt" : "en");
          } catch {}
          render();
          break;
        case "retry":
          refresh();
          break;
        case "dayFilter":
          state.date = state.date === v ? "" : v;
          page = 0;
          results();
          sync(true);
          break;
        case "reset":
          go(view);
          break;
        case "pt":
          state.pt = !state.pt;
          page = 0;
          render();
          sync(true);
          break;
        case "only":
        case "filterWatch":
          state.only = state.only === v ? "" : v;
          page = 0;
          render();
          sync(true);
          break;
        case "page":
          page += +v;
          results();
          $("#cyResults").scrollIntoView({ block: "start" });
          $("#cyResults button")?.focus({ preventScroll: true });
          break;
        case "metric":
          metric = v;
          day = "";
          render();
          sync(true);
          break;
        case "day":
          day = v;
          if (view !== "Activity") {
            go("Activity");
          } else {
            highlight(b);
            sync(true);
          }
          break;
        case "copy":
          navigator.clipboard
            ?.writeText(location.href)
            .then(() => {
              b.textContent = t("Copied", "Copiado");
            })
            .catch(() => {
              $("#cySaved").textContent = location.href;
            });
          if (!navigator.clipboard) $("#cySaved").textContent = location.href;
          break;
        case "removeWatch":
          if (+v < desk.watch.length) {
            desk.watch.splice(+v, 1);
            save();
          } else {
            host.terms.splice(+v - desk.watch.length, 1);
            host.save();
          }
          state.only = "";
          index();
          render();
          break;
        case "review": {
          if (!host.tasks[v]) {
            host.tasks[v] = {
              state: "Review",
              updated: new Date().toISOString(),
            };
            host.save();
            b.textContent = l("Review") + " ↓";
            render();
          }
          $("#cyReview textarea").focus();
          break;
        }
        case "toCase":
          $("#cyCase textarea").focus();
          break;
        case "attach":
          if (host.attached(v)) {
            close();
            sync(true);
            host.openCase();
          } else {
            host.attach(
              r,
              snapshot.feeds[r.source].received,
              l(clocks[r.source]),
            );
            b.textContent = t("Open Vigia case", "Abrir caso Vigia");
          }
          break;
        case "private":
          writeFile(view === "Cases" ? desk.cases : host.tasks, "private");
          break;
        case "export":
          exportView();
          break;
      }
    }
    function change(event) {
      const k = event.target.dataset.cy,
        v = event.target.value;
      if (!k) return;
      if (k === "related") {
        const r = byId.get(v),
          existing =
            desk.cases[selected]?.links?.[v] ||
            desk.cases[v]?.links?.[selected];
        $("#cyCompareRecord").innerHTML = r
          ? `<p>${e(summary(r))}</p>${link(r.url, t("Inspect original", "Consultar original"))}`
          : "";
        $("#cyAssess textarea").value = existing?.basis || "";
        const sel = $("#cyAssess [name=decision]");
        sel.value = existing?.status || "Unclear";
        sel.dispatchEvent(new Event("change"));
        return;
      }
      if (k === "view") {
        go(v);
        return;
      }
      if (Object.hasOwn(state, k)) {
        state[k] = v;
        state.date = "";
        page = 0;
        results();
      }
    }
    function keypress(e) {
      if (dialog.open || !snapshot) return false;
      if (e.target.closest("textarea,input,select")) {
        if (e.key === "Escape") {
          e.preventDefault();
          e.target.blur();
        }
        return true;
      }
      if (e.key === "/" && $("#cyQ")) {
        e.preventDefault();
        $("#cyQ").focus();
        return true;
      }
      if (e.key === "Escape" && view !== "Overview") {
        e.preventDefault();
        go("Overview");
        return true;
      }
      return false;
    }
    root.addEventListener("click", click);
    root.addEventListener("submit", submit);
    root.addEventListener("change", change);
    root.addEventListener("input", (event) => {
      if (event.target.id === "cyQ") {
        state.q = event.target.value;
        state.date = "";
        page = 0;
        results();
      }
    });
    root.addEventListener("keydown", (e) => {
      if (
        e.target.dataset.cmd === "day" &&
        ["ArrowLeft", "ArrowRight"].includes(e.key)
      ) {
        const b =
          e.key === "ArrowRight"
            ? e.target.nextElementSibling
            : e.target.previousElementSibling;
        e.preventDefault();
        e.stopPropagation();
        if (b) {
          e.target.tabIndex = -1;
          b.tabIndex = 0;
          b.focus();
        }
      }
    });
    for (const event of ["pointerover", "focusin"])
      root.addEventListener(event, (e) => {
        if (e.target.dataset.cmd === "day") highlight(e.target);
      });
    dialog.oncancel = (e) => {
      e.preventDefault();
      close();
      sync(true);
    };
    dialog.addEventListener("click", (e) => {
      if (
        e.target === dialog &&
        e.clientX < dialog.getBoundingClientRect().left
      ) {
        close();
        sync(true);
      }
    });
    function update() {
      if (!snapshot || dead) return;
      health();
      if (host.news() && view !== "Reports") {
        view = "Reports";
        render();
        sync(true);
      }
      const stamp = JSON.stringify(host.reports());
      if (stamp !== newsStamp) {
        newsStamp = stamp;
        if (view === "Sources") $("#cyBody").innerHTML = sources();
        if (view === "Watchlist") results();
      }
    }
    let attempts = 0;
    function schedule(delay) {
      clearTimeout(timer);
      if (!dead)
        timer = setTimeout(() => {
          if (!document.hidden) refresh();
          else schedule(30000);
        }, delay);
    }
    async function refresh() {
      if (dead || busy) return;
      busy = true;
      let delay = 60000;
      refreshBtn.classList.add("cySpin");
      const request = new AbortController(),
        timeout = setTimeout(() => request.abort(), 15000);
      const stop = () => request.abort();
      abort.signal.addEventListener("abort", stop);
      try {
        const res = await fetch(api, {
          cache: "no-store",
          signal: request.signal,
          headers: etag ? { "If-None-Match": etag } : {},
        });
        if (dead) return;
        if (res.status === 304) {
          if (view === "Sources") $("#cyBody").innerHTML = sources();
          failed = false;
          health();
          return;
        }
        if (!res.ok)
          throw Error(
            res.status === 503 && !res.headers.has("Retry-After")
              ? "offline"
              : String(res.status),
          );
        const data = await res.json();
        if (dead) return;
        if (
          data.schema !== 1 ||
          !Array.isArray(data.rows) ||
          !data.feeds ||
          !data.network ||
          !data.radar ||
          !Object.keys(providers).every((k) => data.feeds[k]) ||
          !Number.isFinite(Date.parse(data.generated))
        )
          throw Error("schema");
        if (snapshot && data.generated < snapshot.generated)
          throw Error("rollback");
        const first = !snapshot;
        failed = false;
        fallback = false;
        attempts = 0;
        const apply = () => {
          if (dead) return;
          pendingData = null;
          snapshot = data;
          index();
          if (first) {
            init();
            restore(pendingPath);
          } else render();
          etag = res.headers.get("etag");
        };
        if (
          !first &&
          (dialog.open ||
            root.querySelector(
              "input:focus,textarea:focus,#cyWatch input:not(:placeholder-shown)",
            ))
        ) {
          pendingData = apply;
          health();
        } else apply();
        if (Object.values(data.feeds).some((f) => status(f) === "Collecting"))
          delay = 4000;
      } catch (error) {
        if (dead) return;
        failed = true;
        attempts++;
        delay = error.message === "503" ? 3000 : 30000;
        if (snapshot) health();
        else if (error.message !== "503" || attempts > 3) {
          board.classList.remove("cy-pending");
          root.innerHTML = btn(
            "retry",
            t(
              "Intelligence unavailable. Retry connection",
              "Dados indisponíveis. Voltar a tentar",
            ),
            "",
            "cyWarn",
          );
          if (!fallback) {
            fallback = true;
            host.legacy();
          }
        }
      } finally {
        clearTimeout(timeout);
        abort.signal.removeEventListener("abort", stop);
        busy = false;
        refreshBtn.classList.remove("cySpin");
        schedule(delay);
      }
    }
    root.addEventListener("focusout", () => {
      if (pendingData && !dialog.open)
        setTimeout(() => {
          if (
            !dead &&
            pendingData &&
            !root.matches(":focus-within") &&
            !dialog.open
          ) {
            const apply = pendingData;
            pendingData = null;
            apply();
          }
        }, 100);
    });
    function visible() {
      if (!document.hidden) refresh();
    }
    document.addEventListener("visibilitychange", visible);
    refresh();
    return {
      dispose() {
        dead = true;
        clearTimeout(timer);
        abort.abort();
        document.removeEventListener("visibilitychange", visible);
        if (dialog.open) dialog.close();
      },
      get ready() {
        return !!snapshot;
      },
      get fallback() {
        return fallback;
      },
      refresh,
      update,
      key: keypress,
      restore,
      go,
    };
  };
})();
