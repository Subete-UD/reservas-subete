export interface DatosCostoReserva {
  precioTotal: number;
  distanciaTramoMetros: number;
  distanciaTotalMetros: number;
  cuposTotales: number;
  cupos: number;
}

function aEnteroNoNegativo(valor: number, campo: string): bigint {
  if (!Number.isInteger(valor) || valor < 0) {
    throw new Error(`${campo} debe ser un entero no negativo.`);
  }
  return BigInt(valor);
}

function aMetrosNoNegativos(valor: number, campo: string): bigint {
  if (!Number.isFinite(valor) || valor < 0) {
    throw new Error(`${campo} debe ser un número finito no negativo.`);
  }
  return BigInt(Math.round(valor));
}

export function redondearDivisionHalfUp(numerador: bigint, denominador: bigint): bigint {
  if (numerador < 0n || denominador <= 0n) {
    throw new Error("La división requiere numerador no negativo y denominador positivo.");
  }

  const cociente = numerador / denominador;
  const resto = numerador % denominador;
  return resto * 2n >= denominador ? cociente + 1n : cociente;
}

function aCentavosNoNegativos(valor: number): bigint {
  if (!Number.isFinite(valor) || valor < 0) {
    throw new Error("El costo debe ser un número finito no negativo.");
  }

  const centavos = Math.round(valor * 100);
  if (!Number.isSafeInteger(centavos)) {
    throw new Error("El costo está fuera del rango seguro.");
  }
  return BigInt(centavos);
}

export function calcularPenalizacionCancelacion(costo: number): number {
  const centavos = aCentavosNoNegativos(costo);
  const penalizacionCentavos = redondearDivisionHalfUp(centavos, 2n);
  return Number(penalizacionCentavos) / 100;
}

export function calcularCostoReserva(datos: DatosCostoReserva): number {
  const precioTotal = aEnteroNoNegativo(datos.precioTotal, "precioTotal");
  const distanciaTramo = aMetrosNoNegativos(datos.distanciaTramoMetros, "distanciaTramoMetros");
  const distanciaTotal = aMetrosNoNegativos(datos.distanciaTotalMetros, "distanciaTotalMetros");
  const cupos = aEnteroNoNegativo(datos.cupos, "cupos");
  const cuposTotales = aEnteroNoNegativo(datos.cuposTotales, "cuposTotales");

  if (
    distanciaTramo === 0n ||
    distanciaTotal === 0n ||
    cupos === 0n ||
    cuposTotales === 0n
  ) {
    return 0;
  }

  if (distanciaTramo > distanciaTotal) {
    throw new Error("La distancia del tramo no puede superar la distancia total.");
  }

  const centavos = redondearDivisionHalfUp(
    precioTotal * distanciaTramo * cupos * 100n,
    distanciaTotal * cuposTotales
  );

  return Number(centavos) / 100;
}
