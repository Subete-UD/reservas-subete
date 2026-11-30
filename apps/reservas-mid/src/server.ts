import dotenv from "dotenv";
import { createApp } from "./app";
import { crearServiciosReservasDesdeEnv } from "./config/servicios";

dotenv.config();

const PORT = Number(process.env.MID_PORT) || 3002;
const servicios = crearServiciosReservasDesdeEnv();
const app = createApp({ servicios });

app.listen(PORT, () => {
  console.log(`Reservas MID running on port ${PORT}`);
});
