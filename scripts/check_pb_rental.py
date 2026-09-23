import urllib.request, json
from collections import Counter

cred = json.load(open("/home/ubuntu/ServiceOps/.pb_app_cred"))
body = json.dumps({"identity": cred["identity"], "password": cred["password"]}).encode()

def post_json(url, payload):
    req = urllib.request.Request(url, data=json.dumps(payload).encode(), headers={"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req))

def get_json(url, token=None):
    headers = {}
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url, headers=headers)
    return json.load(urllib.request.urlopen(req))

tok = post_json("http://127.0.0.1:8090/api/collections/users/auth-with-password", cred)["token"]
rec = get_json("http://127.0.0.1:8090/api/collections/branch_databases/records/a1miaja0bn7966r", tok)
data = rec.get("data", {})
plans = data.get("servicePlans", [])
units = data.get("units", [])

print("updated_at :", rec.get("updated_at"))
print("units total:", len(units))
print("plans total:", len(plans))

rent_plans = [p for p in plans if "rental" in (p.get("customerName") or "").lower()]
rent_units = [u for u in units if u.get("customerId") == "cust-rental"]
print("rental plans:", len(rent_plans), "| by-month:", dict(Counter((p.get("plannedDate") or "")[:7] for p in rent_plans)))
print("rental units:", len(rent_units))

sept = [p for p in rent_plans if (p.get("plannedDate") or "").startswith("2026-09")]
print("rental plans SEPT:", len(sept))
for p in sept[:15]:
    print("  ", p.get("serial"), p.get("job"), p.get("plannedDate"), p.get("status"), "| loc:", p.get("location"))