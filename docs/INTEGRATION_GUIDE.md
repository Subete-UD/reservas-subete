# Guía de integración del Grupo C

Para la sesión con servicios desplegados, consulta la [matriz de verificación de N25](progress/26-n25-integracion-gateway.md) con los permisos, fixtures y evidencias que requiere cada caso.

Los ejemplos de TypeScript usan imports relativos a `apps/reservas-mid/src/`. Las fábricas que terminan en `FromEnv` leen `process.env` por defecto. Carga la configuración antes de llamarlas, como hacen los puntos de entrada con `dotenv`.

## Requisitos confirmados y acuerdos provisionales

| Confirmado por el enunciado | Implementación o acuerdo pendiente |
| --- | --- |
| Toda comunicación interna entre servicios independientes pasa por el gateway, incluido el acceso del MID a su propio CRUD. El gateway emite y valida tokens, controla los scopes y agrega la cabecera interna. Los servicios protegen las rutas de negocio y mantienen `GET /health` accesible. | Confirmar el origen del gateway, el contrato de tokens y el nombre definitivo de la cabecera. El liderazgo y el reparto de la implementación del gateway corresponden a un acuerdo del clúster. |
| El MID consume `GET /rutas/{id}` con `rutas:leer` y `PATCH /rutas/{id}/cupos` con `rutas:escribir`, ambos del CRUD de Rutas. Consume `GET /perfiles/{id}/puntaje` del MID de Reputación con `perfiles:leer`. GeoJSON usa longitud, latitud. | Los esquemas locales siguen las secciones 4.1 y 5.2. Se deben contrastar con los OpenAPI definitivos de Rutas y Reputación, especialmente la respuesta de PATCH y la semántica de varios cupos. |
| El MID consume una API de terceros con timeout, reintentos limitados, caché y degradación declarada. | El Grupo C eligió Open-Meteo y lo consulta directamente. El cliente está disponible. La integración de `GET /reservas/{id}/clima` queda pendiente. |

La guía toma como referencia el [enunciado general](GENERAL_REQUIREMENTS.md), los [requisitos de Súbete](REQUIREMENTS.md) y el [plan de desarrollo](DEVELOPMENT_PLAN.md).

## Middleware de seguridad

El middleware está en `src/middlewares/gateway.middleware.ts` de [reservas-crud](../apps/reservas-crud/src/middlewares/gateway.middleware.ts) y [reservas-mid](../apps/reservas-mid/src/middlewares/gateway.middleware.ts). Ambos archivos exportan `gatewayMiddleware: RequestHandler`, que recibe `req`, `res` y `next` de Express. Lee `GATEWAY_INTERNAL_SECRET` en cada solicitud y compara la cabecera provisional `x-gateway-secret` en UTF-8 con `timingSafeEqual` después de comprobar la longitud. Una coincidencia llama a `next()`.

| Condición, en orden de evaluación | Resultado |
| --- | --- |
| Cabecera ausente | 401, `cabecera_gateway_ausente` |
| Cabecera presente y secreto del servidor ausente o en blanco | 503, `servicio_no_disponible` |
| Cabecera presente con longitud o valor incorrectos | 403, `cabecera_gateway_invalida` |

Las respuestas de error tienen `codigo`, `mensaje` y `detalle: {}`. La cabecera se usa en las llamadas del gateway hacia Reservas. El middleware no registra el secreto. Ambas aplicaciones ya lo montan entre `GET /health` y el procesamiento de JSON. Las futuras rutas protegidas se registran después de ese punto. El middleware es síncrono y no usa caché ni reintentos.

```ts
import express from "express";
import { gatewayMiddleware } from "./middlewares/gateway.middleware";

const app = express();
app.get("/health", (_req, res) => {
  res.status(200).json({ service: "reservas-mid", status: "OK" });
});
app.use(gatewayMiddleware);
app.use(express.json());
```

## Cliente HTTP del gateway

