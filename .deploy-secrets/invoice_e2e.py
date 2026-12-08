import os, subprocess, json, time, secrets, urllib.request, http.cookiejar

os.chdir("/opt/ritual-shop")
user_id = "cmxdangpl000001p5f7tb1m89"
cp_id = "7d55bd8e-f240-11f1-0a80-22e000d046b2"
env = {}
for line in open(".env"):
    line = line.strip()
    if not line or line.startswith("#") or "=" not in line:
        continue
    k, v = line.split("=", 1)
    env[k] = v.strip().strip('"')

admin_email = env["ADMIN_EMAIL"]
admin_password = env["ADMIN_PASSWORD"]

subprocess.run(
    [
        "docker",
        "compose",
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "ritual",
        "-d",
        "ritual",
        "-c",
        f'DELETE FROM "Order" WHERE "customerId"=\'{user_id}\';',
    ],
    check=False,
)

ts = str(int(time.time()))
o1 = f"test-inv-1-{ts}"
o2 = f"test-inv-2-{ts}"
oid1 = "c" + secrets.token_hex(12)
oid2 = "c" + secrets.token_hex(12)
ii1 = "c" + secrets.token_hex(12)
ii2 = "c" + secrets.token_hex(12)
print("OID1", oid1, "OID2", oid2)

sql = f"""
INSERT INTO "Order" (id, number, "orderNumber", "orderStatus", "customerId", "customerEmail", "customerName", "includedInInvoice", "createdAt", "updatedAt")
VALUES
  ('{oid1}', '{o1}', '{o1}', 'ACCEPTED', '{user_id}', 'invoice-test@ritual.local', 'Invoice Test', false, NOW(), NOW()),
  ('{oid2}', '{o2}', '{o2}', 'ACCEPTED', '{user_id}', 'invoice-test@ritual.local', 'Invoice Test', false, NOW(), NOW());
INSERT INTO "OrderItem" (id, "orderId", "templateId", "sizeId", "skuCode", "templateCode", "templateLabel", "templateFullTitle", "approveNeeded", "retouchNeeded", "approvalStage", approved, "createdAt", "updatedAt")
VALUES
  ('{ii1}', '{oid1}', 3, 2, '20001', 'F2', 'Ф2', 'Вертикальный овал Ф2', false, false, 'NOT_STARTED', false, NOW(), NOW()),
  ('{ii2}', '{oid2}', 3, 2, '20001', 'F2', 'Ф2', 'Вертикальный овал Ф2', false, false, 'NOT_STARTED', false, NOW(), NOW());
SELECT id, "orderNumber", "includedInInvoice" FROM "Order" WHERE "customerId"='{user_id}';
"""
r = subprocess.run(
    [
        "docker",
        "compose",
        "exec",
        "-T",
        "db",
        "psql",
        "-U",
        "ritual",
        "-d",
        "ritual",
        "-v",
        "ON_ERROR_STOP=1",
    ],
    input=sql,
    capture_output=True,
    text=True,
)
print(r.stdout)
print(r.stderr)
if r.returncode != 0:
    raise SystemExit(r.returncode)

cj = http.cookiejar.CookieJar()
opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(cj))


def call(method, path, body=None):
    data = None
    headers = {}
    if body is not None:
        data = json.dumps(body).encode()
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(
        "https://ritual.alejandrogroup.org" + path,
        data=data,
        headers=headers,
        method=method,
    )
    try:
        with opener.open(req, timeout=90) as resp:
            raw = resp.read().decode()
            return resp.status, json.loads(raw) if raw else None
    except urllib.error.HTTPError as e:
        raw = e.read().decode()
        try:
            payload = json.loads(raw)
        except Exception:
            payload = {"raw": raw}
        return e.code, payload


