# Cyber intelligence

Run `python3 serve.py` from the extracted Vigia directory with Python 3.10+, curl and internet access. Open [Cyber](http://127.0.0.1:3000/#cyber). The standalone HTML cannot collect public evidence. Never expose the working directory through a generic file server.

## Review a change

1. **What changed** compares two CISA releases. Select **New ransomware links** to see vulnerabilities whose documented use changed to Known. Open an entry to compare the original wording, dates, source identity and required action. A change to the catalog can concern an older vulnerability.
2. **Follow evidence** stores a record, domain, organization, vendor or product as an exact match. Add your dependent service and its region if useful. These are your labels. Only your own checks can establish whether a service is affected. Legacy keyword watches remain available, including matching articles.
3. **Queue for review** records a verification task. Review the vendor advisory, establish version applicability, document controls and record your decision. **Investigate** preserves your reasoning in this browser. Save two investigations to compare sources and record whether the evidence is related, separate or unclear. Each source retains its own record. No automatic incident merge occurs.
4. **Add to Vigia case** attaches a public reference to the current case. It does not publish private investigation notes or change a medical service's availability. Reopen that evidence from Cases. If a listing disappears, a saved note can outlive it.
5. Use **Copy link** to share a public evidence identifier with someone who has access to the same application. Saved watches and decisions are local to the browser and origin. The public data request has no watch terms, service names or notes. Anyone with access to the same browser profile can see local data. Avoid sensitive information. Simultaneous edits in two tabs can overwrite each other.

## What the numbers mean

- **Overview** prioritizes dependent service matches, other watches, newly documented ransomware use, catalog revisions, observed revisions, additions and upward EPSS movements. The three catalog counts overlap. A changed association is one of the revisions. The list shows source dates, not the dates of unknown attacks.
- **Incidents** separates Washington Attorney General notifications, verified Have I Been Pwned records and SEC disclosures. Counts refer to Washington residents or accounts in a breach record. They can overlap. Never add them together as a victim total. A linked SEC amendment requires exactly one original for the same issuer, item and reporting period. A disclosure can be much later than the event.
- **Changes** compares the current KEV release with the latest archived release at or before the 30-day cutoff. FIRST EPSS is the estimated probability of observing exploitation somewhere in the next 30 days. The two score dates are usually seven days apart. A movement of ten percentage points qualifies for review. US federal deadlines do not establish a European compliance deadline. Microsoft enrichment is limited to the latest monthly document.
- **Portugal & Europe** uses public European briefs, CERT-EU advisories and European domain suffixes. The Portugal filter looks for Portuguese mentions in briefs and .pt domains. This is a sample. It cannot establish the location of a victim or exhaust national incidents.
- **Activity** shows the SANS Internet Storm Center daily network series. Hover, tap or use the arrow keys to inspect a day. Choose packets, source IPs or destination IPs. The current day is partial. These observations cannot establish successful intrusions, a local risk level or the number of people involved. The optional Radar series covers Cloudflare layer 7 activity and retains its own units.
- **Reports** retains the publisher timeline and links. Source language and legal names remain intact. The new workspace has English and European Portuguese controls. Existing article tools and the host shell retain their original wording.
- **Export** downloads all matching public records across pages, provenance and source health. The overview includes watched and changed evidence plus activity. Selection can reveal what interests you. Only **Export local notes** includes private review or investigation notes. Keep that file private.

## Acquisition and operations

The server runs one collector per cache. The writer acquires an OS lock. Stop the server before running `python3 -B scripts/cyber/collect.py --once`. Keep `.tmp/cyber` across restarts. It contains per-source state, local comparison history and an atomic normalized snapshot. It is excluded from the ZIP and from the public file list. The read-only endpoint `/backend/api/cyber` serves only that snapshot, supports gzip and conditional GET, and returns 503 with Retry-After during first acquisition. When a provider fails, its prior success remains visible with acquisition status. Failed requests back off independently. A received feed can contain old publications. Compare the source date, last attempt and successful receipt. A missing record can reflect the provider's rolling publication window. Retired HIBP records are excluded on the next successful retrieval.

The browser checks for server updates each minute while visible and on return. Refresh requests the latest available snapshot and publisher feeds. It does not force the outside providers to republish. CISA and ISC normally refresh every 30 minutes. SEC refreshes every two hours. HIBP and CERT-EU advisories refresh every three hours. EPSS and Microsoft refresh every six hours. Briefs and the archived baseline refresh daily.

Set `VIGIA_CIKS` to a comma-separated list of up to 40 issuer identifiers and `SEC_USER_AGENT` to an appropriate organization and contact for production access. The default issuer sample is small. Optional `CLOUDFLARE_RADAR_TOKEN` belongs on the server only. No private hospital, network, insurance, partner or authenticated inventory feeds are included. Local assessments are separate from shared Operations rooms.

## Attribution and use

Review the applicable provider licenses before redistributing data or using it commercially. The sources include [CISA KEV](https://www.cisa.gov/known-exploited-vulnerabilities-catalog), [FIRST EPSS](https://www.first.org/epss/) by Empirical Security, [Microsoft MSRC](https://msrc.microsoft.com/), [Washington](https://data.wa.gov/), [SEC EDGAR](https://www.sec.gov/edgar/search/), [CERT-EU](https://cert.europa.eu/), [Have I Been Pwned](https://haveibeenpwned.com/) under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), and [SANS ISC](https://isc.sans.edu/) under CC BY-NC-SA. Vigia filters, normalizes, sorts and compares public metadata. ISC's noncommercial condition matters for a commercial launch. No leaked credentials, personal breach queries or raw provider caches are distributed in this release.

## Verification

Run the offline regressions with `python -m pytest -q tests`. Run `python tests/cyber_live.py` against the server after collection for browser, storage, outage, freshness and navigation checks using actual provider data. Set `VIGIA_CHROME` to the Chromium executable if needed. Run `python tests/live_check.py` for current-data checks in the other workspaces.
