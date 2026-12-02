#!/usr/bin/env bash
set -euo pipefail

: "${AZURE_MIGRATION_JOB:?Falta RESERVAS_MIGRATION_JOB}"
: "${AZURE_SMOKE_JOB:?Falta RESERVAS_SMOKE_JOB}"
[[ "$AZURE_MIGRATION_JOB" != "$AZURE_SMOKE_JOB" ]]
[[ "$RELEASE_SHA" =~ ^[0-9a-f]{40}$ ]]
[[ "$(git rev-parse HEAD)" == "$RELEASE_SHA" ]]

az_app() {
  az containerapp "$@" --resource-group "$AZURE_RESOURCE_GROUP" --only-show-errors
}

public_origin() {
  local fqdn
  fqdn=$(az_app show --name "$1" --query properties.configuration.ingress.fqdn -o tsv)
  [[ "$fqdn" =~ ^[a-z0-9.-]+\.azurecontainerapps\.io$ && "$fqdn" != *.internal.* ]] || return 1
  printf 'https://%s' "$fqdn"
}

public_status() {
  curl --silent --show-error --connect-timeout 8 --max-time 25 \
    --retry 2 --retry-delay 2 --retry-max-time 70 \
    --output /dev/null --write-out '%{http_code}' "$1"
}

assert_main() {
  local remote_ref
  remote_ref=$(git ls-remote --exit-code origin refs/heads/main)
  if [[ "${remote_ref%%$'\t'*}" != "$RELEASE_SHA" ]]; then
    echo "El SHA del despliegue ya no es la punta de main. Se detiene este despliegue."
    return 1
  fi
}

preflight() {
  local app job app_environment job_environment
  app_environment=$(az_app show --name "$AZURE_CRUD_APP" --query properties.environmentId -o tsv)
  [[ "${app_environment##*/}" == "$AZURE_CONTAINER_APPS_ENVIRONMENT" ]]
  for app in "$AZURE_CRUD_APP" "$AZURE_MID_APP"; do
    [[ "$(az_app show --name "$app" --query properties.environmentId -o tsv)" == "$app_environment" ]]
    [[ "$(az_app show --name "$app" --query properties.configuration.activeRevisionsMode -o tsv)" == Single ]]
    [[ "$(az_app show --name "$app" --query properties.configuration.ingress.external -o tsv)" == true ]]
    [[ "$(az_app show --name "$app" --query properties.configuration.ingress.allowInsecure -o tsv)" == false ]]
    local previous
    previous=$(az_app show --name "$app" --query properties.latestReadyRevisionName -o tsv)
    printf -- '- Revisión lista anterior de %s: `%s`\n' "$app" "$previous" >> "$GITHUB_STEP_SUMMARY"
  done
  for job in "$AZURE_MIGRATION_JOB" "$AZURE_SMOKE_JOB"; do
    job_environment=$(az_app job show --name "$job" --query properties.environmentId -o tsv)
    [[ "$job_environment" == "$app_environment" ]]
    [[ "$(az_app job show --name "$job" --query properties.configuration.triggerType -o tsv)" == Manual ]]
  done
  local smoke_crud_url smoke_mid_url crud_origin mid_origin
  crud_origin=$(public_origin "$AZURE_CRUD_APP") || return 1
  mid_origin=$(public_origin "$AZURE_MID_APP") || return 1
  smoke_crud_url=$(az_app job show --name "$AZURE_SMOKE_JOB" --query "properties.template.containers[?name=='reservas'].env[] | [?name=='SMOKE_CRUD_URL'].value" -o tsv)
  smoke_mid_url=$(az_app job show --name "$AZURE_SMOKE_JOB" --query "properties.template.containers[?name=='reservas'].env[] | [?name=='SMOKE_MID_URL'].value" -o tsv)
  if [[ "$smoke_crud_url" != "$crud_origin" || "$smoke_mid_url" != "$mid_origin" ]]; then
    echo "Las URLs de smoke no coinciden con los ingresos públicos del despliegue."
    return 1
  fi
  [[ "$(az_app job show --name "$AZURE_MIGRATION_JOB" --query properties.configuration.manualTriggerConfig.parallelism -o tsv)" == 1 ]]
  [[ "$(az_app job show --name "$AZURE_MIGRATION_JOB" --query properties.configuration.replicaRetryLimit -o tsv)" == 0 ]]
  local running
  running=$(az_app job execution list --name "$AZURE_MIGRATION_JOB" \
    --query "[?properties.status!='Succeeded' && properties.status!='Failed' && properties.status!='Stopped'].name" -o tsv)
  if [[ -n "$running" ]]; then
    echo "Existe una ejecución de migración con estado no terminal."
    return 1
  fi
}

prepare_job_template() {
  local job=$1 script=$2 template_file=$3
  # Azure CLI lee JSON como YAML. Enviar solo properties.template conserva el resto del Job.
  if ! az_app job show --name "$job" --query properties.template -o json 2>/dev/null \
    | node .github/scripts/prepare-job-template.cjs "$crud_image" "$script" > "$template_file"; then
    echo "No se pudo preparar la plantilla de $job."
    return 1
  fi
}