[gateway.client.ts](../apps/reservas-mid/src/clients/gateway.client.ts) centraliza las solicitudes salientes al gateway y obtiene tokens mediante Client Credentials.

| Exportación | Firma o propiedades |
| --- | --- |
| `createGatewayClient` | `createGatewayClient(options: GatewayOptions)` devuelve un objeto con `request` y `requestWithStatus`. |
| `createGatewayClientFromEnv` | `createGatewayClientFromEnv(env: NodeJS.ProcessEnv = process.env)` devuelve el mismo tipo de cliente. |
| `GatewayError` | Clase con `status: number`, `stage: "token" \| "request"`, `codigo?: string`, `mensaje?: string` y `detalle?: Record<string, unknown>`. |

El método devuelto tiene la firma `request<T = unknown>(request: GatewayRequest): Promise<T>`. Recibe `method` (`GET`, `HEAD`, `OPTIONS`, `POST`, `PUT`, `PATCH` o `DELETE`), `path: string`, `params?: Record<string, string \| number \| boolean>` y `data?: unknown`. Devuelve el cuerpo de Axios. `requestWithStatus` devuelve además el estado HTTP en `{status, data}`. El parámetro genérico expresa el tipo esperado y la validación en tiempo de ejecución queda en los clientes específicos.

`GatewayOptions` y `GatewayRequest` son tipos internos. Las opciones de la fábrica son `url`, `tokenPath`, `clientId` y `clientSecret` de tipo `string`, `timeoutMs` y `readRetries` de tipo `number`, y un `tokenContract` opcional. Este último permite configurar `encode(clientId: string, clientSecret: string): { body: string; contentType: string }` y `decode(body: unknown): { accessToken: string; expiresInSeconds: number }`. La solicitud de tokens se hace por POST.

| Variable | Uso y valor inicial |
| --- | --- |
| `GATEWAY_URL` | Obligatoria. Origen HTTP(S) sin ruta base, consulta, fragmento ni credenciales. |
| `GATEWAY_CLIENT_ID`, `GATEWAY_CLIENT_SECRET` | Obligatorios. Identidad y secreto Client Credentials. |
| `GATEWAY_TOKEN_PATH` | Ruta provisional, `/token` por defecto. |
| `GATEWAY_TOKEN_FORMAT` | `form` por defecto o `json`. Ambas opciones envían `grant_type`, `client_id` y `client_secret` y esperan `access_token` y `expires_in` en segundos. |
| `GATEWAY_TIMEOUT_MS` | 3000 ms por defecto, por intento. Admite enteros de 1 a 2147483647. |
| `GATEWAY_READ_RETRIES` | 1 por defecto. Máximo configurable de 0 a 3 reintentos adicionales por 503 para lecturas seguras. |

Las operaciones usan `Authorization: Bearer`. El cliente solo acepta rutas con raíz en el origen configurado, desactiva las redirecciones y los proxies de entorno, y omite `GATEWAY_INTERNAL_SECRET` de sus solicitudes. La ruta y el cuerpo del token son provisionales hasta cerrar el contrato con el clúster.

Cada instancia guarda solo el token en memoria. Las primeras solicitudes concurrentes comparten su obtención. El vencimiento efectivo se adelanta el menor valor entre 5 segundos y el 10 % de la vigencia. Un 401 invalida el token en caché si coincide con el que falló. Solo `GET`, `HEAD` y `OPTIONS` pueden renovar y repetir una vez ante 401 y reintentar por 503. Las lecturas concurrentes que reciben 401 para el mismo token comparten la renovación. Las escrituras se envían una sola vez. El POST de autenticación tampoco se repite automáticamente. El timeout se aplica por intento y el cliente carece de un plazo global para toda la secuencia.

