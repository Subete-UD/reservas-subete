#Requires -Version 5.1
[CmdletBinding()]
param(
    [ValidateSet('Backup','Validate','RestorePublic','RestorePrivate')]
    [string]$Mode = 'Validate',
    [Parameter(Mandatory)][string]$BackupPath
)
$ErrorActionPreference = 'Stop'
$group = 'subete_gr'
$source = 'cae-subete-reservas'
$target = 'cae-subete-reservas-public'
$apps = @('ca-reservas-crud-vnet','ca-reservas-mid-vnet')
$jobs = @('caj-reservas-migracion','caj-reservas-smoke')
$api = '?api-version=2025-01-01'
$knownValues = '^(DB_(HOST|PORT|NAME|USER|SSL)|CRUD_PORT|MID_PORT|NODE_ENV|GATEWAY_(URL|CLIENT_ID|TOKEN_PATH|TOKEN_FORMAT|TIMEOUT_MS|READ_RETRIES)|SMOKE_(CRUD_URL|MID_URL|DB_MODE)|OPEN_METEO_[A-Z_]+|CANCELACION_TARDIA_MIN)$'

function Invoke-AzureCli([string[]]$Arguments) {
    $out = & az @Arguments --only-show-errors 2>$null
    if ($LASTEXITCODE -ne 0) { throw "Azure CLI fallo durante $($Arguments[0]) $($Arguments[1])." }
    $out
}
function Convert-Map($value) {
    if ($null -eq $value -or $value -is [string] -or $value -is [ValueType]) { return $value }
    if ($value -is [pscustomobject]) {
        $map = @{}
        foreach ($property in $value.PSObject.Properties) { $map[$property.Name] = Convert-Map $property.Value }
        return $map
    }
    if ($value -is [array]) { return ,@($value | ForEach-Object { Convert-Map $_ }) }
    return $value
}
function Repair-LegacyJobCommand($resource) {
    if ($resource.kind -ne 'jobs') { return }
    $container = $resource.body.properties.template.containers[0]
    $command = @($container.command)
    $arguments = @($container.args)
    if ($command.Count -eq 1 -and $command[0] -is [string] -and
        @($arguments | Where-Object { $_ -isnot [string] }).Count -eq 0) { return }
    if ($command.Count -ne 1 -or $command[0] -isnot [System.Collections.IDictionary] -or
        $command[0]['Length'] -ne 4 -or $arguments.Count -ne 2 -or
        $arguments[0] -isnot [System.Collections.IDictionary] -or $arguments[0]['Length'] -ne 2 -or
        $arguments[1] -isnot [System.Collections.IDictionary]) {
        throw "Comando no recuperable automaticamente: $($resource.name)."
    }
    $previousEncoding = [Console]::OutputEncoding
    try {
        [Console]::OutputEncoding = [Text.Encoding]::UTF8
        if ($resource.name -eq $jobs[0]) {
            $lines = git show 'affea7a:.github/scripts/bootstrap-reservas.ps1'
            if ($LASTEXITCODE) { throw 'No se pudo leer el bootstrap original.' }
            $original = [regex]::Match(($lines -join "`n"), '(?ms)^[ \t]*\$grant = @''\n(.*?)\n''@').Groups[1].Value
        } elseif ($resource.name -eq $jobs[1]) {
            $lines = git show 'affea7a:apps/reservas-crud/scripts/smoke-production.cjs'
            if ($LASTEXITCODE) { throw 'No se pudo leer el smoke original.' }
            $original = (($lines -join "`n") + "`n").Replace('../dist/config/database','./dist/config/database')
        }
    } finally { [Console]::OutputEncoding = $previousEncoding }
    if (!$original -or $original.Length -ne $arguments[1]['Length']) { throw "El origen no coincide con el respaldo de $($resource.name)." }
    $container.command = @('node')
    $container.args = @('-e',$original)
    Write-Host "Comando original recuperado desde Git: $($resource.name)."
}
function Arm($method, $id, $body = $null) {
    $params = @{ Method=$method; Uri="https://management.azure.com${id}$api"; Headers=$armHeaders; UseBasicParsing=$true; TimeoutSec=60 }
    if ($null -ne $body) {
        $params.ContentType = 'application/json'
        $params.Body = $body | ConvertTo-Json -Depth 60 -Compress
    }
    try {
        $reply = Invoke-WebRequest @params
        if ($reply.Content) { Convert-Map (ConvertFrom-Json $reply.Content) }
    }
    catch { throw "ARM $method fallo para $($id.Split('/')[-1]), HTTP $([int]$_.Exception.Response.StatusCode)." }
}
function Select-Keys($sourceObject, [string[]]$keys) {
    $result = @{}
    foreach ($key in $keys) {
        if ($null -ne $sourceObject[$key]) { $result[$key] = $sourceObject[$key] }
    }
    $result
}
function Wait-Ready($id) {
    for ($attempt = 0; $attempt -lt 120; $attempt++) {
        $item = Arm Get $id
        if ($item.properties.provisioningState -eq 'Succeeded') { return $item }
        if ($item.properties.provisioningState -in @('Failed','Canceled')) { throw "Aprovisionamiento fallido: $id" }
        Start-Sleep -Seconds 10
    }
    throw "Estado incierto despues del plazo: $id"
}
function Protect-Resource($item, $kind) {
    $p = $item.properties
    $configuration = Select-Keys $p.configuration @('activeRevisionsMode','ingress','registries','triggerType','replicaTimeout','replicaRetryLimit','manualTriggerConfig','dapr','identitySettings','maxInactiveRevisions')
    if ($item.identity.type -and $item.identity.type -ne 'UserAssigned') { throw "Identidad no prevista en $($item.name)." }
    if ($configuration.ingress.customDomains -or $p.template.volumes -or $p.template.initContainers) { throw "Dependencias adicionales en $($item.name). Revisar antes de continuar." }
    foreach ($registry in $configuration.registries) {
        if ($registry.server -ne 'acrsubetereservas.azurecr.io' -or -not $registry.identity -or $registry.passwordSecretRef) { throw 'Registro sin identidad prevista.' }
    }
    $secretMetadata = @(foreach ($secret in $p.configuration.secrets) {
        Select-Keys $secret @('name','identity','keyVaultUrl')
    })
    foreach ($container in $p.template.containers) {
        if ($container.image -notmatch '^acrsubetereservas\.azurecr\.io/reservas-(crud|mid)@sha256:[a-f0-9]{64}$') { throw "Imagen sin digest en $($item.name)." }
        if ($container.probes.httpGet.httpHeaders) { throw "Probe con cabeceras en $($item.name). Revisar antes de exportar." }
        $command = @($container.command | Where-Object { $_ })
        $arguments = @($container.args | Where-Object { $_ })
        if (@(($command + $arguments) | Where-Object { $_ -isnot [string] }).Count) { throw "Comando o argumentos no textuales en $($item.name)." }
        $invocation = ($command + $arguments) -join ' '
        $bootstrap = $kind -eq 'jobs' -and ($command -join ' ') -eq 'node' -and
            $arguments.Count -eq 2 -and $arguments[0] -ceq '-e' -and
            (($item.name -eq $jobs[0] -and $arguments[1].Length -eq 775) -or
             ($item.name -eq $jobs[1] -and $arguments[1].Length -eq 3085))
        if ($invocation -and !$bootstrap -and $invocation -notin @('npm run migrate:release','npm run smoke:production','npm run migrate:production')) { throw "Comando explicito no previsto en $($item.name)." }
        foreach ($e in $container.env) {
            if ($e.secretRef) {
                if ($e.name -match '^DB_' -and $item.name -eq $apps[1]) { throw 'El MID no debe recibir credenciales PostgreSQL.' }
                if ($e.secretRef -notin $secretMetadata.name) { throw "Referencia sin metadatos: $($item.name)/$($e.name)." }
                $e.Remove('value')
            } elseif ($e.name -notmatch $knownValues -or [string]$e.value -match '://[^/\s]+:[^/\s]+@|[?&](token|sig|key|password)=|eyJ[A-Za-z0-9_-]+\.') {
                throw "Variable literal no revisada: $($item.name)/$($e.name)."
            }
        }
    }
    if ($configuration.ingress) { $configuration.ingress.Remove('fqdn'); $configuration.ingress.Remove('traffic') }
    $configuration.secrets = $secretMetadata
    $properties = @{configuration=$configuration; template=$p.template}
    if ($p.workloadProfileName) { $properties.workloadProfileName=$p.workloadProfileName }
    if ($properties.template.Contains('revisionSuffix')) { $properties.template.Remove('revisionSuffix') }
    $body = @{location=$item.location; properties=$properties}
    if ($item.identity.type) {
        $ids = @{}
        foreach ($key in $item.identity.userAssignedIdentities.Keys) { $ids[$key] = @{} }
        $body.identity = @{type='UserAssigned'; userAssignedIdentities=$ids}
    }
    $roles = @(Invoke-AzureCli @('role','assignment','list','--scope',$item.id,'-o','json') | ConvertFrom-Json |
        Where-Object { $_.scope -eq $item.id } | ForEach-Object {
            if ($_.condition -or $_.delegatedManagedIdentityResourceId) { throw 'Asignacion RBAC con condiciones no prevista.' }
            @{principalId=$_.principalId; principalType=$_.principalType; roleDefinitionId=$_.roleDefinitionId}
        })
    @{kind=$kind; name=$item.name; body=$body; roles=$roles}
}

