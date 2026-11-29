# Initial private deployment. Run interactively with the Azure operator account.
$ErrorActionPreference = 'Stop'
$group = 'subete_gr'
$environmentName = 'cae-subete-reservas'
$registry = 'acrsubetereservas.azurecr.io'
$crudImage = "$registry/reservas-crud@sha256:16b9857393f9d6daf6efa71fb0e347e4684a83ab0927ff2b7362a858844e2e1d"
$midImage = "$registry/reservas-mid@sha256:eaf81dfee44c0dc09457dd4a709fc640bb5b500e32fd61b6247231d7c584ed20"

function Invoke-Az([string[]]$Arguments) {
    $result = & az @Arguments --only-show-errors
    if ($LASTEXITCODE -ne 0) { throw 'Falló la consulta de Azure CLI.' }
    $result
}

function Read-Password([string]$Prompt) {
    $secret = Read-Host $Prompt -AsSecureString
    $pointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secret)
    try {
        if (!$secret.Length) { throw 'La contraseña no puede estar vacía.' }
        [Runtime.InteropServices.Marshal]::PtrToStringBSTR($pointer)
    } finally {
        [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($pointer)
        $secret.Dispose()
    }
}

function Invoke-Arm($Method, $Uri, $Body) {
    $payload = $null
    try {
        $request = @{ Method = $Method; Uri = $Uri; Headers = $headers; UseBasicParsing = $true }
        if ($null -ne $Body) {
            $payload = [Text.Encoding]::UTF8.GetBytes(($Body | ConvertTo-Json -Depth 24 -Compress))
            $request.ContentType = 'application/json; charset=utf-8'
            $request.Body = $payload
        }
        $reply = Invoke-WebRequest @request
        if ($reply.Content) { return ($reply.Content | ConvertFrom-Json) }
    } catch {
        $http = if ($_.Exception.Response) { [int]$_.Exception.Response.StatusCode } else { 'sin respuesta' }
        throw "Azure ARM: $Method devolvió HTTP $http. Revisa el estado del recurso antes de repetir."
    } finally {
        if ($payload) { [Array]::Clear($payload, 0, $payload.Length) }
    }
}

function Database-Environment($User) {
    @(
        @{ name = 'DB_HOST'; value = 'subete-reservas-pg.postgres.database.azure.com' },
        @{ name = 'DB_PORT'; value = '5432' },
        @{ name = 'DB_NAME'; value = 'reservas_db' },
        @{ name = 'DB_USER'; value = $User },
        @{ name = 'DB_SSL'; value = 'true' },
        @{ name = 'DB_PASSWORD'; secretRef = 'db-password' }
    )
}

function New-Container($Image, $EnvironmentVariables) {
    @{ name = 'reservas'; image = $Image; env = $EnvironmentVariables; resources = @{ cpu = 0.25; memory = '0.5Gi' } }
}

function Wait-Resource($Kind, $Name) {
    for ($attempt = 0; $attempt -lt 45; $attempt++) {
        $resource = Invoke-Arm Get "$arm/$Kind/${Name}?$version"
        if ($resource.properties.provisioningState -eq 'Succeeded') { return $resource }
        if ($resource.properties.provisioningState -in @('Failed', 'Canceled')) { break }
        Start-Sleep -Seconds 5
    }
    throw "El recurso $Name no quedó listo. Revisa Azure antes de repetir."
}

function Start-Job($Name, $Image) {
    $execution = Invoke-Az @('containerapp','job','start','-g',$group,'-n',$Name,'--query','name','-o','tsv')
    if (!$execution) { throw "Azure no confirmó el inicio de $Name." }
    Write-Host "Ejecución: $execution"
    for ($attempt = 0; $attempt -lt 60; $attempt++) {
        $result = Invoke-Arm Get "$arm/jobs/$Name/executions/${execution}?$version"
        $status = $result.properties.status
        if ($status -in @('Failed', 'Stopped', 'Degraded')) { throw "$execution terminó en $status." }
        if ($status -eq 'Succeeded') {
            if ($result.properties.template.containers[0].image -ne $Image) { throw 'La ejecución usó un digest inesperado.' }
            Write-Host "Succeeded: $execution; $Image"
            return
        }
        Start-Sleep -Seconds 5
    }
    throw "$execution quedó sin estado terminal confirmado. No lo reinicies."
}

