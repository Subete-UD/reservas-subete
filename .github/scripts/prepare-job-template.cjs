const { readFileSync } = require("node:fs");

const databaseVariables = ["DB_HOST", "DB_PORT", "DB_NAME", "DB_USER", "DB_SSL"];
const requirements = new Map([
  ["migrate:release", { variables: databaseVariables, secrets: ["DB_PASSWORD"] }],
  ["smoke:production", {
    variables: [...databaseVariables, "SMOKE_CRUD_URL", "SMOKE_MID_URL"],
    secrets: ["DB_PASSWORD", "GATEWAY_INTERNAL_SECRET"]
  }]
]);

function nonempty(value) {
  return typeof value === "string" && value.trim().length > 0;
}

function prepareJobTemplate(template, image, script) {
  const required = requirements.get(script);
  if (!required) throw new Error("Comando de Job no permitido.");
  if (!/^[^\s@]+@sha256:[a-f0-9]{64}$/.test(image)) {
    throw new Error("La imagen del Job debe estar fijada por digest SHA-256.");
  }

  const containers = template?.containers;
  const target = Array.isArray(containers)
    ? containers.filter((container) => container?.name === "reservas")
    : [];
  if (target.length !== 1) {
    throw new Error("La plantilla debe contener exactamente un contenedor llamado reservas.");
  }

  const container = target[0];
  const env = Array.isArray(container.env) ? container.env : [];
  const requiredNames = [...required.variables, ...required.secrets];
  const invalid = requiredNames.filter((name) => {
    const entries = env.filter((entry) => entry?.name === name);
    if (entries.length !== 1) return true;
    const [entry] = entries;
    const hasValue = nonempty(entry.value);
    const hasReference = nonempty(entry.secretRef);
    return required.secrets.includes(name) ? !hasReference || hasValue : hasReference === hasValue;
  });
  if (invalid.length) {
    throw new Error(`Variables obligatorias ausentes o inválidas: ${invalid.join(", ")}.`);
  }

  return {
    ...template,
    containers: containers.map((entry) => entry === container
      ? { ...entry, image, command: ["npm"], args: ["run", script] }
      : entry)
  };
}

if (require.main === module) {
  let template;
  try {
    template = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    console.error("No se pudo leer la plantilla JSON del Job.");
    process.exitCode = 1;
  }
  if (!process.exitCode) {
    try {
      process.stdout.write(JSON.stringify(prepareJobTemplate(template, process.argv[2], process.argv[3])));
    } catch (error) {
      console.error(error.message);
      process.exitCode = 1;
    }
  }
}

module.exports = { prepareJobTemplate };