run_job() {
  local job=$1 template_file=$2 execution status attempt actual_image
  if ! execution=$(az_app job start --name "$job" --yaml "$template_file" --query name -o tsv 2>/dev/null); then
    echo "Azure no confirmó el inicio de $job. Comprueba sus ejecuciones antes de repetir."
    return 1
  fi
  [[ -n "$execution" && "$execution" != None ]]
  printf -- '- Ejecución de %s: `%s`\n' "$job" "$execution" >> "$GITHUB_STEP_SUMMARY"
  for ((attempt = 0; attempt < 60; attempt++)); do
    status=$(az_app job execution show --name "$job" --job-execution-name "$execution" \
      --query properties.status -o tsv)
    case "$status" in
      Succeeded)
        actual_image=$(az_app job execution show --name "$job" --job-execution-name "$execution" \
          --query "properties.template.containers[?name=='reservas'].image | [0]" -o tsv)
        [[ "$actual_image" == "$crud_image" ]] || { echo "Digest inesperado en $job."; return 1; }
        printf -- '- Job completado con imagen verificada: `%s`\n' "$actual_image" >> "$GITHUB_STEP_SUMMARY"
        return 0 ;;
      Failed|Stopped|Degraded) echo "La tarea $job terminó con estado $status."; return 1 ;;
    esac
    sleep 10
  done
  echo "La tarea $job excedió el plazo de espera. Confirma su estado antes de repetir."
  return 1
}

deploy_app() {
  local app=$1 image=$2 revision ready attempt actual_image
  revision=$(az_app update --name "$app" --image "$image" \
    --revision-suffix "$revision_suffix" --query properties.latestRevisionName -o tsv)
  [[ "$revision" == "$app--$revision_suffix" ]]
  printf -- '- Revisión solicitada de %s: `%s`\n' "$app" "$revision" >> "$GITHUB_STEP_SUMMARY"
  for ((attempt = 0; attempt < 36; attempt++)); do
    ready=$(az_app show --name "$app" --query properties.latestReadyRevisionName -o tsv)
    if [[ "$ready" == "$revision" ]]; then
      actual_image=$(az_app revision show --name "$app" --revision "$revision" --query "properties.template.containers[0].image" -o tsv)
      [[ "$actual_image" == "$image" ]] || { echo "Digest inesperado en $revision."; return 1; }
      return 0
    fi
    sleep 10
  done
  echo "La revisión nueva de $app no quedó lista dentro del plazo."
  return 1
}

phase=preflight
job_templates=""
cleanup() {
  local rc=$?
  if [[ -n "$job_templates" ]]; then
    rm -f -- "$job_templates/migration.yaml" "$job_templates/smoke.yaml"
    rmdir -- "$job_templates"
  fi
  if ((rc != 0)); then
    printf "\nFallo en %s. No se realizó reversión automática.\n" "$phase" >> "$GITHUB_STEP_SUMMARY"
  fi
}
trap cleanup EXIT
assert_main
preflight

phase=publicacion
az acr login --name "$AZURE_ACR" --only-show-errors
crud_image="$AZURE_ACR_LOGIN_SERVER/reservas-crud:$RELEASE_SHA"
mid_image="$AZURE_ACR_LOGIN_SERVER/reservas-mid:$RELEASE_SHA"
docker build -f apps/reservas-crud/Dockerfile -t "$crud_image" .
docker build -f apps/reservas-mid/Dockerfile -t "$mid_image" .
assert_main
docker push "$crud_image"
docker push "$mid_image"

pinned_image() {
  local repository=$1 digest
  digest=$(az acr repository show --name "$AZURE_ACR" --image "$repository:$RELEASE_SHA" --query digest -o tsv)
  [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]] || return 1
  printf '%s/%s@%s' "$AZURE_ACR_LOGIN_SERVER" "$repository" "$digest"
}
crud_image=$(pinned_image reservas-crud)
mid_image=$(pinned_image reservas-mid)
printf -- '- Commit: `%s`\n- CRUD: `%s`\n- MID: `%s`\n' "$RELEASE_SHA" "$crud_image" "$mid_image" >> "$GITHUB_STEP_SUMMARY"
assert_main

phase=plantillas_de_jobs
job_templates=$(mktemp -d)
prepare_job_template "$AZURE_MIGRATION_JOB" migrate:release "$job_templates/migration.yaml"
prepare_job_template "$AZURE_SMOKE_JOB" smoke:production "$job_templates/smoke.yaml"
assert_main

phase=migracion
run_job "$AZURE_MIGRATION_JOB" "$job_templates/migration.yaml"

phase=despliegue
revision_suffix="gh-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
deploy_app "$AZURE_CRUD_APP" "$crud_image"
deploy_app "$AZURE_MID_APP" "$mid_image"

phase=prueba_de_humo
run_job "$AZURE_SMOKE_JOB" "$job_templates/smoke.yaml"
for app in "$AZURE_CRUD_APP" "$AZURE_MID_APP"; do
  origin=$(public_origin "$app")
  [[ "$(public_status "$origin/health")" == 200 ]]
  [[ "$(public_status "$origin/reservas")" == 401 ]]
  printf -- '- Ingreso HTTPS %s: salud 200, petición directa protegida 401.\n' "$app" >> "$GITHUB_STEP_SUMMARY"
done
printf '\nAmbas APIs respondieron 200 en /health. Commit: `%s`.\n' "$RELEASE_SHA" >> "$GITHUB_STEP_SUMMARY"
