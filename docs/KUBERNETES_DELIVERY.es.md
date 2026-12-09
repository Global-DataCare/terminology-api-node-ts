# Terminology Service

El portal usa este servicio para proponer códigos clínicos y mostrar sus etiquetas.

## Qué se entrega y quién hace cada paso

| Responsable | Acción |
| --- | --- |
| Responsable de la entrega | Entregar el ZIP de instalación y los archivos autorizados de terminología por separado. |
| Operador del servicio | Instalar el servicio, importar los catálogos y comunicar al equipo del portal la URL y el método de acceso. |
| Equipo del portal | Buscar desde el portal un código del catálogo entregado y comprobar su etiqueta. |

## 1. Elegir la dirección del servicio

| Dónde se ejecuta el servidor del portal | Dirección que recibe |
| --- | --- |
| Otra red, plataforma o clúster | `https://terminology.example.org`. El operador habilita un endpoint HTTPS accesible desde el servidor del portal. |
| Mismo clúster que el servicio | Por ejemplo, `http://terminology-service.terminology.svc:8080`. Aplicar la política TLS de la red interna. |

El portal llama al servicio mediante su servidor (BFF). El clúster del Gateway y la ubicación del peer de Fabric son independientes de esta conexión.

## Preparar el dominio HTTPS

1. El operador facilita el destino del balanceador. El equipo de DNS crea el registro en la zona que consulta el servidor del portal.
2. Elegir el registro según el destino recibido. Para `terminology.example.org`, estos son tres ejemplos independientes.

| Destino recibido | Tipo de registro | Valor de ejemplo |
| --- | --- | --- |
| Una IPv4 | A | `192.0.2.25` |
| Una IPv6 | AAAA | `2001:db8::25` |
| Un nombre de balanceador | CNAME | `ingress.example.net` |

3. Verificar DNS. Emitir el certificado para el mismo nombre, instalarlo en el punto de entrada y habilitar su renovación.
4. Una vez desplegado el servicio, verificar HTTPS desde la red del portal.

```bash
dig +short terminology.example.org A
curl -fsS https://terminology.example.org/health
```

Cambiar `A` por el tipo de registro elegido. La primera comprobación debe devolver el destino asignado. La segunda debe responder por HTTPS con un certificado válido.

<!-- pagebreak -->

## 2. Preparar la instalación

- **Paquete**
  Abrir la raíz del entregable Helm para Linux amd64. Comprobar `(cd images && sha256sum -c SHA256SUMS)` y el digest de `config/images-terminology-service.yaml`. Si se copia la imagen a otro registro, actualizar el digest al de destino.
- **Clúster**
  Comprobar `kubectl config current-context`. Crear el namespace `terminology` o usar el del release existente. Para una actualización de catálogo, guardar copia de PostgreSQL, del PVC y de la revisión Helm anterior.
- **PostgreSQL**
  Habilitar TLS y `pg_trgm`. Conceder a la aplicación permisos para crear tablas e índices. Configurar PVC persistente para catálogos y un PVC de entrada vacío.
- **Secret**
  Usar `config/terminology-service-secret.example.yaml`. Hacer coincidir el nombre con `api.secret`. Guardar el DSN, las credenciales y la clave persistente de mapeos en el gestor de secretos.
- **Instalación inicial**
  Indicar el namespace y los archivos de valores reales. Preparar los PVC con la API detenida.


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

## 3. Importar el catálogo entregado

- Conservar los avisos de licencia y atribución junto al lote. Consultar los
  [avisos de Terminology Service](TERMINOLOGY_NOTICES.md) antes de publicarlo.
- Descomprimir el lote aprobado y definir `CATALOG_DIR` con la ruta del directorio que contiene `catalogs/*.json` y `SHA256SUMS`. Revisar sistema, versión, idioma y licencia en el inventario.
- Ejecutar en la misma sesión Bash del paso anterior. Si el Job falla, revisar sus logs antes de habilitar la API.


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

## 4. Conectar el portal al servicio

| Configuración | Dónde | Valor |
| --- | --- | --- |
| URL base | BFF | URL HTTPS del paso 1 o `http://terminology-service.terminology.svc:8080` para los nombres de ejemplo |
| Token estático | Servicio y BFF | Token de producción por consumidor. Registrar en `TERMINOLOGY_STATIC_SERVICE_TOKENS_JSON` y guardar el valor correspondiente en el BFF |
| OIDC, si se usa | Servicio | Configurar `TERMINOLOGY_TRUSTED_OIDC_PROVIDERS_JSON` con las claves `iss`, `aud`, `jwksUri` (HTTPS), `clientIds` y `algorithms` |

- **BFF compatible**
  Configurar `PROFESSIONAL_TERMINOLOGY_BASE_URL` y, en modo estático, `PROFESSIONAL_TERMINOLOGY_SERVICE_TOKEN`. El BFF añade `Authorization: Bearer`. Guardar la credencial en el servidor.
- **API**
  `GET /v1/terminology/candidates` busca propuestas por texto y campo (`claim`). `GET /v1/terminology/labels` resuelve una etiqueta por sistema y código exactos.

## 5. Comprobar que funciona

- **Ejemplo**
  Fijar `TERM_URL` con la URL base. Cargar `TERM_TOKEN` desde el gestor de secretos. Ejecutar solo si el lote contiene LOINC 4548-4 en el perfil del ejemplo. Para otro lote, usar una combinación documentada en su inventario.


```bash
curl -fsS --get "$TERM_URL/v1/terminology/labels" \
  -H "Authorization: Bearer $TERM_TOKEN" \
  --data-urlencode 'system=http://loinc.org' --data-urlencode 'code=4548-4' \
  --data-urlencode 'language=es-ES' --data-urlencode 'fhirVersion=R4' \
  --data-urlencode 'sector=health-care' --data-urlencode 'jurisdiction=ES' \
  --data-urlencode 'resourceType=Observation' \
  --data-urlencode 'field=Observation.code'
```

- **Validación**
  Comprobar `/health`, una búsqueda de candidatos desde el portal, sistema y código correctos en la consulta exacta y el idioma real de la respuesta. Repetir la consulta exacta sin token y comprobar el rechazo.
- **Evidencia**
  Guardar digest, versión e idioma del lote, hashes, Job completado y resultado autenticado del BFF. Validar en el entorno de pruebas antes de producción.