Los errores de configuración o rutas inválidas generan un `Error`. Las respuestas HTTP de error conservan su estado en `GatewayError`. Los fallos de transporte, el timeout y las redirecciones bloqueadas se traducen a 503. Un fallo al obtener o interpretar el token tiene etapa `token`. Para un error de operación 4xx distinto de 401 y 403 o un 503, `codigo`, `mensaje` y `detalle` solo se conservan si el cuerpo cumple el esquema y pasa los filtros de tamaño y contenido sensible. Usa `error.mensaje` para el mensaje de negocio y `error.message` para el mensaje genérico.

### Compartir una instancia

Crea el gateway una vez por configuración del MID e inyéctalo en los clientes específicos. Ambos usan el mismo almacén de tokens por medio de `GatewayTransport`, exportado por [gateway-resource.ts](../apps/reservas-mid/src/clients/gateway-resource.ts). Crear instancias separadas crea cachés y renovaciones independientes.

```ts
import { createGatewayClientFromEnv } from "./clients/gateway.client";
import { resourceId } from "./clients/gateway-resource";
import { createRutasClient } from "./clients/rutas.client";
import { createReputacionClient } from "./clients/reputacion.client";

const gateway = createGatewayClientFromEnv();
const rutas = createRutasClient(gateway);
const reputacion = createReputacionClient(gateway);

export async function consultarDatos(rutaId: string, perfilId: string) {
  const [ruta, puntaje] = await Promise.all([
    rutas.obtenerRuta(rutaId),
    reputacion.obtenerPuntaje(perfilId)
  ]);
  return { ruta, puntaje };
}

export function solicitarDetalleCrudo(rutaId: string) {
  const id = encodeURIComponent(resourceId.parse(rutaId));
  return gateway.request({ method: "GET", path: `/rutas/${id}` });
}
```

## Cliente de Rutas

[rutas.client.ts](../apps/reservas-mid/src/clients/rutas.client.ts) exporta `createRutasClient(gateway: GatewayTransport)` y los tipos `Ruta` y `ActualizacionCupos`. Usa las variables de la instancia del gateway que reciba.

| Método | Parámetros y resultado |
| --- | --- |
| `obtenerRuta(rutaId: string): Promise<Ruta>` | `GET /rutas/{id}`. `Ruta` contiene `id`, `conductorId` y `salida` como cadenas, `origen` y `destino` con `nombre` y un GeoJSON `Point` en `punto`, `trazado` como GeoJSON `LineString`, `cuposTotales`, `cuposDisponibles` y `precioTotal` numéricos, y `estado` igual a `abierta`, `llena` o `cerrada`. |
| `actualizarCupos(rutaId: string, delta: number): Promise<ActualizacionCupos>` | `PATCH /rutas/{id}/cupos` con cuerpo `{ delta }`. Admite enteros entre `-6` y `6` excepto cero. Valida la ruta completa y devuelve `cuposDisponibles` y `estado` al consumidor. |

Los dos métodos validan y codifican el identificador. La geometría usa pares `[longitud, latitud]` y el trazado requiere al menos dos coordenadas. `salida` conserva la cadena ISO original con zona explícita. Los parámetros inválidos producen `ZodError` antes de llamar al gateway. Los errores del gateway se propagan, incluido `404` y `409 sin_cupos`. Una respuesta exitosa incompatible se convierte en `GatewayError` 502 con `codigo: "respuesta_dependencia_incompatible"`. El cliente no tiene caché propio y delega las políticas de lectura al gateway. PATCH no se reenvía si la respuesta es incompatible. En ese caso, el 502 por sí solo no determina si el servicio aplicó la escritura.

El OpenAPI y la implementación de A coinciden en estos deltas. La orquestación y el simulador conservan su comportamiento actual. La publicación en el gateway y la idempotencia de los ajustes siguen pendientes. Consulta [el contraste de N21](progress/22-n21-contratos-integracion.md).

