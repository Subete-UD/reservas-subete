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
}

export type ReservaPublica = Omit<Reserva, "conductor_id" | "idOperacion">;

export interface ClienteReservasCrud {
  listarActivas(filtros: { usuarioId: string; rutaId: string }): Promise<Reserva[]>;
  crearReserva(datos: DatosCrearReserva): Promise<Reserva>;
  buscarPorId(id: string): Promise<Reserva | undefined>;
  consultarOperacion(idOperacion: string): Promise<Reserva | undefined>;
  cancelarReserva(id: string, penalizacion: number, idOperacion: string): Promise<Reserva>;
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
    cupos: reserva.cupos,
    abordaje: reserva.abordaje,
    descenso: reserva.descenso,
    costo: reserva.costo,
    estado: reserva.estado,
    penalizacion: reserva.penalizacion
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

  async function cancelarReserva(id: string): Promise<ResultadoCancelacion> {
    const reserva = await dependencias.reservasCrud.buscarPorId(id);
    if (!reserva) {
      throw new ErrorNegocio(404, "reserva_no_encontrada", "No se encontró la reserva solicitada.");
    }
    if (reserva.estado === "cancelada" || reserva.estado === "completada") {
      throw new ErrorNegocio(409, "estado_reserva_invalido", "La reserva no puede cancelarse.");
    }

    const ruta = await obtenerRutaParaCancelacion(dependencias.rutas, reserva.ruta_id);
    const minutosRestantes = (Date.parse(ruta.salida) - ahora().getTime()) / 60_000;
    const cancelacionTardia = minutosRestantes < minutosCancelacionTardia;
    const penalizacion = cancelacionTardia ? calcularPenalizacionCancelacion(reserva.costo) : 0;

    const idOperacion = reserva.idOperacion ?? randomUUID();
    try {
      await dependencias.reservasCrud.cancelarReserva(id, penalizacion, idOperacion);
    } catch (error) {
      if (error instanceof GatewayError && error.status === 404) {
        throw new ErrorNegocio(404, "reserva_no_encontrada", "No se encontró la reserva solicitada.");
      }
      throw error;
    }
    const devolucion = await devolverCupos(reserva.ruta_id, reserva.cupos);
    if (devolucion.devueltos < reserva.cupos) {
      throw new ErrorNegocio(
        503,
        "compensacion_fallida",
        devolucion.incierto
          ? "La reserva se canceló pero no fue posible confirmar todos los cupos devueltos."
          : "La reserva se canceló pero no fue posible devolver todos los cupos.",
        {
          idOperacion,
          cuposDevueltos: devolucion.devueltos,
          cuposNoDevueltos: reserva.cupos - devolucion.devueltos,
          ...(devolucion.incierto ? { resultadoIncierto: true } : {})
        }
      );
    }

    return {
      mensaje: "Reserva cancelada correctamente.",
      reservaId: id,
      estado: "cancelada",
      penalizacion,
      cuposLiberados: devolucion.devueltos,
      cancelacionTardia
    };
  }

  return { reservarCupo, cancelarReserva };
}
