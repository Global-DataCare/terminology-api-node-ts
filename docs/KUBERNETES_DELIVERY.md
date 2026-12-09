# Terminology Service

The portal uses this service to suggest clinical codes and display their labels.

## What to provide and who does each step

| Owner | Action |
| --- | --- |
| Delivery owner | Provide the installation ZIP and the approved terminology files separately. |
| Service operator | Install the service, import the catalogs and give the portal team the URL and the access method. |
| Portal team | Search for a code from the supplied catalog in the portal and verify its label. |

## 1. Choose the service address

| Where the portal server runs | Address to provide |
| --- | --- |
| Another network, platform or cluster | `https://terminology.example.org`. The operator provides an HTTPS endpoint reachable from the portal server. |
| Same cluster as the service | For example, `http://terminology-service.terminology.svc:8080`. Follow the internal network’s TLS policy. |

The portal calls the service through its backend (BFF). The Gateway cluster and the location of the Fabric peer are independent of this connection.

## Set up the HTTPS hostname

1. The operator provides the load balancer target. The DNS team creates the record in the zone that the portal server uses.
2. Choose the record based on the supplied target. These are three independent examples for `terminology.example.org`.

| Supplied target | Record type | Example value |
| --- | --- | --- |
| An IPv4 address | A | `192.0.2.25` |
| An IPv6 address | AAAA | `2001:db8::25` |
| A load balancer hostname | CNAME | `ingress.example.net` |

3. Verify DNS. Issue the certificate for the same hostname, attach it to the entry point and enable renewal.
4. Once the service is running, check HTTPS from the portal network.

```bash
dig +short terminology.example.org A
curl -fsS https://terminology.example.org/health
```

Replace `A` with the chosen record type. The first check should return the assigned target. The second should receive an HTTPS response with a valid certificate.

<!-- pagebreak -->

## 2. Prepare the installation

- **Package**
  Open the Linux amd64 Helm delivery directory. Verify `(cd images && sha256sum -c SHA256SUMS)` and the digest in `config/images-terminology-service.yaml`. If the image is copied to another registry, set the destination digest.
- **Cluster**
  Check `kubectl config current-context`. Create namespace `terminology` or use the existing release namespace. Before updating catalogs, back up PostgreSQL and the persistent catalog volume and record the previous Helm revision.
- **PostgreSQL**
  Enable TLS and `pg_trgm`. Grant the application permission to create tables and indexes. Provide persistent catalog storage and an empty import volume.
- **Secret**
  Use `config/terminology-service-secret.example.yaml`. Match `api.secret`. Store the DSN, credentials and persistent mapping key in the secret manager.
- **First installation**
  Set the namespace and actual values files. Provision the volumes with the API stopped.


```bash
set -euo pipefail
RELEASE=terminology-service
NS=terminology
CHART=./charts/terminology-service
VALUES=./config/terminology-service-values.yaml
IMAGE=./config/images-terminology-service.yaml
helm lint "$CHART" -f "$VALUES" -f "$IMAGE"
helm upgrade --install "$RELEASE" "$CHART" -n "$NS" \
  -f "$VALUES" -f "$IMAGE" --set api.enabled=false
```

## 3. Import the supplied catalog

- Keep the licence and attribution notices with the batch. See the
  [Terminology Service notices](TERMINOLOGY_NOTICES.md) before publishing it.
- Extract the approved batch. Set `CATALOG_DIR` to the directory containing `catalogs/*.json` and `SHA256SUMS`. Check the inventory for system, version, language and licence.
- Run in the same Bash session as the previous step. If the Job fails, review its logs before enabling the API.


```bash
set -euo pipefail
helm template "$RELEASE" "$CHART" -n "$NS" -f "$VALUES" -f "$IMAGE" \
  --set uploader.enabled=true --show-only templates/uploader.yaml |
  kubectl -n "$NS" create -f -
POD="$RELEASE-carga"
kubectl -n "$NS" wait --for=condition=Ready "pod/$POD" --timeout=180s
kubectl -n "$NS" cp "$CATALOG_DIR/." "$POD:/imports"
kubectl -n "$NS" exec "$POD" -- sh -ec 'cd /imports && sha256sum -c SHA256SUMS'
kubectl -n "$NS" delete pod "$POD" --wait=true
JOB=$(helm template "$RELEASE" "$CHART" -n "$NS" -f "$VALUES" -f "$IMAGE" \
  --set importJob.enabled=true --show-only templates/import-job.yaml |
  kubectl -n "$NS" create -f - -o name)
kubectl -n "$NS" wait --for=condition=Complete "$JOB" --timeout=1200s
kubectl -n "$NS" logs "$JOB"
helm upgrade "$RELEASE" "$CHART" -n "$NS" \
  -f "$VALUES" -f "$IMAGE" --set api.enabled=true --wait --timeout 15m
kubectl -n "$NS" rollout status "deployment/$RELEASE"
```

<!-- pagebreak -->

## 4. Connect the portal to the service

| Setting | Where | Value |
| --- | --- | --- |
| Base URL | BFF | HTTPS URL from step 1 or `http://terminology-service.terminology.svc:8080` for the example names |
| Static token | Service and BFF | One production token per consumer. Register in `TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON` and store the corresponding value in the BFF |
| OIDC, if used | Service | Set `TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON` with `iss`, `aud`, `jwksUri` (HTTPS), `clientIds` and `algorithms` |

- **Compatible BFF**
  Set `PROFESSIONAL_TERMINOLOGY_BASE_URL` and, in static mode, `PROFESSIONAL_TERMINOLOGY_SERVICE_TOKEN`. The BFF sends `Authorization: Bearer`. Keep the credential on the server.
- **API**
  `GET /v1/terminology/candidates` searches by text and coding field (`claim`). `GET /v1/terminology/labels` resolves a label for a specific system and code.

## 5. Verify that it works

- **Example**
  Set `TERM_URL` to the base URL. Load `TERM_TOKEN` from the secret manager. Run if the batch includes LOINC 4548-4 for the example profile. For another batch, select a documented combination from its inventory.


```bash
curl -fsS --get "$TERM_URL/v1/terminology/labels" \
  -H "Authorization: Bearer $TERM_TOKEN" \
  --data-urlencode 'system=http://loinc.org' --data-urlencode 'code=4548-4' \
  --data-urlencode 'language=es-ES' --data-urlencode 'fhirVersion=R4' \
  --data-urlencode 'sector=health-care' --data-urlencode 'jurisdiction=ES' \
  --data-urlencode 'resourceType=Observation' \
  --data-urlencode 'field=Observation.code'
```

- **Checks**
  Verify `/health`, a candidate search from the portal, the correct system and code in the exact lookup, and the actual response language. Repeat the exact lookup without a token and confirm rejection.
- **Evidence**
  Record the image digest, batch version and language, hashes, completed Job and authenticated BFF result. Validate in the test environment before production.
