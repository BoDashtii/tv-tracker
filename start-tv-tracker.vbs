' Starts TV Tracker hidden at login and restarts it if it ever stops.
' A shortcut to this file lives in the Startup folder.

appDir  = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
nodeExe = "C:\Program Files\nodejs\node.exe"

' Never start a second copy - it would just fight over port 3000.
If ServerRunning() Then WScript.Quit 0

Set shell = CreateObject("WScript.Shell")
shell.CurrentDirectory = appDir

Do
  ' 0 = hidden window, True = block here until the server exits.
  shell.Run """" & nodeExe & """ server.js", 0, True
  WScript.Sleep 5000
Loop

Function ServerRunning()
  Dim wmi, procs, p
  ServerRunning = False
  Set wmi = GetObject("winmgmts:\\.\root\cimv2")
  Set procs = wmi.ExecQuery("SELECT CommandLine FROM Win32_Process WHERE Name = 'node.exe'")
  For Each p In procs
    If Not IsNull(p.CommandLine) Then
      If InStr(LCase(p.CommandLine), "server.js") > 0 Then ServerRunning = True
    End If
  Next
End Function
