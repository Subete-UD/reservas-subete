export type Coordenada = readonly [number, number];

const RADIO_TIERRA_METROS = 6_371_000;

function aRadianes(grados: number): number {
  return (grados * Math.PI) / 180;
}

export function distanciaEntreCoordenadasMetros(
  origen: Coordenada,
  destino: Coordenada
): number {
  const [longitudOrigen, latitudOrigen] = origen;
  const [longitudDestino, latitudDestino] = destino;
  const diferenciaLatitud = aRadianes(latitudDestino - latitudOrigen);
  const diferenciaLongitud = aRadianes(longitudDestino - longitudOrigen);
  const latitudOrigenRadianes = aRadianes(latitudOrigen);
  const latitudDestinoRadianes = aRadianes(latitudDestino);
  const a =
    Math.sin(diferenciaLatitud / 2) ** 2 +
    Math.cos(latitudOrigenRadianes) *
      Math.cos(latitudDestinoRadianes) *
      Math.sin(diferenciaLongitud / 2) ** 2;

  return 2 * RADIO_TIERRA_METROS * Math.asin(Math.min(1, Math.sqrt(a)));
}

export function distanciaTrazadoMetros(
  coordenadas: ReadonlyArray<Coordenada>
): number {
  let distancia = 0;
  for (let indice = 1; indice < coordenadas.length; indice += 1) {
    distancia += distanciaEntreCoordenadasMetros(
      coordenadas[indice - 1],
      coordenadas[indice]
    );
  }
  return distancia;
}

export function metrosAKilometros(metros: number): number {
  return Math.round(metros) / 1000;
}