function New-Job($Name, $Container, $Secrets) {
    $body = @{
        location = 'northcentralus'; identity = $managedIdentity
        properties = @{
            environmentId = $environment; workloadProfileName = 'Consumption'
            configuration = @{
                triggerType = 'Manual'; replicaTimeout = 180; replicaRetryLimit = 0
                manualTriggerConfig = @{ parallelism = 1; replicaCompletionCount = 1 }
                registries = $registries; secrets = $Secrets
            }
            template = @{ containers = @($Container) }
        }
    }
    $null = Invoke-Arm Put "$arm/jobs/${Name}?$version" $body
    $null = Wait-Resource jobs $Name
}

function New-App($Name, $Port, $Container, $Secrets) {
    $body = @{
        location = 'northcentralus'; identity = $managedIdentity
        properties = @{
            environmentId = $environment; workloadProfileName = 'Consumption'
            configuration = @{
                activeRevisionsMode = 'Single'; registries = $registries; secrets = $Secrets
                ingress = @{ external = $false; targetPort = $Port; transport = 'auto'; allowInsecure = $false }
            }
            template = @{ containers = @($Container); scale = @{ minReplicas = 0; maxReplicas = 2 } }
        }
    }
    $null = Invoke-Arm Put "$arm/containerApps/${Name}?$version" $body
    $result = Wait-Resource containerApps $Name
    if ($result.properties.configuration.ingress.external -ne $false -or
        $result.properties.template.containers[0].image -ne $Container.image) {
        throw "Ingreso o imagen inesperados en $Name."
    }
    Write-Host "App: $Name; revisión: $($result.properties.latestRevisionName)"
    $result.properties.configuration.ingress.fqdn
}

function Set-DeploymentAccess {
    $principal = Invoke-Az @('identity','show','-g',$group,'-n','id-subete-github-cd','--query','principalId','-o','tsv')
    $roleName = 'Subete CD Reservas Job Runner'
    $actions = @('Microsoft.App/jobs/read','Microsoft.App/jobs/start/action','Microsoft.App/jobs/executions/read')
    $groupId = $workspace -replace '/providers/Microsoft.App$', ''
    $role = (Invoke-Az @('role','definition','list','--name',$roleName,'-o','json')) | ConvertFrom-Json
    if (!$role) {
        $definition = @{
            Name = $roleName; IsCustom = $true
            Description = 'Inicia y consulta únicamente Jobs de Reservas asignados por recurso.'
            Actions = $actions; NotActions = @(); DataActions = @(); NotDataActions = @()
            AssignableScopes = @($groupId)
        }
        # La definición contiene solo metadatos RBAC. No contiene credenciales.
        $tmp = [IO.Path]::GetTempFileName()
        try {
            [IO.File]::WriteAllText($tmp,($definition | ConvertTo-Json -Depth 6))
            $null = Invoke-Az @('role','definition','create','--role-definition',$tmp,'-o','none')
        } finally { Remove-Item -LiteralPath $tmp }
        $role = (Invoke-Az @('role','definition','list','--name',$roleName,'-o','json')) | ConvertFrom-Json
    }
    if (@($role).Count -ne 1 -or @($role.permissions).Count -ne 1 -or
        (Compare-Object $actions @($role.permissions[0].actions)) -or
        $role.permissions[0].dataActions -or $role.permissions[0].notActions -or
        $role.permissions[0].notDataActions -or
        (Compare-Object @($groupId) @($role.assignableScopes))) {
        throw 'El rol de Jobs existente no coincide con el alcance y acciones previstos.'
    }
    foreach ($name in @('caj-reservas-migracion','caj-reservas-smoke')) {
        $scope = "$workspace/jobs/$name"
        $null = Invoke-Az @('role','assignment','create','--assignee-object-id',$principal,'--assignee-principal-type','ServicePrincipal','--role',$role.name,'--scope',$scope,'-o','none')
    }
    foreach ($name in @('ca-reservas-crud-vnet','ca-reservas-mid-vnet')) {
        $scope = "$workspace/containerApps/$name"
        $null = Invoke-Az @('role','assignment','create','--assignee-object-id',$principal,'--assignee-principal-type','ServicePrincipal','--role','Subete CD Container App Deployer','--scope',$scope,'-o','none')
    }
    Write-Host 'RBAC de CD asignado a las dos apps y los dos Jobs específicos.'
}