```ts
import { createGatewayClientFromEnv, GatewayError } from "./clients/gateway.client";
import { createRutasClient } from "./clients/rutas.client";

const rutas = createRutasClient(createGatewayClientFromEnv());

export async function consultarRuta(rutaId: string) {
  return rutas.obtenerRuta(rutaId);
}

export async function descontarUnCupo(rutaId: string) {
  return rutas.actualizarCupos(rutaId, -1);
}

export function identificarError(error: unknown) {
  if (!(error instanceof GatewayError)) return undefined;
  if (error.stage === "token") return "autenticación con el gateway";
  if (error.status === 404) return "recurso no encontrado";
  if (error.status === 409 && error.codigo === "sin_cupos") return "sin cupos disponibles";
  if (error.status === 502 && error.codigo === "respuesta_dependencia_incompatible") {
    return "respuesta incompatible con el esquema del cliente";
  }
  if (error.status === 502) return "HTTP 502 recibido del gateway";
  if (error.status === 503) return "servicio no disponible";
  return undefined;
}
```

## Cálculo de distancia y costo

[distancia-tramo.ts](../apps/reservas-mid/src/services/distancia-tramo.ts) calcula la longitud geodésica de un `LineString` con la fórmula de Haversine sobre pares `[longitud, latitud]`. Usa un radio terrestre de `6_371_000` metros y redondea la distancia publicada al metro antes de convertirla a kilómetros, por lo que `distanciaTramo` y `distanciaTotal` tienen hasta tres decimales.

El contrato de Rutas solo expone puntos con nombre para `origen` y `destino`; no hay puntos para las paradas intermedias ni una operación que calcule una distancia por nombres. Por eso, mientras se mantenga esa limitación, el MID aproxima el tramo a la longitud completa del trazado. `abordaje` y `descenso` se conservan como texto informativo y no se usan para el cálculo.

El costo se obtiene con `precioTotalRuta * (distanciaTramo / distanciaTotal) / cuposTotales * cuposReservados` en pesos colombianos. [costo-reserva.ts](../apps/reservas-mid/src/services/costo-reserva.ts) usa distancias internas en metros enteros y aritmética racional con `BigInt` para redondear al centavo con `HALF_UP` exacto, sin depender de `Math.round` sobre números binarios. La semántica coincide con `redondearMontoHalfUp` de DG10; no se importa código del CRUD. Como `distanciaTramo` y `distanciaTotal` son iguales en la aproximación actual, la operación equivale a repartir `precioTotalRuta` entre `cuposTotales` y multiplicar por los cupos reservados. Si el trazado mide cero, el MID devuelve distancias y costo en cero, con `metodoDistancia: "trazado_sin_longitud"`, para evitar una división por cero. El método normal se publica como `longitud_trazado_completo`.

## Penalización por cancelación (DB13)

La cancelación compara `ruta.salida` con el reloj inyectado y aplica una penalización del 50 % del costo cuando faltan menos de `CANCELACION_TARDIA_MIN` minutos. El umbral vale 60 por defecto y se lee de la variable de entorno del mismo nombre en `crearServiciosReservasDesdeEnv`; las opciones inyectadas tienen prioridad para pruebas y composición. Un valor distinto de un entero no negativo impide preparar los servicios.

`calcularPenalizacionCancelacion(costo)` convierte el costo a centavos enteros y usa `redondearDivisionHalfUp(centavos, 2n)`. El resultado queda en COP con dos decimales y el medio centavo se redondea hacia arriba, sin depender del redondeo binario de `Math.round` sobre el importe final. La igualdad con el umbral no es tardía. La persistencia atómica en CRUD pertenece a DG13; la orquestación MID de DB14 usa ese flujo con un UUID nuevo por cancelación y conserva progreso en memoria dentro de la instancia para no duplicar devoluciones. La recuperación durable entre reinicios pertenece a DB16.

## Cliente de Reputación

[reputacion.client.ts](../apps/reservas-mid/src/clients/reputacion.client.ts) exporta `createReputacionClient(gateway: GatewayTransport)` y el tipo `PuntajeReputacion`. Usa las variables de la instancia de gateway inyectada y carece de configuración propia.

