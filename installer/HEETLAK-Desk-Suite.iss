; HEETLAK Desktop Suite installer (Inno Setup 6)
; Build first: scripts\build_windows_desktop.bat
; Compile: iscc installer\HEETLAK-Desk-Suite.iss

#define AppName "HEETLAK Desktop Suite"
#define AppVersion "0.6.0"
#define AppPublisher "HEETLAK"

[Setup]
AppId={{8E2A3D2B-6D1D-4C57-9C3E-2F6B1C7A9D10}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={autopf}\HEETLAK Desktop Suite
DefaultGroupName=HEETLAK
OutputDir=..\dist\windows\installer
OutputBaseFilename=HEETLAK-Desk-Suite-Setup-{#AppVersion}
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DisableProgramGroupPage=yes
WizardStyle=modern

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "arabic"; MessagesFile: "compiler:Languages\Arabic.isl"

[Tasks]
Name: "desktopicon"; Description: "Create desktop shortcuts"; GroupDescription: "Shortcuts:"; Flags: unchecked

[Files]
Source: "..\dist\windows\HEETLAK-Supermarket-Desk.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\windows\HEETLAK-Restaurant-Desk.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\windows\HEETLAK-Pharmacy-Desk.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\dist\windows\HEETLAK-Admin-Desk.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\HEETLAK Supermarket Desk"; Filename: "{app}\HEETLAK-Supermarket-Desk.exe"
Name: "{group}\HEETLAK Restaurant Desk"; Filename: "{app}\HEETLAK-Restaurant-Desk.exe"
Name: "{group}\HEETLAK Pharmacy Desk"; Filename: "{app}\HEETLAK-Pharmacy-Desk.exe"
Name: "{group}\HEETLAK Admin Desk"; Filename: "{app}\HEETLAK-Admin-Desk.exe"
Name: "{group}\Uninstall HEETLAK Desktop Suite"; Filename: "{uninstallexe}"
Name: "{autodesktop}\HEETLAK Supermarket Desk"; Filename: "{app}\HEETLAK-Supermarket-Desk.exe"; Tasks: desktopicon
Name: "{autodesktop}\HEETLAK Restaurant Desk"; Filename: "{app}\HEETLAK-Restaurant-Desk.exe"; Tasks: desktopicon
Name: "{autodesktop}\HEETLAK Pharmacy Desk"; Filename: "{app}\HEETLAK-Pharmacy-Desk.exe"; Tasks: desktopicon
Name: "{autodesktop}\HEETLAK Admin Desk"; Filename: "{app}\HEETLAK-Admin-Desk.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\HEETLAK-Supermarket-Desk.exe"; Description: "Launch HEETLAK Supermarket Desk"; Flags: nowait postinstall skipifsilent unchecked
