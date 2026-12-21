function ShortcutTargetsShell(const Link, InstalledShell: String): Boolean;
var
  Shell, Shortcut: Variant;
  Target: String;
begin
  Result := False;
  if not FileExists(Link) then
    Exit;
  try
    Shell := CreateOleObject('WScript.Shell');
    Shortcut := Shell.CreateShortcut(Link);
    Target := Shortcut.TargetPath;
    Result := CompareText(Target, InstalledShell) = 0;
  except
    Log('Could not verify a shortcut target; leaving the shortcut in place.');
  end;
end;

procedure RetireLegacyShortcut(const LegacyLink, ReplacementLink, InstalledShell: String);
begin
  { Leave the old link untouched unless its replacement already works and both
    targets match this installation exactly (not just the executable name). }
  if ShortcutTargetsShell(LegacyLink, InstalledShell) and
     ShortcutTargetsShell(ReplacementLink, InstalledShell) then
  begin
    if DeleteFile(LegacyLink) then
      Log('Retired a verified legacy Lume shortcut.')
    else
      Log('Could not remove a verified legacy Lume shortcut.');
  end;
end;
