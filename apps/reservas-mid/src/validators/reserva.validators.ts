import { z } from "zod";

const MAX_CUPOS = 2_147_483_647;
const MAX_CAMPO = 100;
const MAX_ERROR_CAMPO = 100;
const MAX_ERRORES = 20;
const REGEX_ID_SEGURO = /^[^\s\x00-\x1f\x7f]+$/;

export const CODIGO_SOLICITUD_INVALIDA = "solicitud_invalida";

export interface ErrorValidacion {
  campo: string;
  motivo: string;
}

function limitarCampo(campo: string): string {
  const texto = campo || "solicitud";
  return texto.length > MAX_ERROR_CAMPO ? texto.slice(0, MAX_ERROR_CAMPO) : texto;
}

function motivoIssue(issue: z.ZodIssue): string {
  if (issue.code === "unrecognized_keys") {
    return "Campos no permitidos.";
  }
  if (issue.code === "invalid_type") {
    if (issue.expected === "string") return "Debe ser una cadena.";
    if (issue.expected === "number") return "Debe ser un número.";
    if (issue.expected === "integer") return "Debe ser un entero.";
    if (issue.expected === "object") return "Debe ser un objeto.";
    return "Tipo de dato inválido.";
  }
  if (issue.code === "too_small") {
    if (issue.origin === "string") return "No puede estar vacío.";
    return "Valor fuera del rango permitido.";
  }
  if (issue.code === "too_big") {
    if (issue.origin === "string") return "Supera la longitud máxima permitida.";
    return "Valor fuera del rango permitido.";
  }
  if (issue.code === "invalid_value") return "Valor no permitido.";
  if (issue.code === "custom" && typeof issue.message === "string" && issue.message) {
    return issue.message;
  }
  return "Valor inválido.";
}

export function formatearErroresZod(error: z.ZodError): ErrorValidacion[] {
  const errores: ErrorValidacion[] = [];
  for (const issue of error.issues) {
    if (errores.length >= MAX_ERRORES) break;

    if (issue.code === "unrecognized_keys") {
      for (const clave of issue.keys) {
        if (errores.length >= MAX_ERRORES) break;
        errores.push({ campo: limitarCampo(clave), motivo: "Campos no permitidos." });
      }
      continue;
    }

    errores.push({
      campo: limitarCampo(issue.path.map(String).join(".")),
      motivo: motivoIssue(issue)
    });
  }
  return errores.length > 0 ? errores : [{ campo: "solicitud", motivo: "Valor inválido." }];
}

const idSchema = z
  .string({ message: "Debe ser una cadena." })
  .min(1, "No puede estar vacío.")
  .max(MAX_CAMPO, "Supera la longitud máxima permitida.")
  .regex(REGEX_ID_SEGURO, "Contiene caracteres no permitidos.")
  .refine((id) => id !== "." && id !== "..", "Identificador no permitido.");

const textoUbicacionSchema = z
  .string({ message: "Debe ser una cadena." })
  .trim()
  .min(1, "No puede estar vacío.")
  .max(200, "Supera la longitud máxima permitida.");

export const solicitudReservaSchema = z
  .object({
    rutaId: idSchema,
    pasajeroId: idSchema,
    cupos: z
      .number({ message: "Debe ser un número." })
      .int("Debe ser un entero.")
      .min(1, "Debe ser mayor o igual a 1.")
      .max(MAX_CUPOS, "Supera el número máximo de cupos."),
    abordaje: textoUbicacionSchema,
    descenso: textoUbicacionSchema
  })
  .strict();

export const reservaIdParamsSchema = z
  .object({ id: idSchema })
  .strict();

export type SolicitudReserva = z.infer<typeof solicitudReservaSchema>;
