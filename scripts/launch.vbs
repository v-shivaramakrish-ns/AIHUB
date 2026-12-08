' Runs scripts\launch.js with no window. Arguments: the full path of node.exe, then the stratos:// link (ignored).
Set fso = CreateObject("Scripting.FileSystemObject")
Set shell = CreateObject("WScript.Shell")
folder = fso.GetParentFolderName(WScript.ScriptFullName)
node = "node"
If WScript.Arguments.Count > 0 Then node = WScript.Arguments(0)
shell.Run """" & node & """ """ & folder & "\launch.js""", 0, False
