param([string]$Iscc = $env:LUME_ISCC)
$ErrorActionPreference = 'Stop'
if (-not $Iscc) { $Iscc = Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe' }
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..\..')).Path
$include = Join-Path $repo 'native-rebuild\packaging\installer_shortcuts.iss'
$fixtureId = [Guid]::NewGuid().ToString('N')
$fixture = Join-Path $repo "build-artifacts\installer-shortcuts-$fixtureId"
$app = Join-Path $fixture 'installed'
$other = Join-Path $fixture 'other'
New-Item -ItemType Directory -Path $app,$other | Out-Null
$expected = Join-Path $app 'LumeShell.exe'
$foreign = Join-Path $other 'LumeShell.exe'
foreach ($target in @($expected,$foreign)) { [IO.File]::WriteAllText($target,'shortcut fixture; never executed') }

$shell = New-Object -ComObject WScript.Shell
function Write-Link([string]$Name,[string]$Target) {
    $link = $shell.CreateShortcut((Join-Path $app ($Name + '.lnk')))
    $link.TargetPath = $Target
    $link.Save()
}
Write-Link 'Lume' $expected
Write-Link 'Silkdesk' $expected
Write-Link 'DifferentInstallation' $foreign
Write-Link 'MissingReplacement' $expected
Write-Link 'WrongReplacement' $expected
Write-Link 'ForeignSilkdesk' $foreign
[IO.File]::WriteAllText((Join-Path $app 'Unreadable.lnk'),'not a Windows shortcut')

$script = Join-Path $fixture 'fixture.iss'
@"
[Setup]
AppId=SilkdeskShortcutFixture-$fixtureId
AppName=Silkdesk Shortcut Fixture
AppVersion=1
DefaultDirName=$app
PrivilegesRequired=lowest
Uninstallable=no
CreateUninstallRegKey=no
DisableDirPage=yes
DisableProgramGroupPage=yes
OutputDir=$fixture
OutputBaseFilename=verify-shortcut-retirement
[Code]
#include "$include"
procedure CurStepChanged(CurStep: TSetupStep);
var ShellExe: String;
begin
  if CurStep <> ssDone then Exit;
  ShellExe := ExpandConstant('{app}\LumeShell.exe');
  RetireLegacyShortcut(ExpandConstant('{app}\Lume.lnk'), ExpandConstant('{app}\Silkdesk.lnk'), ShellExe);
  RetireLegacyShortcut(ExpandConstant('{app}\DifferentInstallation.lnk'), ExpandConstant('{app}\Silkdesk.lnk'), ShellExe);
  RetireLegacyShortcut(ExpandConstant('{app}\MissingReplacement.lnk'), ExpandConstant('{app}\Absent.lnk'), ShellExe);
  RetireLegacyShortcut(ExpandConstant('{app}\WrongReplacement.lnk'), ExpandConstant('{app}\ForeignSilkdesk.lnk'), ShellExe);
  RetireLegacyShortcut(ExpandConstant('{app}\Unreadable.lnk'), ExpandConstant('{app}\Silkdesk.lnk'), ShellExe);
end;
"@ | Set-Content -LiteralPath $script -Encoding UTF8
& $Iscc '/Q' $script
if ($LASTEXITCODE -ne 0) { throw 'Shortcut fixture did not compile' }
$setup = Join-Path $fixture 'verify-shortcut-retirement.exe'
$log = Join-Path $fixture 'install.log'
$process = Start-Process -FilePath $setup -ArgumentList @('/VERYSILENT','/SUPPRESSMSGBOXES','/NORESTART',('/LOG="'+$log+'"')) -PassThru -WindowStyle Hidden
if (-not $process.WaitForExit(20000)) { throw 'Shortcut fixture installer timed out' }
if ($process.ExitCode -ne 0) { throw "Shortcut fixture installer failed: $($process.ExitCode)" }
if (Test-Path -LiteralPath (Join-Path $app 'Lume.lnk')) { throw 'Matching legacy shortcut was not retired' }
foreach ($name in @('Silkdesk','DifferentInstallation','MissingReplacement','WrongReplacement','ForeignSilkdesk','Unreadable')) {
    if (-not (Test-Path -LiteralPath (Join-Path $app ($name + '.lnk')))) { throw "Shortcut was unexpectedly removed: $name" }
}
Write-Output 'PASS: isolated installer retired only the legacy shortcut with a matching replacement.'
