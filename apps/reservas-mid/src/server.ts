import dotenv from "dotenv";
import { createApp } from "./app";
import { crearServiciosReservasDesdeEnv } from "./config/servicios";

dotenv.config();

const PORT = Number(process.env.MID_PORT) || 3002;
const gatewayConfigurado = ["GATEWAY_URL", "GATEWAY_CLIENT_ID", "GATEWAY_CLIENT_SECRET"]
  .some((nombre) => process.env[nombre]?.trim());

const servicios = gatewayConfigurado ? crearServiciosReservasDesdeEnv() : undefined;
const app = createApp(undefined, servicios);

app.listen(PORT, () => {
  console.log(`Reservas MID running on port ${PORT}`);
});
