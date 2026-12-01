import { randomUUID } from "node:crypto";
import { GatewayError } from "../clients/gateway.client";
import type { ActualizacionCupos, Ruta } from "../clients/rutas.client";
import type { PuntajeReputacion } from "../clients/reputacion.client";
import { ErrorNegocio } from "../errors/errores";
import type { SolicitudReserva } from "../validators/reserva.validators";
import { calcularCostoReserva, calcularPenalizacionCancelacion } from "./costo-reserva";
import { distanciaTrazadoMetros, metrosAKilometros } from "./distancia-tramo";

export type EstadoReserva = "pendiente" | "confirmada" | "cancelada" | "completada";

export interface DatosCrearReserva {
  ruta_id: string;
  pasajero_id: string;
  conductor_id: string;
  cupos: number;
  abordaje: string;
  descenso: string;
  costo: number;
  idOperacion: string;
}

export interface Reserva extends DatosCrearReserva {
  id: string;
  estado: EstadoReserva;
  penalizacion: number;
  creado_en: string;
  actualizado_en: string;
}

export type ReservaPublica = Omit<Reserva, "idOperacion">;

export interface ClienteReservasCrud {
  listarActivas(filtros: { usuarioId: string; rutaId: string }): Promise<Reserva[]>;
  crearReserva(datos: DatosCrearReserva): Promise<Reserva>;
  buscarPorId(id: string): Promise<Reserva | undefined>;
  consultarOperacion(idOperacion: string): Promise<Reserva | undefined>;
  cancelarReserva(id: string, penalizacion: number, idOperacion: string): Promise<Reserva & { cuposDescontados?: number }>;
}

export interface ClienteRutasServicio {
  obtenerRuta(rutaId: string): Promise<Ruta>;
  actualizarCupos(rutaId: string, delta: number): Promise<ActualizacionCupos>;
}

export interface ClienteReputacionServicio {
  obtenerPuntaje(perfilId: string): Promise<PuntajeReputacion>;
}

export interface DependenciasServicioReservas {
  rutas: ClienteRutasServicio;
  reputacion: ClienteReputacionServicio;
  reservasCrud: ClienteReservasCrud;
  ahora?: () => Date;
  minutosCancelacionTardia?: number;
}

export interface DesgloseCosto {
  precioTotalRuta: number;
  distanciaTramo: number;
  distanciaTotal: number;
  cuposTotales: number;
  cuposReservados: number;
  costoCalculado: number;
  metodoDistancia: string;
}

export interface ReservaConfirmada {
  mensaje: string;
  reserva: ReservaPublica;
  desgloseCosto: DesgloseCosto;
}

export interface ResultadoCancelacion {
  mensaje: string;
  reservaId: string;
  estado: "cancelada";
  penalizacion: number;
  cuposLiberados: number;
  cancelacionTardia: boolean;
}

export interface ServiciosReservas {
  reservarCupo(solicitud: SolicitudReserva): Promise<ReservaConfirmada>;
  cancelarReserva(id: string): Promise<ResultadoCancelacion>;
}

function aReservaPublica(reserva: Reserva): ReservaPublica {
  return {
    id: reserva.id,
    ruta_id: reserva.ruta_id,
    pasajero_id: reserva.pasajero_id,
    conductor_id: reserva.conductor_id,
    cupos: reserva.cupos,
    abordaje: reserva.abordaje,
    descenso: reserva.descenso,
    costo: reserva.costo,
    estado: reserva.estado,
    penalizacion: reserva.penalizacion,
    creado_en: reserva.creado_en,
    actualizado_en: reserva.actualizado_en
  };
}

function esOperacionPendiente(error: unknown): boolean {
  return error instanceof ErrorNegocio &&
    error.codigo === "operacion_pendiente_conciliacion";
}

function esResultadoIncierto(error: unknown): boolean {
  return error instanceof GatewayError &&
    (error.status === 502 ||
      error.kind === "incompatible" ||
      error.kind === "transport" ||
      error.kind === "timeout");
}

