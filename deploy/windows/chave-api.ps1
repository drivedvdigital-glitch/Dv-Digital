# Liga a API de integracao do D&VFly nesta VM (docs\API.md), ou troca a chave.
#
# A chave e gerada AQUI (32 bytes aleatorios), gravada no app\.env, o app
# reinicia e o /healthz confirma que a API ficou de pe. A chave vai para a
# area de transferencia - na tela aparece so o tamanho e os 4 ultimos
# caracteres, porque o que aparece na tela acaba num print.

# Precisa de administrador (reinicia a tarefa do app e grava em C:\dvfly).
# Em vez de "#Requires -RunAsAdministrator", que so recusa e manda o operador
# abrir outra janela, o script pede a elevacao sozinho: a janela nova (UAC)
# roda o mesmo arquivo e fica aberta no fim (-NoExit) para a resposta ser lida.
$principal = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    Write-Host '  Pedindo permissao de administrador (clique Sim na janela do Windows)...' -ForegroundColor Cyan
    Start-Process powershell.exe -Verb RunAs -ArgumentList @('-NoExit', '-ExecutionPolicy', 'Bypass', '-File', "`"$PSCommandPath`"")
    return
}

$ErrorActionPreference = 'Stop'
$Raiz = 'C:\dvfly'
$ArquivoEnv = Join-Path $Raiz 'app\.env'

function Passo($texto) {
    Write-Host ''
    Write-Host "== $texto" -ForegroundColor Green
}

if (-not (Test-Path $ArquivoEnv)) {
    throw "Nao achei $ArquivoEnv. Rode o instalador primeiro (docs\HOSPEDAGEM.md)."
}
. (Join-Path $Raiz 'deploy\windows\comum.ps1')

function Resumo($chave) {
    return "$($chave.Length) caracteres, terminando em ...$($chave.Substring($chave.Length - 4))"
}

Write-Host ''
Write-Host '  D&VFly - chave da API de integracao' -ForegroundColor Cyan
Write-Host ''
Write-Host '  Com esta chave, um script seu cria e publica paginas sem abrir o editor.'
Write-Host '  Ela publica nas lojas de producao: guarde so no servidor e no seu script.'
Write-Host ''

$linhas = @(Get-Content $ArquivoEnv)
$atual = ''
foreach ($l in $linhas) {
    if ($l -match '^\s*DVFLY_API_KEY\s*=\s*"?([^"]*)"?\s*$') { $atual = $Matches[1].Trim() }
}

# Enter que sobrou do comando colado nao e resposta de ninguem - e aqui ele
# TROCARIA a chave e derrubaria o script que usa a antiga.
try { $Host.UI.RawUI.FlushInputBuffer() } catch { }

if ($atual -ne '') {
    Write-Host "  Ja existe uma chave ($(Resumo $atual))." -ForegroundColor Yellow
    Write-Host '  Enter  = copiar a chave atual para a area de transferencia (nada muda)'
    Write-Host '  TROCAR = gerar outra (o script que usa a atual para de funcionar na hora)'
    Write-Host '  DESLIGAR = apagar a chave (a API deixa de existir)'
    $escolha = (Read-Host '  sua escolha').Trim().ToUpper()
    if ($escolha -eq '') {
        Set-Clipboard -Value $atual
        Write-Host ''
        Write-Host '  Copiada. Cole na variavel DVFLY_API_KEY do computador que roda o script.' -ForegroundColor Green
        Write-Host ''
        return
    }
    if ($escolha -ne 'TROCAR' -and $escolha -ne 'DESLIGAR') {
        Write-Host ''
        Write-Host '  Nada mudou.' -ForegroundColor Cyan
        Write-Host ''
        return
    }
    $nova = if ($escolha -eq 'DESLIGAR') { '' } else { $null }
} else {
    $nova = $null
}

if ($null -eq $nova) {
    $bytes = New-Object byte[] 32
    [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
    # base64url: sem + / = (nada para escapar num cabecalho ou no .env).
    $nova = [Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_')
}

Passo 'Escrevendo no app\.env'
$linhaNova = 'DVFLY_API_KEY="' + $nova + '"'
if ($linhas -match '^\s*DVFLY_API_KEY\s*=') {
    $linhas = $linhas | ForEach-Object {
        if ($_ -match '^\s*DVFLY_API_KEY\s*=') { $linhaNova } else { $_ }
    }
} else {
    $linhas += $linhaNova
}
Set-Content -Path $ArquivoEnv -Value $linhas -Encoding ASCII
Write-Host '   escrita.'

# O app le o .env quando sobe: sem reiniciar, a chave fica no arquivo e o
# processo continua com a anterior.
Passo 'Reiniciando o app para ele ler a chave'
$porta = PortaDoRunner $Raiz '3000'
PararApp $porta
IniciarApp
$ok = EsperarApp $porta 15

Write-Host ''
if (-not $ok) {
    Write-Host '  O app nao respondeu depois de reiniciar.' -ForegroundColor Red
    MostrarLog $Raiz 25
    return
}

# A prova sai do proprio app, nao da nossa expectativa.
$saude = (Invoke-WebRequest -Uri "http://127.0.0.1:$porta/healthz" -UseBasicParsing -TimeoutSec 8).Content
$ligada = $saude -match '"apiDeIntegracao":true'

if ($nova -eq '' -and -not $ligada) {
    Write-Host '  API DESLIGADA. /api/v1 responde 404.' -ForegroundColor Yellow
} elseif ($nova -ne '' -and $ligada) {
    # Prova de ponta a ponta: a chave nova abre a porta.
    $teste = $null
    try {
        $teste = Invoke-WebRequest -Uri "http://127.0.0.1:$porta/api/v1" -Headers @{ Authorization = "Bearer $nova" } -UseBasicParsing -TimeoutSec 8
    } catch { }
    Set-Clipboard -Value $nova
    Write-Host "  API LIGADA. Chave nova: $(Resumo $nova)." -ForegroundColor Green
    if ($teste -and $teste.StatusCode -eq 200) {
        Write-Host '  Conferido: a chave abre /api/v1.' -ForegroundColor Green
    } else {
        Write-Host '  Atencao: o app subiu, mas /api/v1 nao aceitou a chave. Rode o diagnosticar.ps1.' -ForegroundColor Red
    }
    Write-Host ''
    Write-Host '  A chave esta na AREA DE TRANSFERENCIA. Cole na variavel DVFLY_API_KEY do'
    Write-Host '  computador que roda o script (docs\API.md). Ela tambem fica em C:\dvfly\app\.env.'
} else {
    Write-Host '  O app subiu, mas nao ficou no estado esperado:' -ForegroundColor Red
    Write-Host "  $saude"
}
Write-Host ''