`obtenerPuntaje(perfilId: string): Promise<PuntajeReputacion>` llama a `GET /perfiles/{id}/puntaje`. El resultado contiene `puntaje: number` entre 0 y 5, `insignia` igual a `nuevo`, `confiable`, `en_observacion` o `regular`, `viajesCompletados: number` y `totalCalificaciones: number` como enteros no negativos, y `tasaCancelacion: number` entre 0 y 1. El identificador se valida y codifica antes de llamar al gateway.

Un identificador inválido produce `ZodError`. Los errores de gateway como 404 y 503 se propagan. Un resultado incompatible produce el 502 controlado descrito en Rutas. Este cliente carece de caché propio y delega los reintentos al transporte. El esquema coincide con el OpenAPI del MID de B revisado en N21. Queda pendiente validar la publicación y autorización reales en el gateway.

```ts
import { createGatewayClientFromEnv } from "./clients/gateway.client";
import { createReputacionClient } from "./clients/reputacion.client";

const reputacion = createReputacionClient(createGatewayClientFromEnv());

export async function consultarInsignia(perfilId: string) {
  const puntaje = await reputacion.obtenerPuntaje(perfilId);
  const enObservacion = puntaje.insignia === "en_observacion";
  return { puntaje, enObservacion };
}
```

La comparación identifica la insignia recibida. La decisión de bloquear al pasajero corresponde a la lógica de negocio del MID.

## Cliente de Open-Meteo

[open-meteo.client.ts](../apps/reservas-mid/src/clients/open-meteo.client.ts) exporta `createOpenMeteoClient(options = {})`, `createOpenMeteoClientFromEnv(env: NodeJS.ProcessEnv = process.env)` y el tipo `OpenMeteoForecast`. La primera fábrica recibe opciones opcionales `baseUrl: string`, `timeoutMs: number`, `maxRetries: number`, `cacheTtlSeconds: number` y `cacheMaxEntries: number`. Ambas devuelven un cliente con el método `forecast(input): Promise<OpenMeteoForecast>`. El parámetro tiene la forma `{ longitud: number; latitud: number; salida: string }`.

| Variable | Valor inicial y límite |
| --- | --- |
| `OPEN_METEO_BASE_URL` | `https://api.open-meteo.com`, origen HTTP(S) sin credenciales, ruta base, consulta ni fragmento. |
| `OPEN_METEO_TIMEOUT_MS` | 3000 ms por intento. Rango 1 a 10000. |
| `OPEN_METEO_MAX_RETRIES` | 1 reintento adicional. Rango 0 a 2. |
| `OPEN_METEO_CACHE_TTL_SECONDS` | 900 segundos. Rango 1 a 3600. |
| `OPEN_METEO_CACHE_MAX_ENTRIES` | 500 entradas. Rango 1 a 5000. |

Las variables numéricas del entorno deben contener dígitos. El cliente valida longitud y latitud y exige una fecha ISO con zona explícita. Consulta `GET /v1/forecast` directamente y sin credenciales del gateway. Selecciona la marca horaria UTC que contiene `salida`, con un horizonte máximo de 16 días desde el inicio del día UTC actual.

| Resultado | Campos del tipo |
| --- | --- |
| `disponible: true` | `temperatura` en °C, `probabilidadPrecipitacion` porcentual, `codigoMeteorologico` numérico, `condicion` y `fechaHoraPronostico` ISO en UTC. El tipo admite `mensaje?: string`. |
| `disponible: false` | `motivo`: `fuera_de_horizonte`, `sin_datos`, `respuesta_invalida`, `timeout` o `proveedor_no_disponible`. Incluye `mensaje: string`. |

