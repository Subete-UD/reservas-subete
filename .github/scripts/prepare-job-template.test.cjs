const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { join } = require("node:path");
const { test } = require("node:test");
const { prepareJobTemplate } = require("./prepare-job-template.cjs");

const image = `registry.example/reservas-crud@sha256:${"a".repeat(64)}`;
const plain = (name, value) => ({ name, value });
const secret = (name, secretRef) => ({ name, secretRef });

function fixture(smoke = false) {
  const env = [
    plain("DB_HOST", "pg.example"), plain("DB_PORT", "5432"), plain("DB_NAME", "test"),
    plain("DB_USER", "test-role"), plain("DB_SSL", "true"), secret("DB_PASSWORD", "db-password")
  ];
  if (smoke) {
    env.push(plain("SMOKE_CRUD_URL", "https://crud.example"), plain("SMOKE_MID_URL", "https://mid.example"),
      secret("GATEWAY_INTERNAL_SECRET", "gateway-secret"));
  }
  return {
    containers: [
      { name: "sidecar", image: "sidecar:test" },
      {
        name: "reservas", image: "crud:bootstrap", command: ["node"], args: ["bootstrap.cjs"],
        resources: { cpu: 0.25, memory: "0.5Gi" },
        volumeMounts: [{ volumeName: "fixture", mountPath: "/test" }],
        env
      }
    ],
    initContainers: [{ name: "init", image: "init:test" }],
    volumes: [{ name: "fixture", storageType: "EmptyDir" }]
  };
}

for (const script of ["migrate:release", "smoke:production"]) {
  test(`${script} conserva toda la plantilla excepto imagen y comando del contenedor reservas`, () => {
    const original = fixture(script === "smoke:production");
    const expected = structuredClone(original);
    Object.assign(expected.containers[1], { image, command: ["npm"], args: ["run", script] });
    const originalSnapshot = structuredClone(original);

    const result = spawnSync(process.execPath, [join(__dirname, "prepare-job-template.cjs"), image, script],
      { input: JSON.stringify(original), encoding: "utf8" });

    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.deepEqual(JSON.parse(result.stdout), expected);
    assert.deepEqual(prepareJobTemplate(original, image, script), expected);
    assert.deepEqual(original, originalSnapshot);
  });
}

test("rechaza omisiones en ambos Jobs y referencias secretas vacías o duplicadas", () => {
  for (const [script, variable] of [
    ["migrate:release", "DB_HOST"], ["smoke:production", "SMOKE_MID_URL"]
  ]) {
    const template = fixture(script === "smoke:production");
    const container = template.containers[1];
    container.env = container.env.filter(({ name }) => name !== variable);
    assert.throws(() => prepareJobTemplate(template, image, script), new RegExp(variable));
  }
  const smoke = fixture(true);
  smoke.containers[1].env.find(({ name }) => name === "GATEWAY_INTERNAL_SECRET").secretRef = "";
  assert.throws(() => prepareJobTemplate(smoke, image, "smoke:production"), /GATEWAY_INTERNAL_SECRET/);
  const migration = fixture();
  migration.containers[1].env.push(secret("DB_PASSWORD", "another-test-secret"));
  assert.throws(() => prepareJobTemplate(migration, image, "migrate:release"), /DB_PASSWORD/);
});

test("rechaza contraseñas literales sin imprimirlas ni emitir la plantilla", () => {
  const template = fixture();
  const password = template.containers[1].env.find(({ name }) => name === "DB_PASSWORD");
  delete password.secretRef;
  password.value = "fixture-value-must-not-be-printed";
  const result = spawnSync(process.execPath, [
    join(__dirname, "prepare-job-template.cjs"), image, "migrate:release"
  ], { input: JSON.stringify(template), encoding: "utf8" });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /DB_PASSWORD/);
  assert.doesNotMatch(result.stderr, /fixture-value-must-not-be-printed/);
});

test("rechaza un nombre de contenedor inesperado y una imagen sin digest", () => {
  const template = fixture();
  template.containers[1].name = "unexpected";
  assert.throws(() => prepareJobTemplate(template, image, "migrate:release"), /contenedor llamado reservas/);
  assert.throws(() => prepareJobTemplate(fixture(), "crud:latest", "migrate:release"), /digest SHA-256/);
});