$subscription = Invoke-AzureCli @('account','show','--query','id','-o','tsv')
$prefix = "/subscriptions/$subscription/resourceGroups/$group/providers/Microsoft.App"
$armHeaders = @{Authorization='Bearer ' + (Invoke-AzureCli @('account','get-access-token','--resource','https://management.azure.com/','--query','accessToken','-o','tsv'))}
$publicSubnet = Invoke-AzureCli @('network','vnet','subnet','show','-g',$group,'--vnet-name','vnet-subete-reservas','-n','snet-containerapps-public','-o','json') | ConvertFrom-Json
if ($publicSubnet.addressPrefix -ne '10.221.32.128/26' -or 'Microsoft.App/environments' -notin $publicSubnet.delegations.serviceName) { throw 'Subred publica inesperada.' }

if ($Mode -eq 'Backup') {
    if (Test-Path -LiteralPath $BackupPath) { throw 'El respaldo ya existe. Usa una ruta nueva.' }
    $old = Arm Get "$prefix/managedEnvironments/$source"
    $attached = @(foreach ($kind in @('containerApps','jobs')) {
        (Arm Get "$prefix/$kind").value | Where-Object { $_.properties.environmentId -eq $old.id } | ForEach-Object { $_.name }
    })
    if (Compare-Object ($apps + $jobs | Sort-Object) ($attached | Sort-Object)) { throw 'El entorno contiene un inventario distinto del esperado.' }
    $envProps = $old.properties
    if ($envProps.customDomainConfiguration.dnsSuffix -or ($old.identity.type -notin @($null,'None')) -or $envProps.workloadProfiles.workloadProfileType -ne 'Consumption') { throw 'Entorno con configuracion no prevista.' }
    $envConfig = Select-Keys $envProps @('workloadProfiles','zoneRedundant','peerAuthentication','peerTrafficConfiguration')
    $envConfig.vnetConfiguration = Select-Keys $envProps.vnetConfiguration @('internal','infrastructureSubnetId','dockerBridgeCidr','platformReservedCidr','platformReservedDnsIP')
    $envConfig.appLogsConfiguration = @{destination=$envProps.appLogsConfiguration.destination}
    if ($envProps.appLogsConfiguration.destination -eq 'log-analytics') {
        $envConfig.appLogsConfiguration.logAnalyticsConfiguration = @{customerId=$envProps.appLogsConfiguration.logAnalyticsConfiguration.customerId}
    }
    $resources = @(
        foreach ($name in $apps) { Protect-Resource (Arm Get "$prefix/containerApps/$name") 'containerApps' }
        foreach ($name in $jobs) { Protect-Resource (Arm Get "$prefix/jobs/$name") 'jobs' }
    )
    $backup = @{subscription=$subscription; source=$source; target=$target; publicSubnet=$publicSubnet.id; environment=@{location=$old.location;properties=$envConfig}; resources=$resources}
    $backup | ConvertTo-Json -Depth 60 | Set-Content -LiteralPath $BackupPath -Encoding utf8
    Write-Host 'Respaldo de configuracion guardado. Las credenciales literales deben reintroducirse.'
    return
}

