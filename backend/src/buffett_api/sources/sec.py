"""SEC EDGAR client and parsers (13F holdings, Form 4 trades, XBRL facts).

EDGAR requires a User-Agent that identifies the requester (SEC_USER_AGENT) and allows
at most 10 requests/second; we stay well under that.
"""

import re
import threading
import time
import xml.etree.ElementTree as ET
from datetime import date

import httpx

from ..config import settings

DATA = "https://data.sec.gov"
ARCHIVES = "https://www.sec.gov/Archives/edgar/data"
_MIN_INTERVAL_S = 0.15  # ~6-7 requests/second
_lock = threading.Lock()
_last = 0.0


class SECError(RuntimeError):
    pass


def _client() -> httpx.Client:
    if not settings.sec_user_agent:
        raise SECError("SEC_USER_AGENT is not set (EDGAR requires a contact in the User-Agent)")
    return httpx.Client(
        headers={"User-Agent": f"buffett-indicator {settings.sec_user_agent}"},
        timeout=60,
        follow_redirects=True,
    )


def get(url: str) -> httpx.Response:
    global _last
    for attempt in range(4):
        with _lock:
            wait = _MIN_INTERVAL_S - (time.monotonic() - _last)
            if wait > 0:
                time.sleep(wait)
            _last = time.monotonic()
        with _client() as c:
            resp = c.get(url)
        if resp.status_code in (429, 503):
            time.sleep(2 * (attempt + 1))
            continue
        if resp.status_code != 200:
            raise SECError(f"EDGAR returned HTTP {resp.status_code} for {url}")
        return resp
    raise SECError(f"EDGAR rate-limited repeatedly for {url}")


def cik10(cik: int | str) -> str:
    return str(int(cik)).zfill(10)


# ---- Index data ------------------------------------------------------------------------

def submissions(cik: int | str) -> list[dict]:
    """All filings for a CIK (recent block plus older pages), newest first."""
    body = get(f"{DATA}/submissions/CIK{cik10(cik)}.json").json()
    blocks = [body["filings"]["recent"]]
    for f in body["filings"].get("files", []):
        blocks.append(get(f"{DATA}/submissions/{f['name']}").json())
    out: list[dict] = []
    for b in blocks:
        keys = ["accessionNumber", "filingDate", "reportDate", "form", "primaryDocument"]
        for row in zip(*(b.get(k, []) for k in keys), strict=False):
            out.append(dict(zip(keys, row, strict=True)))
    out.sort(key=lambda r: r["filingDate"], reverse=True)
    return out


def company_tickers() -> dict[str, int]:
    """Ticker -> CIK for all SEC registrants."""
    body = get("https://www.sec.gov/files/company_tickers.json").json()
    return {v["ticker"].upper(): int(v["cik_str"]) for v in body.values()}


def company_titles() -> dict[str, str]:
    """Ticker -> company name for all SEC registrants."""
    body = get("https://www.sec.gov/files/company_tickers.json").json()
    return {v["ticker"].upper(): v["title"] for v in body.values()}


def companyfacts(cik: int | str) -> dict:
    return get(f"{DATA}/api/xbrl/companyfacts/CIK{cik10(cik)}.json").json()


def filing_files(cik: int | str, accession: str) -> list[dict]:
    acc = accession.replace("-", "")
    body = get(f"{ARCHIVES}/{int(cik)}/{acc}/index.json").json()
    return body["directory"]["item"]


def filing_file(cik: int | str, accession: str, name: str) -> bytes:
    acc = accession.replace("-", "")
    return get(f"{ARCHIVES}/{int(cik)}/{acc}/{name}").content


# ---- Parsers -----------------------------------------------------------------------------

def _strip_ns(root: ET.Element) -> ET.Element:
    for el in root.iter():
        if isinstance(el.tag, str) and "}" in el.tag:
            el.tag = el.tag.split("}", 1)[1]
    return root


def _text(el: ET.Element | None, path: str, default: str = "") -> str:
    if el is None:
        return default
    found = el.find(path)
    return (found.text or "").strip() if found is not None and found.text else default


def parse_13f(xml: bytes, filing_date: str) -> list[dict]:
    """Information table rows. Values are converted to dollars (pre-2023 filings used $000s)."""
    root = _strip_ns(ET.fromstring(xml))
    in_thousands = filing_date < "2023-01-03"
    rows = []
    for t in root.iter("infoTable"):
        value = float(_text(t, "value", "0") or 0)
        rows.append({
            "issuer": _text(t, "nameOfIssuer"),
            "title": _text(t, "titleOfClass"),
            "cusip": _text(t, "cusip").upper(),
            "value": value * 1000 if in_thousands else value,
            "shares": float(_text(t, "shrsOrPrnAmt/sshPrnamt", "0") or 0),
            "share_type": _text(t, "shrsOrPrnAmt/sshPrnamtType"),
            "put_call": _text(t, "putCall"),
        })
    return rows


