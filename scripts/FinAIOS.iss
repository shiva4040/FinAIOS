[Setup]
AppId={{8F4E2D6C-9B1A-4D7E-A82C-5F91C4A7E209}
AppName=FinAIOS
AppVersion=1.1.11
AppVerName=FinAIOS 1.1.11
CloseApplications=force
AppPublisher=FinAIOS
AppPublisherURL=https://github.com/shiva4040/finAI
AppSupportURL=https://github.com/shiva4040/finAI/releases
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
DefaultDirName={autopf}\FinAIOS
DefaultGroupName=FinAIOS
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
UninstallDisplayIcon={app}\FinAIOS.exe
UninstallDisplayName=FinAIOS
SetupIconFile=..\assets\icons\finaios.ico
OutputDir=..\release-windows
OutputBaseFilename=FinAIOS-Windows-x64
Compression=lzma2
SolidCompression=yes
WizardStyle=modern

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\dist\FinAIOS\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\FinAIOS"; Filename: "{app}\FinAIOS.exe"; IconFilename: "{app}\FinAIOS.exe"
Name: "{autodesktop}\FinAIOS"; Filename: "{app}\FinAIOS.exe"; IconFilename: "{app}\FinAIOS.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "Software\Classes\finaios"; ValueType: string; ValueName: ""; ValueData: "URL:FinAIOS Protocol"; Flags: uninsdeletekey
Root: HKCU; Subkey: "Software\Classes\finaios"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCU; Subkey: "Software\Classes\finaios\shell\open\command"; ValueType: string; ValueName: ""; ValueData: """{app}\FinAIOS.exe"" ""%1"""

[Run]
Filename: "{app}\FinAIOS.exe"; Description: "Launch FinAIOS now (Restart App)"; Flags: nowait postinstall skipifsilent