interface ResultadoDevolucion {
  devueltos: number;
  incierto: boolean;
}

interface ProgresoCancelacion {
  reservaId: string;
  rutaId: string;
  idOperacion: string;
  penalizacion: number;
  cancelacionTardia: boolean;
  cuposRequeridos: number;
  cuposConfirmados: number;
  cuposInciertos: number;
  persistida: boolean;
}

function esCancelacionAmbigua(error: unknown): boolean {
  return esOperacionPendiente(error) ||
    (error instanceof GatewayError &&
      (error.status === 502 ||
        error.status === 503 ||
        error.kind === "incompatible" ||
        error.kind === "transport" ||
        error.kind === "timeout"));
}

function resultadoCancelacion(progreso: ProgresoCancelacion): ResultadoCancelacion {
  return {
    mensaje: "Reserva cancelada correctamente.",
    reservaId: progreso.reservaId,
    estado: "cancelada",
    penalizacion: progreso.penalizacion,
    cuposLiberados: progreso.cuposConfirmados,
    cancelacionTardia: progreso.cancelacionTardia
  };
}

function errorDevolucionCancelacion(progreso: ProgresoCancelacion): ErrorNegocio {
  const resultadoIncierto = progreso.cuposInciertos > 0;
  return new ErrorNegocio(
    503,
    "compensacion_fallida",
    resultadoIncierto
      ? "La reserva se canceló pero no fue posible confirmar todos los cupos devueltos."
      : "La reserva se canceló pero no fue posible devolver todos los cupos.",
    {
      idOperacion: progreso.idOperacion,
      cuposDevueltos: progreso.cuposConfirmados,
      cuposNoDevueltos: progreso.cuposRequeridos - progreso.cuposConfirmados,
      ...(resultadoIncierto ? { resultadoIncierto: true } : {})
    }
  );
}

async function obtenerRutaDisponible(
  rutas: ClienteRutasServicio,
  rutaId: string
): Promise<Ruta> {
  let ruta: Ruta;
  try {
    ruta = await rutas.obtenerRuta(rutaId);
  } catch (error) {
    if (error instanceof GatewayError && error.status === 404) {
      throw new ErrorNegocio(
        404,
        "ruta_no_encontrada",
        "No se encontró la ruta solicitada.",
        { rutaId }
      );
    }
    throw error;
  }

  if (ruta.estado !== "abierta") {
    throw new ErrorNegocio(409, "ruta_cerrada", "La ruta no está abierta para reservas.");
  }
  return ruta;
}

async function obtenerRutaParaCancelacion(
  rutas: ClienteRutasServicio,
  rutaId: string
): Promise<Ruta> {
  try {
    return await rutas.obtenerRuta(rutaId);
  } catch (error) {
    if (error instanceof GatewayError && error.status === 404) {
      throw new ErrorNegocio(
        503,
        "servicio_no_disponible",
        "No fue posible consultar la ruta de la reserva."
      );
    }
    throw error;
  }
}

function calcularDesglose(ruta: Ruta, cupos: number): DesgloseCosto {
  const distanciaTotalMetros = distanciaTrazadoMetros(ruta.trazado.coordinates);
  const distanciaTramoMetros = distanciaTotalMetros;
  const distanciaTotal = metrosAKilometros(distanciaTotalMetros);
  const distanciaTramo = metrosAKilometros(distanciaTramoMetros);
  const costoCalculado = calcularCostoReserva({
    precioTotal: ruta.precioTotal,
    distanciaTramoMetros,
    distanciaTotalMetros,
    cuposTotales: ruta.cuposTotales,
    cupos
  });

  return {
    precioTotalRuta: ruta.precioTotal,
    distanciaTramo,
    distanciaTotal,
    cuposTotales: ruta.cuposTotales,
    cuposReservados: cupos,
    costoCalculado,
    metodoDistancia:
      distanciaTotalMetros > 0
        ? "longitud_trazado_completo"
        : "trazado_sin_longitud"
  };
}

