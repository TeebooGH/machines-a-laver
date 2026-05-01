import http.client
import json
import os
import ssl
from typing import Any

from flask import Flask, Response, jsonify

API_HOST = "api.touchnpay.fr"
API_ENDPOINT = "/public/{id}"
VERIFY_SSL = os.environ.get("TNP_VERIFY_SSL", "1") != "0"

app = Flask(__name__)


def _fetch_data(building_id: str) -> list[dict[str, Any]]:
    context = (
        ssl.create_default_context() if VERIFY_SSL else ssl._create_unverified_context()
    )
    conn = http.client.HTTPSConnection(API_HOST, context=context)
    conn.request("GET", API_ENDPOINT.format(id=building_id))
    response = conn.getresponse()
    if response.status != 200:
        raise RuntimeError(f"Upstream error: {response.status} {response.reason}")
    data = response.read()
    return json.loads(data)


@app.get("/api/public/<building_id>")
def public_proxy(building_id: str) -> Response:
    try:
        payload = _fetch_data(building_id)
        response = jsonify(payload)
        response.headers["Access-Control-Allow-Origin"] = "*"
        return response
    except Exception as exc:
        response = jsonify({"error": str(exc)})
        response.status_code = 502
        response.headers["Access-Control-Allow-Origin"] = "*"
        return response


@app.get("/health")
def health() -> Response:
    return jsonify({"status": "ok"})


if __name__ == "__main__":
    app.run(host="0.0.0.0", port=8000, debug=True)
