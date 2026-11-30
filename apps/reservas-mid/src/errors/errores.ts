export class ErrorNegocio extends Error {
  readonly codigo: string;
  readonly detalle: Record<string, unknown>;

  constructor(
    readonly status: number,
    codigo: string,
    mensaje: string,
    detalle: Record<string, unknown> = {}
  ) {
    super(mensaje);
    this.name = "ErrorNegocio";
    this.codigo = codigo;
    this.detalle = detalle;
  }
}
