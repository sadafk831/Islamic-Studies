"""IslamicStudies usage analytics endpoint (AWS Lambda, Python 3.13, function URL).

POST text/plain JSON:
  {"a":"hit", ...}            one row per page visit, upserted as the visit goes on
  {"a":"report","key":"..."}  returns all rows if sha256(key) matches REPORT_HASH

Env: TABLE (DynamoDB table, partition key "v" string), REPORT_HASH (sha256 hex of the passcode).
Stores no IP address. Rows expire after about 13 months (DynamoDB TTL on "ttl").
"""
import hashlib
import hmac
import json
import os
import re
import time

import boto3
from botocore.exceptions import ClientError

TABLE = boto3.resource("dynamodb").Table(os.environ["TABLE"])
REPORT_HASH = os.environ.get("REPORT_HASH", "")
KEEP_SECONDS = 400 * 24 * 3600
MAX_SECS = 6 * 3600

FIELDS = {  # body key -> (stored name, max length)
    "d": ("device", 24), "n": ("name", 30), "p": ("page", 60), "lv": ("level", 4),
    "k": ("kind", 10), "ti": ("title", 80), "tz": ("tz", 40), "lang": ("lang", 12),
    "dev": ("devtype", 10), "sw": ("screen", 12),
}


def resp(code, body):
    return {"statusCode": code, "headers": {"Content-Type": "application/json"}, "body": json.dumps(body)}


def clean(v, n):
    return re.sub(r"[\x00-\x1f<>]", "", str(v or ""))[:n].strip()


def hit(b):
    vid = clean(b.get("v"), 24)
    if not re.fullmatch(r"[0-9a-f]{8,24}", vid):
        return resp(400, {"ok": False})
    try:
        secs = max(0, min(MAX_SECS, int(b.get("s", 0))))
    except (TypeError, ValueError):
        secs = 0
    now = int(time.time())
    names, values, sets = {}, {":now": now, ":s": secs, ":ttl": now + KEEP_SECONDS}, []
    for i, (k, (col, n)) in enumerate(FIELDS.items()):
        val = clean(b.get(k), n)
        if val:
            names[f"#f{i}"] = col
            values[f":f{i}"] = val
            sets.append(f"#f{i} = if_not_exists(#f{i}, :f{i})")
    sets += ["started = if_not_exists(started, :now)", "last_seen = :now", "secs = :s", "#ttl = :ttl"]
    names["#ttl"] = "ttl"
    try:
        TABLE.update_item(
            Key={"v": vid},
            UpdateExpression="SET " + ", ".join(sets),
            ConditionExpression="attribute_not_exists(secs) OR secs <= :s",
            ExpressionAttributeNames=names,
            ExpressionAttributeValues=values,
        )
    except ClientError as e:
        if e.response["Error"]["Code"] != "ConditionalCheckFailedException":
            raise
    return resp(200, {"ok": True})


def report(b):
    key = str(b.get("key", ""))
    if not REPORT_HASH or not hmac.compare_digest(hashlib.sha256(key.encode()).hexdigest(), REPORT_HASH):
        time.sleep(1)
        return resp(403, {"ok": False, "error": "wrong passcode"})
    rows, kw = [], {}
    while True:
        page = TABLE.scan(**kw)
        rows += page.get("Items", [])
        if "LastEvaluatedKey" not in page:
            break
        kw["ExclusiveStartKey"] = page["LastEvaluatedKey"]
    for r in rows:
        for k, v in list(r.items()):
            if not isinstance(v, str):
                r[k] = int(v)
        r.pop("ttl", None)
    return resp(200, {"ok": True, "rows": rows})


def lambda_handler(event, context):
    if event.get("requestContext", {}).get("http", {}).get("method") != "POST":
        return resp(405, {"ok": False})
    raw = event.get("body") or ""
    if event.get("isBase64Encoded"):
        import base64
        raw = base64.b64decode(raw).decode("utf-8", "replace")
    if len(raw) > 4000:
        return resp(413, {"ok": False})
    try:
        b = json.loads(raw)
    except ValueError:
        return resp(400, {"ok": False})
    if b.get("a") == "hit":
        return hit(b)
    if b.get("a") == "report":
        return report(b)
    return resp(400, {"ok": False})