$backup = Convert-Map (Get-Content -LiteralPath $BackupPath -Raw | ConvertFrom-Json)
if ($backup.subscription -ne $subscription -or $backup.source -ne $source -or $backup.target -ne $target -or $backup.publicSubnet -ne $publicSubnet.id) { throw 'Respaldo de otro entorno o suscripcion.' }
if ($backup.resources.Count -ne 4 -or (Compare-Object ($apps + $jobs | Sort-Object) ($backup.resources.name | Sort-Object))) { throw 'Inventario de restauracion incompleto.' }
$expected = @{containerApps=$apps; jobs=$jobs}
foreach ($resource in $backup.resources) {
    if ($resource.name -notin $expected[$resource.kind]) { throw 'Tipo de recurso inesperado.' }
    Repair-LegacyJobCommand $resource
    foreach ($secret in $resource.body.properties.configuration.secrets) {
        if ($secret.Contains('value')) { throw 'El respaldo contiene valores de secreto.' }
        if (-not $secret.keyVaultUrl) { Write-Host "Se debe reintroducir: $($resource.name)/$($secret.name)" }
    }
}
if ($Mode -eq 'Validate') { Write-Host 'Inventario de restauracion validado.'; return }

$public = $Mode -eq 'RestorePublic'
$environmentName = if ($public) { $target } else { $source }
$environmentId = "$prefix/managedEnvironments/$environmentName"
$environment = $backup.environment
if ($public) {
    $remaining = @(Invoke-AzureCli @('containerapp','env','list','-g',$group,'--query',"[?name=='$source'].name",'-o','tsv'))
    if ($remaining.Count) { throw 'El entorno interno sigue presente. No se inicio la restauracion publica.' }
    $environment.properties.vnetConfiguration = @{ internal=$false; infrastructureSubnetId=$backup.publicSubnet }
    $environment.properties.publicNetworkAccess = 'Enabled'
}
$cdPrincipal = Invoke-AzureCli @('identity','show','-g',$group,'-n','id-subete-github-cd','--query','principalId','-o','tsv')
if (@($backup.resources.roles | Where-Object { $_.principalId -ne $cdPrincipal }).Count) { throw 'El respaldo contiene asignaciones directas de otra identidad. Revisar antes de restaurar.' }
if ($environment.properties.appLogsConfiguration.destination -eq 'log-analytics') {
    $lawId = Invoke-AzureCli @('monitor','log-analytics','workspace','show','-g',$group,'-n','law-subete','--query','customerId','-o','tsv')
    if ($lawId -ne $environment.properties.appLogsConfiguration.logAnalyticsConfiguration.customerId) { throw 'El workspace no coincide con el respaldo.' }
    $environment.properties.appLogsConfiguration.logAnalyticsConfiguration.sharedKey = Invoke-AzureCli @('monitor','log-analytics','workspace','get-shared-keys','-g',$group,'-n','law-subete','--query','primarySharedKey','-o','tsv')
}
$credentialCache = @{}
foreach ($resource in $backup.resources) {
    foreach ($secret in $resource.body.properties.configuration.secrets) {
        if ($secret.keyVaultUrl) { continue }
        $key = "$($resource.name)/$($secret.name)"
        if ($secret.name -eq 'gateway-secret') { $key = 'gateway-secret compartido por CRUD, MID y smoke' }
        if (-not $credentialCache.ContainsKey($key)) {
            $value = Read-Host "Introduce $key" -AsSecureString
            if (!$value.Length) { throw 'Credencial vacia.' }
            $credentialCache[$key] = [pscredential]::new('azure', $value)
        }
        $secret.value = $credentialCache[$key].GetNetworkCredential().Password
    }
}
$null = Arm Put $environmentId $environment
$readyEnvironment = Wait-Ready $environmentId
if ($readyEnvironment.properties.vnetConfiguration.internal -ne (-not $public) -or
    $readyEnvironment.properties.vnetConfiguration.infrastructureSubnetId -ne $environment.properties.vnetConfiguration.infrastructureSubnetId) {
    throw 'Red o alcance inesperado en el entorno restaurado.'
}
$urls = @{}
foreach ($resource in $backup.resources) {
    $id = "$prefix/$($resource.kind)/$($resource.name)"
    $body = $resource.body
    $body.properties.environmentId = $environmentId
    if ($resource.kind -eq 'containerApps') {
        $body.properties.configuration.ingress.external = $public
        $body.properties.configuration.ingress.allowInsecure = $false
    }
    if ($resource.name -eq $jobs[1]) {
        foreach ($e in $body.properties.template.containers.env) {
            if ($e.name -eq 'SMOKE_CRUD_URL') { $e.value = $urls[$apps[0]] }
            if ($e.name -eq 'SMOKE_MID_URL') { $e.value = $urls[$apps[1]] }
        }
    }
    $null = Arm Put $id $body
    $ready = Wait-Ready $id
    foreach ($role in $resource.roles) {
        $assigned = @(Invoke-AzureCli @('role','assignment','list','--scope',$id,'-o','json') | ConvertFrom-Json | Where-Object { $_.scope -eq $id -and $_.principalId -eq $role.principalId -and $_.roleDefinitionId -eq $role.roleDefinitionId })
        if (-not $assigned) {
            $null = Invoke-AzureCli @('role','assignment','create','--scope',$id,'--assignee-object-id',$role.principalId,'--assignee-principal-type',$role.principalType,'--role',$role.roleDefinitionId.Split('/')[-1],'-o','none')
        }
    }
    if ($resource.kind -eq 'containerApps') {
        $fqdn = $ready.properties.configuration.ingress.fqdn
        if (-not $fqdn -or $ready.properties.configuration.ingress.external -ne $public) { throw "Ingreso inesperado: $($resource.name)." }
        $urls[$resource.name] = "https://$fqdn"
        Write-Host "$($resource.name): $($urls[$resource.name])"
    }
    Write-Host "Aprovisionado: $($resource.name)"
}