export function crearServiciosReservas(
  dependencias: DependenciasServicioReservas
): ServiciosReservas {
  const ahora = dependencias.ahora ?? (() => new Date());
  const minutosCancelacionTardia = dependencias.minutosCancelacionTardia ?? 60;
  if (!Number.isSafeInteger(minutosCancelacionTardia) || minutosCancelacionTardia < 0) {
    throw new Error("minutosCancelacionTardia debe ser un entero no negativo.");
  }

  async function devolverCupos(rutaId: string, cantidad: number): Promise<ResultadoDevolucion> {
    let devueltos = 0;
    let incierto = false;
    for (let indice = 0; indice < cantidad; indice += 1) {
      try {
        await dependencias.rutas.actualizarCupos(rutaId, 1);
        devueltos += 1;
      } catch (error) {
        if (esResultadoIncierto(error)) {
          incierto = true;
        }
      }
    }
    return { devueltos, incierto };
  }

  async function reservarCupo(solicitud: SolicitudReserva): Promise<ReservaConfirmada> {
    const ruta = await obtenerRutaDisponible(dependencias.rutas, solicitud.rutaId);

    const puntaje = await dependencias.reputacion.obtenerPuntaje(solicitud.pasajeroId);
    if (puntaje.insignia === "en_observacion") {
      throw new ErrorNegocio(403, "usuario_bloqueado", "El pasajero no puede reservar cupos.");
    }

    const activas = await dependencias.reservasCrud.listarActivas({
      usuarioId: solicitud.pasajeroId,
      rutaId: solicitud.rutaId
    });
    if (activas.length > 0) {
      throw new ErrorNegocio(409, "reserva_duplicada", "El pasajero ya tiene una reserva activa en la ruta.");
    }

    const idOperacion = randomUUID();
    let cuposDescontados = 0;
    try {
      for (let indice = 0; indice < solicitud.cupos; indice += 1) {
        try {
          await dependencias.rutas.actualizarCupos(solicitud.rutaId, -1);
        } catch (error) {
          if (esResultadoIncierto(error)) {
            throw new ErrorNegocio(
              503,
              "operacion_pendiente_conciliacion",
              "No fue posible confirmar el resultado de la operación.",
              { idOperacion }
            );
          }
          throw error;
        }
        cuposDescontados += 1;
      }

      const desgloseCosto = calcularDesglose(ruta, solicitud.cupos);
      const reserva = await dependencias.reservasCrud.crearReserva({
        ruta_id: solicitud.rutaId,
        pasajero_id: solicitud.pasajeroId,
        conductor_id: ruta.conductorId,
        cupos: solicitud.cupos,
        abordaje: solicitud.abordaje,
        descenso: solicitud.descenso,
        costo: desgloseCosto.costoCalculado,
        idOperacion
      });

      return {
        mensaje: "Reserva confirmada correctamente.",
        reserva: aReservaPublica(reserva),
        desgloseCosto
      };
    } catch (error) {
      if (esOperacionPendiente(error)) throw error;
      const devolucion = await devolverCupos(solicitud.rutaId, cuposDescontados);
      if (devolucion.devueltos < cuposDescontados) {
        throw new ErrorNegocio(
          503,
          "compensacion_fallida",
          devolucion.incierto
            ? "No fue posible confirmar la devolución de todos los cupos descontados."
            : "No fue posible devolver todos los cupos descontados.",
          {
            idOperacion,
            cuposDevueltos: devolucion.devueltos,
            cuposNoDevueltos: cuposDescontados - devolucion.devueltos,
            ...(devolucion.incierto ? { resultadoIncierto: true } : {})
          }
        );
      }
      throw error;
    }
  }

  const cancelacionesEnCurso = new Map<string, Promise<ResultadoCancelacion>>();
  const devolucionesPendientes = new Map<string, ProgresoCancelacion>();

  async function asegurarCancelacionPersistida(
    progreso: ProgresoCancelacion
  ): Promise<void> {
    if (progreso.persistida) return;

    const cancelacion = await dependencias.reservasCrud.cancelarReserva(
      progreso.reservaId, progreso.penalizacion, progreso.idOperacion
    );
    progreso.cuposRequeridos = cancelacion.cuposDescontados ?? progreso.cuposRequeridos;
    progreso.persistida = true;
  }

  async function devolverCuposCancelacion(
    progreso: ProgresoCancelacion
  ): Promise<ResultadoCancelacion> {
    while (
      progreso.cuposInciertos === 0 &&
      progreso.cuposConfirmados + progreso.cuposInciertos < progreso.cuposRequeridos
    ) {
      try {
        await dependencias.rutas.actualizarCupos(progreso.rutaId, 1);
        progreso.cuposConfirmados += 1;
      } catch (error) {
        if (esResultadoIncierto(error)) {
          progreso.cuposInciertos += 1;
        }
        break;
      }
    }

    if (progreso.cuposConfirmados === progreso.cuposRequeridos) {
      devolucionesPendientes.delete(progreso.reservaId);
      return resultadoCancelacion(progreso);
    }

    throw errorDevolucionCancelacion(progreso);
  }

  async function ejecutarCancelacion(id: string): Promise<ResultadoCancelacion> {
    const reserva = await dependencias.reservasCrud.buscarPorId(id);
    if (!reserva) {
      throw new ErrorNegocio(404, "reserva_no_encontrada", "No se encontró la reserva solicitada.");
    }

    const progreso = devolucionesPendientes.get(id);
    if (reserva.estado === "completada") {
      devolucionesPendientes.delete(id);
      throw new ErrorNegocio(409, "estado_reserva_invalido", "La reserva no puede cancelarse.");
    }
    if (reserva.estado === "cancelada") {
      if (!progreso) {
        throw new ErrorNegocio(409, "estado_reserva_invalido", "La reserva no puede cancelarse.");
      }
      await asegurarCancelacionPersistida(progreso);
      return devolverCuposCancelacion(progreso);
    }

    let actual = progreso;
    if (!actual) {
      const ruta = await obtenerRutaParaCancelacion(dependencias.rutas, reserva.ruta_id);
      const minutosRestantes = (Date.parse(ruta.salida) - ahora().getTime()) / 60_000;
      const cancelacionTardia = minutosRestantes < minutosCancelacionTardia;
      actual = {
        reservaId: id,
        rutaId: reserva.ruta_id,
        idOperacion: randomUUID(),
        penalizacion: cancelacionTardia
          ? calcularPenalizacionCancelacion(reserva.costo)
          : 0,
        cancelacionTardia,
        cuposRequeridos: reserva.estado === "confirmada" ? reserva.cupos : 0,
        cuposConfirmados: 0,
        cuposInciertos: 0,
        persistida: false
      };
      devolucionesPendientes.set(id, actual);
    }

    try {
      const cancelacion = await dependencias.reservasCrud.cancelarReserva(
        id,
        actual.penalizacion,
        actual.idOperacion
      );
      actual.cuposRequeridos = cancelacion.cuposDescontados ?? actual.cuposRequeridos;
      actual.persistida = true;
    } catch (error) {
      if (error instanceof GatewayError && error.status === 404) {
        devolucionesPendientes.delete(id);
        throw new ErrorNegocio(404, "reserva_no_encontrada", "No se encontró la reserva solicitada.");
      }
      if (!esCancelacionAmbigua(error)) {
        devolucionesPendientes.delete(id);
      }
      throw error;
    }

    return devolverCuposCancelacion(actual);
  }

  function cancelarReserva(id: string): Promise<ResultadoCancelacion> {
    const enCurso = cancelacionesEnCurso.get(id);
    if (enCurso) return enCurso;

    const operacion = ejecutarCancelacion(id);
    cancelacionesEnCurso.set(id, operacion);
    const limpiar = () => {
      if (cancelacionesEnCurso.get(id) === operacion) {
        cancelacionesEnCurso.delete(id);
      }
    };
    void operacion.then(limpiar, limpiar);
    return operacion;
  }

  return { reservarCupo, cancelarReserva };
}
