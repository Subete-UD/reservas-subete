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

assert_main() {
  local remote_ref
  remote_ref=$(git ls-remote --exit-code origin refs/heads/main)
  if [[ "${remote_ref%%$'\t'*}" != "$RELEASE_SHA" ]]; then
    echo "El commit de este PR ya no es la punta de main. Se detiene este despliegue."
    return 1
  fi
}

preflight() {
  local app job app_environment job_environment
  app_environment=$(az_app show --name "$AZURE_CRUD_APP" --query properties.environmentId -o tsv)
  [[ -n "$app_environment" && "$app_environment" != None ]]
  for app in "$AZURE_CRUD_APP" "$AZURE_MID_APP"; do
    [[ "$(az_app show --name "$app" --query properties.environmentId -o tsv)" == "$app_environment" ]]
    [[ "$(az_app show --name "$app" --query properties.configuration.activeRevisionsMode -o tsv)" == Single ]]
    [[ "$(az_app show --name "$app" --query properties.configuration.ingress.external -o tsv)" == false ]]
    local previous
    previous=$(az_app show --name "$app" --query properties.latestReadyRevisionName -o tsv)
    printf -- '- Revisión lista anterior de %s: `%s`\n' "$app" "$previous" >> "$GITHUB_STEP_SUMMARY"
  done
  for job in "$AZURE_MIGRATION_JOB" "$AZURE_SMOKE_JOB"; do
    job_environment=$(az_app job show --name "$job" --query properties.environmentId -o tsv)
    [[ "$job_environment" == "$app_environment" ]]
    [[ "$(az_app job show --name "$job" --query properties.configuration.triggerType -o tsv)" == Manual ]]
  done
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

run_job() {
  local job=$1 script=$2 execution status attempt
  execution=$(az_app job start --name "$job" --image "$crud_image" \
    --command npm --args run "$script" --query name -o tsv)
  [[ -n "$execution" && "$execution" != None ]]
  printf -- '- Ejecución de %s: `%s`\n' "$job" "$execution" >> "$GITHUB_STEP_SUMMARY"
  for ((attempt = 0; attempt < 60; attempt++)); do
    status=$(az_app job execution show --name "$job" --job-execution-name "$execution" \
      --query properties.status -o tsv)
    case "$status" in
      Succeeded) return 0 ;;
      Failed|Stopped) echo "La tarea $job terminó con estado $status."; return 1 ;;
    esac
    sleep 10
  done
  echo "La tarea $job excedió el plazo de espera. Confirma su estado antes de repetir."
  return 1
}

deploy_app() {
  local app=$1 image=$2 revision ready attempt
  revision=$(az_app update --name "$app" --image "$image" \
    --revision-suffix "$revision_suffix" --query properties.latestRevisionName -o tsv)
  [[ "$revision" == "$app--$revision_suffix" ]]
  printf -- '- Revisión solicitada de %s: `%s`\n' "$app" "$revision" >> "$GITHUB_STEP_SUMMARY"
  for ((attempt = 0; attempt < 36; attempt++)); do
    ready=$(az_app show --name "$app" --query properties.latestReadyRevisionName -o tsv)
    if [[ "$ready" == "$revision" ]]; then
      return 0
    fi
    sleep 10
  done
  echo "La revisión nueva de $app no quedó lista dentro del plazo."
  return 1
}

phase=preflight
trap 'rc=$?; if ((rc != 0)); then printf "\nFallo en %s. No se realizó reversión automática.\n" "$phase" >> "$GITHUB_STEP_SUMMARY"; fi' EXIT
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

phase=migracion
run_job "$AZURE_MIGRATION_JOB" migrate:release

phase=despliegue
revision_suffix="gh-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}"
deploy_app "$AZURE_CRUD_APP" "$crud_image"
deploy_app "$AZURE_MID_APP" "$mid_image"

phase=prueba_de_humo
run_job "$AZURE_SMOKE_JOB" smoke:production
printf '\nAmbas APIs respondieron 200 en /health. Commit: `%s`.\n' "$RELEASE_SHA" >> "$GITHUB_STEP_SUMMARY"