$environment = Invoke-Az @('containerapp','env','show','-g',$group,'-n',$environmentName,'--query','id','-o','tsv')
$identity = Invoke-Az @('identity','show','-g',$group,'-n','id-subete-acr-pull','--query','id','-o','tsv')
$workspace = ($environment -replace '/managedEnvironments/[^/]+$', '')
$arm = "https://management.azure.com$workspace"
$version = 'api-version=2025-01-01'
$managedIdentity = @{ type = 'UserAssigned'; userAssignedIdentities = @{ "$identity" = @{} } }
$registries = @(@{ server = $registry; identity = $identity })
$present = Invoke-Az @('resource','list','-g',$group,'--query','[].name','-o','tsv')
foreach ($name in @('ca-reservas-crud-vnet','ca-reservas-mid-vnet','caj-reservas-migracion','caj-reservas-smoke')) {
    if ($present -contains $name) { throw "$name ya existe. Comprueba qué etapa terminó antes de continuar." }
}

$migration = Read-Password 'Contraseña de reservas_migracion'
$app = Read-Password 'Contraseña de reservas_app'
$random = New-Object byte[] 32
$rng = [Security.Cryptography.RandomNumberGenerator]::Create()
try { $rng.GetBytes($random) } finally { $rng.Dispose() }
$gatewaySecret = [Convert]::ToBase64String($random)
[Array]::Clear($random, 0, $random.Length)
$token = Invoke-Az @('account','get-access-token','--resource','https://management.azure.com/','--query','accessToken','-o','tsv')
$headers = @{ Authorization = "Bearer $token" }

try {
    $migrate = New-Container $crudImage (Database-Environment 'reservas_migracion')
    $migrate.command = @('node')
    $grant = @'
const {spawnSync}=require("node:child_process");
const migration=spawnSync("npm",["run","migrate:release"],{stdio:"inherit"});
if(migration.status!==0) process.exit(1);
const {sequelize}=require("./dist/config/database");
(async()=>{try {
  const [rows]=await sequelize.query("SELECT current_user='reservas_migracion' AND current_database()='reservas_db' AND (SELECT ssl FROM pg_stat_ssl WHERE pid=pg_backend_pid()) AS ok",{logging:false});
  if(rows[0]?.ok!==true) throw Error();
  await sequelize.query("GRANT SELECT ON TABLE public.reservas TO reservas_app",{logging:false});
  console.log("Migración verificada y SELECT concedido.");
} finally {await sequelize.close();}})().catch(()=>{console.error("Falló la comprobación TLS, el rol o el GRANT.");process.exitCode=1;});
'@
    $migrate.args = @('-e',$grant)
    New-Job 'caj-reservas-migracion' $migrate @(@{name='db-password';value=$migration})
    $migration = $null
    Start-Job 'caj-reservas-migracion' $crudImage

    $appSecrets = @(@{name='db-password';value=$app}, @{name='gateway-secret';value=$gatewaySecret})
    $crud = New-Container $crudImage ((Database-Environment 'reservas_app') + @(@{name='GATEWAY_INTERNAL_SECRET';secretRef='gateway-secret'}))
    $mid = New-Container $midImage @(@{ name='GATEWAY_INTERNAL_SECRET';secretRef='gateway-secret' })
    $crudHost = New-App 'ca-reservas-crud-vnet' 3001 $crud $appSecrets
    $midHost = New-App 'ca-reservas-mid-vnet' 3002 $mid @(@{name='gateway-secret';value=$gatewaySecret})

    # The pinned bootstrap image predates the extended smoke script in this PR.
    $smokeSource = Get-Content -Raw -Encoding UTF8 (Join-Path $PSScriptRoot '../../apps/reservas-crud/scripts/smoke-production.cjs')
    $smokeSource = $smokeSource.Replace('../dist/config/database', './dist/config/database')
    $smoke = New-Container $crudImage ((Database-Environment 'reservas_app') + @(
        @{name='GATEWAY_INTERNAL_SECRET';secretRef='gateway-secret'},
        @{name='SMOKE_CRUD_URL';value="https://$crudHost"},
        @{name='SMOKE_MID_URL';value="https://$midHost"}
    ))
    $smoke.command = @('node')
    $smoke.args = @('-e',$smokeSource)
    New-Job 'caj-reservas-smoke' $smoke $appSecrets
    Start-Job 'caj-reservas-smoke' $crudImage
    Set-DeploymentAccess
} finally {
    $migration = $null; $app = $null; $gatewaySecret = $null; $appSecrets = $null
    $headers = $null; $token = $null
}
