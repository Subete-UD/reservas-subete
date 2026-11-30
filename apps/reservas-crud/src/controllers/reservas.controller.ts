import { randomUUID } from "node:crypto";
import type { RequestHandler, Response } from "express";
import type { EstadoReserva } from "../models/estados";
import { transicionPermitida } from "../models/estados";
import { actualizarEstadoReserva, cancelarReservaInterna, confirmarReservaInterna, consultarOperacionInterna, consultarReservaPorId, consultarReservas, crearReserva, eliminarReservaPendiente } from "../repositories/reservas.repository";
import type { ActualizarEstadoReservaInput, CrearReservaInput, ListarReservasQueryInput, ReservaIdParamInput } from "../validators/reserva.validators";

export interface ReservaSerializada {
  id: string;
  ruta_id: string;
  pasajero_id: string;
  conductor_id: string;
  cupos: number;
  abordaje: string;
  descenso: string;
  costo: number;
  estado: EstadoReserva;
  penalizacion: number;
  creado_en: string;
  actualizado_en: string;
}

interface InstanciaReserva {
  get(opciones: { plain: true }): unknown;
}

function fechaContrato(valor: unknown): string {
  return valor instanceof Date ? valor.toISOString() : (valor as string);
}

export function serializarReserva(instancia: InstanciaReserva): ReservaSerializada {
  const plano = instancia.get({ plain: true }) as Record<string, unknown>;

  return {
    id: plano.id as string,
    ruta_id: plano.ruta_id as string,
    pasajero_id: plano.pasajero_id as string,
    conductor_id: plano.conductor_id as string,
    cupos: plano.cupos as number,
    abordaje: plano.abordaje as string,
    descenso: plano.descenso as string,
    costo: plano.costo as number,
    estado: plano.estado as EstadoReserva,
    penalizacion: plano.penalizacion as number,
    creado_en: fechaContrato(plano.creado_en),
    actualizado_en: fechaContrato(plano.actualizado_en)
  };
}

function consultaValidada(res: Response): ListarReservasQueryInput {
  const consulta = res.locals.validated?.query;
  if (consulta === undefined) {
    throw new Error("La consulta validada no está disponible.");
  }
  return consulta as ListarReservasQueryInput;
}

function cuerpoValidado(res: Response): CrearReservaInput {
  const cuerpo = res.locals.validated?.body;
  if (cuerpo === undefined) {
    throw new Error("El cuerpo validado no está disponible.");
  }
  return cuerpo as CrearReservaInput;
}

function estadoValidado(res: Response): ActualizarEstadoReservaInput {
  const cuerpo = res.locals.validated?.body;
  if (cuerpo === undefined) throw new Error("El cuerpo validado no está disponible.");
  return cuerpo as ActualizarEstadoReservaInput;
}

function parametrosValidados(res: Response): ReservaIdParamInput {
  const parametros = res.locals.validated?.params;
  if (parametros === undefined) throw new Error("Los parámetros validados no están disponibles.");
  return parametros as ReservaIdParamInput;
}

export const listarReservas: RequestHandler = async (_req, res, next) => {
  try {
    const consulta = consultaValidada(res);
    const { rows, total } = await consultarReservas(consulta);

    res.status(200).json({
      data: rows.map((fila) => serializarReserva(fila)),
      pagination: {
        page: consulta.page,
        limit: consulta.limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / consulta.limit)
      }
    });
  } catch (error) {
    next(error);
  }
};

export const crearReservaPendiente: RequestHandler = async (_req, res, next) => {
  try {
    const reserva = await crearReserva({ id: randomUUID(), ...cuerpoValidado(res) });
    res.status(201).json(serializarReserva(reserva));
  } catch (error) {
    if ((error as { code?: unknown }).code === "23505") {
      res.status(409).json({
        codigo: "reserva_activa_duplicada",
        mensaje: "Ya existe una reserva activa para el pasajero y la ruta.",
        detalle: {}
      });
      return;
    }
    next(error);
  }
};

export const actualizarEstado: RequestHandler = async (_req, res, next) => {
  try {
    const { id } = parametrosValidados(res);
    const { estado } = estadoValidado(res);
    const actual = await consultarReservaPorId(id);

    if (actual === null) {
      res.status(404).json({ codigo: "recurso_no_encontrado", mensaje: "La reserva no existe.", detalle: {} });
      return;
    }
    if (estado === "cancelada") {
      res.status(409).json({ codigo: "cancelacion_requiere_mid", mensaje: "La cancelación debe tramitarse mediante el MID.", detalle: {} });
      return;
    }
    const estadoActual = actual.get("estado") as EstadoReserva;
    if (!transicionPermitida(estadoActual, estado)) {
      res.status(409).json({ codigo: "transicion_estado_invalida", mensaje: "La transición de estado no está permitida.", detalle: {} });
      return;
    }

    const actualizada = await actualizarEstadoReserva(id, estado);
    res.status(200).json(serializarReserva(actualizada ?? actual));
  } catch (error) {
    next(error);
  }
};

export const eliminarReserva: RequestHandler = async (_req, res, next) => {
  try {
    const { id } = parametrosValidados(res);
    const reserva = await consultarReservaPorId(id);

    if (reserva === null) {
      res.status(404).json({ codigo: "recurso_no_encontrado", mensaje: "La reserva no existe.", detalle: {} });
      return;
    }
    if ((reserva.get("estado") as EstadoReserva) !== "pendiente") {
      res.status(409).json({ codigo: "reserva_no_pendiente", mensaje: "Solo se pueden eliminar reservas pendientes.", detalle: {} });
      return;
    }

    const eliminadas = await eliminarReservaPendiente(id);
    if (eliminadas === 0) {
      res.status(409).json({ codigo: "reserva_no_pendiente", mensaje: "La reserva dejó de estar pendiente.", detalle: {} });
      return;
    }
    res.status(204).send();
  } catch (error) {
    next(error);
  }
};

export const confirmarInterna: RequestHandler = async (_req,res,next)=>{ try { const r=await confirmarReservaInterna((res.locals.validated as any).body); res.status(r.creada?201:200).json(serializarReserva(r.reserva!)); } catch(e){ if((e as any).code==="conflicto_idempotencia") return void res.status(409).json({codigo:"conflicto_idempotencia",mensaje:"Datos distintos para el UUID.",detalle:{}}); next(e); } };
export const consultarOperacion: RequestHandler = async (req,res,next)=>{ try { const r=await consultarOperacionInterna(req.params.idOperacion); if(!r) return void res.status(404).json({codigo:"recurso_no_encontrado",mensaje:"La operación no existe.",detalle:{}}); res.json(serializarReserva(r)); } catch(e){next(e);} };
export const cancelarInterna: RequestHandler = async (req,res,next)=>{ try { const r=await cancelarReservaInterna(req.params.id,(res.locals.validated as any).body); if(!r) return void res.status(404).json({codigo:"recurso_no_encontrado",mensaje:"La reserva no existe.",detalle:{}}); res.json(serializarReserva(r)); } catch(e){ const c=(e as any).code; if(c==="conflicto_idempotencia"||c==="reserva_ya_cancelada") return void res.status(409).json({codigo:c,mensaje:"La operación no es válida.",detalle:{}}); next(e);} };