Una entrada inválida se rechaza con `ZodError`. La fábrica también valida la configuración al inicializarse. Los fallos del proveedor se representan como resultados de indisponibilidad. El plazo total es `timeoutMs * (maxRetries + 1)`. Se reintentan timeouts, errores de red transitorios contemplados en el cliente y HTTP 408, 500, 502, 503 y 504. El caché guarda solo resultados disponibles por coordenadas y hora UTC, aplica TTL y límite de entradas, desaloja la menos recientemente usada y agrupa consultas simultáneas de la misma clave. El caché es local a la instancia.

```ts
import { createOpenMeteoClientFromEnv } from "./clients/open-meteo.client";
import type { Ruta } from "./clients/rutas.client";

const clima = createOpenMeteoClientFromEnv();

export async function consultarPronosticoEnOrigen(ruta: Ruta) {
  const [longitud, latitud] = ruta.origen.punto.coordinates;
  const resultado = await clima.forecast({ longitud, latitud, salida: ruta.salida });
  if (!resultado.disponible) return resultado.motivo;
  return resultado.fechaHoraPronostico;
}
```

El endpoint protegido `GET /reservas/{id}/clima` usa el origen `ruta.origen.punto.coordinates` y `ruta.salida`. Esta elección sigue el ejemplo del origen y el propósito de consultar el clima de salida. La sección 7 oficial no especifica coordenadas. El MID conserva en `salida` el offset recibido y selecciona el intervalo que contiene esa salida en UTC. Añade `reservaId` y `salida` al resultado del proveedor. Las consultas previas son lecturas por gateway. Ausencia, respuesta incompatible e indisponibilidad previa devuelven 404, 502 y 503 respectivamente. Solo un resultado meteorológico no disponible se devuelve como 200 degradado. La conectividad y permisos reales dependen de N18 y del contraste de Rutas y Reservas en N21. [Contrato MID](../contracts/reservas-mid.yaml) · [N22](https://github.com/Subete-UD/reservas-subete/issues/23)

## Cliente del CRUD de Reservas (N20)

[reservas-crud.client.ts](../apps/reservas-mid/src/clients/reservas-crud.client.ts) expone `createReservasCrudClient(gateway)`. Reutiliza la instancia de `createGatewayClientFromEnv()` y sus variables `GATEWAY_*`, sin configuración de conexión directa al CRUD. El transporte incorpora `requestWithStatus` para distinguir los éxitos de confirmación y conserva `request` para los clientes existentes.

| Método | Resultado |
| --- | --- |
| `obtenerReserva(reservaId)` | `Reserva` por ID. |
| `consultarActivas(usuarioId, rutaId)` | `PaginaReservasActivas` con la primera página, límite 1 y filtro `activa`. |
| `confirmarReserva(entrada)` | `{status: 201 \| 200, reserva}`. El 200 puede devolver un estado posterior. |
| `consultarOperacion(idOperacion)` | `Reserva` actual. El 404 sigue siendo un error HTTP que no permite concluir rechazo definitivo. |
| `cancelarReserva(reservaId, entrada)` | `Reserva` cancelada, incluido el resultado de una repetición idempotente. |

```ts
import { createGatewayClientFromEnv } from "./clients/gateway.client";
import { createReservasCrudClient } from "./clients/reservas-crud.client";

const gateway = createGatewayClientFromEnv();
const reservas = createReservasCrudClient(gateway);
```

Las entradas inválidas producen `ZodError` antes de enviar solicitudes. Una respuesta exitosa incompatible produce `GatewayError` 502 con `kind: "incompatible"`. `GatewayError.kind` distingue errores HTTP, de transporte, de timeout y de respuesta incompatible. Los errores de negocio seguros conservan `codigo`, `mensaje` y `detalle` opcional. La conciliación se reconoce como 503 con UUID válido en `detalle.idOperacion`; se conserva el UUID recibido. La orquestación es responsable de generar y reutilizar el UUID, decidir reintentos explícitos y realizar conciliación o compensación. El cliente HTTP nunca reintenta escrituras automáticamente.

[reservas-crud.adapter.ts](../apps/reservas-mid/src/clients/reservas-crud.adapter.ts) aplica la persistencia DB09 sobre ese cliente. Acepta `201` y `200` solo si la reserva devuelta coincide con ruta, pasajero, conductor, cupos, ubicaciones y costo; compara importes por centavos. Un `409 conflicto_idempotencia` se propaga y no se convierte en éxito. Ante un resultado ambiguo (`503`, transporte, timeout o respuesta incompatible), consulta `GET /reservas/operaciones/{idOperacion}` con el UUID original generado por el MID, nunca con un UUID distinto recibido en el error. Si la consulta falla, conserva `operacion_pendiente_conciliacion`; si recupera datos distintos, responde `409 conflicto_idempotencia`. En cancelación exige además estado `cancelada` y la penalización esperada.

La orquestación de cancelación consulta primero el detalle. Un 404 de la reserva produce 404 `reserva_no_encontrada`; una reserva `cancelada` o `completada` produce 409 `estado_reserva_invalido` antes de consultar Rutas. Un fallo de transporte, timeout o 503 de la lectura conserva el 503 `servicio_no_disponible`. Un 404 de la ruta no se presenta como reserva ausente: se traduce a 503 `servicio_no_disponible`. El 503 de conciliación conserva `idOperacion` y no libera cupos. El replay idempotente de la cancelación interna y la devolución única corresponden a DB14 y DB16.

La implementación toma como referencia el [contrato v0.2 del PR #78](https://github.com/Subete-UD/reservas-subete/blob/2b7d7a2bdeaea5e6c8618f402b08e02fa6af1468/README.md#3-descripción-de-las-apis). El OpenAPI y el CRUD integrados todavía no cubren estas operaciones internas ni `conductor_id`. Los nombres finales de scopes, el routing y la autorización del cliente MID siguen en [N18](https://github.com/Subete-UD/reservas-subete/issues/19). Los tests con gateway HTTP local comprueban solicitudes y errores del cliente. La integración real requiere esos acuerdos y las operaciones de Daniel Gómez. [N20](https://github.com/Subete-UD/reservas-subete/issues/21)

## Compensación y devolución de cupos (DB10, DB14)

`reservarCupo()` solo compensa después de un rechazo definitivo de la escritura de la reserva. Si el adaptador devuelve `operacion_pendiente_conciliacion`, no intenta devolver cupos. La compensación recorre únicamente la cantidad cuyo `PATCH -1` fue confirmado y envía como máximo un `PATCH +1` por cupo, sin reintentos automáticos. Cada `+1` confirmado se contabiliza; un resultado ambiguo (502, transporte, timeout o respuesta incompatible) se marca y se continúa con los cupos restantes.

`cancelarReserva()` genera un `idOperacion` UUID nuevo, distinto del UUID de creación, y persiste la cancelación antes de devolver cupos. Mantiene en memoria por reserva la operación en curso y el progreso de devolución (`cuposRequeridos`, confirmados e inciertos). Las solicitudes concurrentes sobre la misma reserva se coalescen al mismo resultado. Tras un fallo definitivo en un cupo intermedio, el próximo intento reutiliza el mismo UUID y reintenta solo cupos pendientes seguros; los cupos ambiguos no se reintentan automáticamente. Si la persistencia queda pendiente de conciliación, conserva el mismo UUID y no libera cupos hasta confirmar el estado.

Si no se confirman todas las devoluciones, el MID responde 503 `compensacion_fallida` con `{ idOperacion, cuposDevueltos, cuposNoDevueltos }` y añade `resultadoIncierto: true` cuando algún `+1` quedó sin confirmar. Si todas se confirman, se conserva el error original salvo en cancelación exitosa, que responde con el detalle de la reserva. La recuperación durable entre reinicios pertenece a DB16. La integración real sigue limitada por la falta de idempotencia de cupos en Rutas, la ausencia de DG13 fusionado y los acuerdos de N18.