def dbq(q):
    r = subprocess.run(
        [
            "docker",
            "compose",
            "exec",
            "-T",
            "db",
            "psql",
            "-U",
            "ritual",
            "-d",
            "ritual",
            "-c",
            q,
        ],
        capture_output=True,
        text=True,
    )
    print(r.stdout)
    if r.stderr:
        print(r.stderr)


code, login = call(
    "POST",
    "/api/admin/auth/login",
    {"email": admin_email, "password": admin_password},
)
print("login", code, login)

code, created = call(
    "POST",
    "/api/moy-sklad/invoiceout",
    {
        "counterpartyId": cp_id,
        "orderIds": [oid1],
        "invoiceDescription": f"Orders: {o1}",
        "positions": [
            {
                "sku": "20001",
                "qty": 1,
                "priceMinor": 160000,
                "orderId": oid1,
                "orderNumber": o1,
                "description": f"Order {o1}",
                "label": f"Order {o1}",
            }
        ],
    },
)
print("CREATE", code)
print(
    created
    if not isinstance(created, dict)
    else {k: created.get(k) for k in ("id", "name", "sum", "message", "error", "statusCode")}
)
inv = (created or {}).get("id") if isinstance(created, dict) else None
assert inv, created
dbq(
    f'SELECT "orderNumber", "includedInInvoice", "invoiceId", "invoicePositionIds" FROM "Order" WHERE id=\'{oid1}\';'
)

code, added = call(
    "POST",
    f"/api/moy-sklad/invoiceout/{inv}/add-orders",
    {
        "orderIds": [oid2],
        "positions": [
            {
                "sku": "20001",
                "qty": 1,
                "priceMinor": 160000,
                "orderId": oid2,
                "orderNumber": o2,
                "description": f"Order {o2}",
                "label": f"Order {o2}",
            }
        ],
    },
)
print("ADD", code)
print(
    added
    if not isinstance(added, dict)
    else {k: added.get(k) for k in ("id", "name", "status", "totalMinor", "message", "error")}
)
dbq(
    f'SELECT "orderNumber", "includedInInvoice", "invoiceId", "invoicePositionIds" FROM "Order" WHERE "customerId"=\'{user_id}\' ORDER BY "orderNumber";'
)

code, detail = call("GET", f"/api/moy-sklad/invoiceout/{inv}/detail")
print(
    "DETAIL",
    code,
    detail.get("status") if isinstance(detail, dict) else detail,
    detail.get("totalMinor") if isinstance(detail, dict) else None,
)
if isinstance(detail, dict):
    print(" orders", [o.get("orderNumber") for o in detail.get("orders", [])])
    print(
        " positions",
        [(p.get("id"), p.get("description"), p.get("orderId")) for p in detail.get("positions", [])],
    )

code, removed = call(
    "POST",
    f"/api/moy-sklad/invoiceout/{inv}/remove-orders",
    {"orderIds": [oid1]},
)
print("REMOVE", code)
print(
    removed
    if not isinstance(removed, dict)
    else {k: removed.get(k) for k in ("id", "name", "status", "totalMinor", "message", "error")}
)
dbq(
    f'SELECT "orderNumber", "includedInInvoice", ("invoiceId" IS NOT NULL) AS has_inv, "invoicePositionIds" FROM "Order" WHERE "customerId"=\'{user_id}\' ORDER BY "orderNumber";'
)

code, detail2 = call("GET", f"/api/moy-sklad/invoiceout/{inv}/detail")
print(
    "DETAIL_AFTER_REMOVE",
    code,
    detail2.get("status") if isinstance(detail2, dict) else detail2,
    detail2.get("totalMinor") if isinstance(detail2, dict) else None,
)
if isinstance(detail2, dict):
    print(" orders", [o.get("orderNumber") for o in detail2.get("orders", [])])

code, pub = call(
    "GET",
    f"/api/moy-sklad/orders/{oid2}/invoice-publication-url?templateId=dae3ba0e-2d11-11ed-a261-0242ac120002",
)
print("PUB", code, pub)
print("DONE", inv, oid1, oid2)