CODES = {
    "P": "Buy", "S": "Sell", "G": "Gift", "A": "Award", "M": "Option exercise",
    "F": "Tax withholding", "J": "Other", "C": "Conversion", "W": "Inheritance", "D": "Disposition to issuer",
}


def parse_form4(xml: bytes) -> dict:
    root = _strip_ns(ET.fromstring(xml))
    issuer = root.find("issuer")
    owners = []
    for o in root.iter("reportingOwner"):
        rel = o.find("reportingOwnerRelationship")
        owners.append({
            "cik": _text(o, "reportingOwnerId/rptOwnerCik"),
            "name": _text(o, "reportingOwnerId/rptOwnerName"),
            "director": _text(rel, "isDirector") in ("1", "true"),
            "officer": _text(rel, "isOfficer") in ("1", "true"),
            "officer_title": _text(rel, "officerTitle"),
            "ten_pct": _text(rel, "isTenPercentOwner") in ("1", "true"),
        })
    txns = []
    for t in root.iter("nonDerivativeTransaction"):
        code = _text(t, "transactionCoding/transactionCode")
        price = _text(t, "transactionAmounts/transactionPricePerShare/value")
        txns.append({
            "security": _text(t, "securityTitle/value"),
            "date": _text(t, "transactionDate/value")[:10],
            "code": code,
            "kind": CODES.get(code, code),
            "shares": float(_text(t, "transactionAmounts/transactionShares/value", "0") or 0),
            "price": float(price) if price else None,
            "acq_disp": _text(t, "transactionAmounts/transactionAcquiredDisposedCode/value"),
            "owned_after": float(
                _text(t, "postTransactionAmounts/sharesOwnedFollowingTransaction/value", "0") or 0
            ),
            "direct": _text(t, "ownershipNature/directOrIndirectOwnership/value"),
        })
    return {
        "issuer_cik": _text(issuer, "issuerCik"),
        "issuer_name": _text(issuer, "issuerName"),
        "issuer_symbol": _text(issuer, "issuerTradingSymbol").upper(),
        "owners": owners,
        "transactions": txns,
    }


_CTX_RE = re.compile(r"<(?:xbrli:)?context id=\"([^\"]+)\">(.*?)</(?:xbrli:)?context>", re.DOTALL)
_INSTANT_RE = re.compile(r"<(?:xbrli:)?instant>([^<]+)</(?:xbrli:)?instant>")
_LINKBASE_RE = re.compile(r"_(cal|def|lab|pre)\.xml$")


def instance_file(files: list[dict]) -> str | None:
    """The XBRL instance document among a filing's files (inline extracts end in _htm.xml)."""
    names = [
        f["name"] for f in files
        if f["name"].endswith(".xml") and not _LINKBASE_RE.search(f["name"])
        and f["name"] != "FilingSummary.xml" and not f["name"].startswith("R")
    ]
    return max(names, key=len) if names else None


def instance_values(xml_text: str, concepts: dict[str, re.Pattern], as_of: str) -> dict[str, float]:
    """Sum instant facts at `as_of` for each concept pattern across segment members.

    Uses the undimensioned (consolidated) fact when present; otherwise sums the facts
    whose only dimension is a business-segment axis (how Berkshire tags cash and T-bills).
    """
    contexts: dict[str, tuple[str | None, list[str]]] = {}
    for cid, body in _CTX_RE.findall(xml_text):
        inst = _INSTANT_RE.search(body)
        dims = re.findall(r'dimension="([^"]+)"', body)
        contexts[cid] = (inst.group(1) if inst else None, dims)
    out: dict[str, float] = {}
    fact_re = re.compile(r"<([\w-]+:[\w-]+)\b([^>]*?)>([^<]*)</\1>")
    totals: dict[str, float] = {}
    segments: dict[str, dict[str, float]] = {}
    for name, attrs, val in fact_re.findall(xml_text):
        key = next((k for k, pat in concepts.items() if pat.fullmatch(name)), None)
        if key is None:
            continue
        m = re.search(r'contextRef="([^"]+)"', attrs)
        if not m or m.group(1) not in contexts:
            continue
        inst, dims = contexts[m.group(1)]
        if inst != as_of:
            continue
        try:
            v = float(val)
        except ValueError:
            continue
        if not dims:
            totals[key] = v
        elif all(d.endswith(("ProductOrServiceAxis", "SegmentsAxis", "StatementBusinessSegmentsAxis"))
                 for d in dims):
            segments.setdefault(key, {})[m.group(1)] = v
    for key in concepts:
        if key in totals:
            out[key] = totals[key]
        elif key in segments:
            out[key] = sum(segments[key].values())
    return out


def parse_date(s: str) -> date:
    return date.fromisoformat(s[:10])
